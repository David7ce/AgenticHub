// task-report.test.mjs -- the queue's report stands even when the agent's last
// message is missing or the turn was cut.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildReport, gitFacts } from '../task-report.mjs';
import { addTask, listTasks, openTaskDb } from '../tasks.mjs';

const task = { id: 't-1', title: 'Hacer X', agent: 'opencode' };
const none = { commits: [], stat: null, dirty: [] };

test('an empty agent message still gives a report that says so', () => {
  const out = buildReport({ task, run: { status: 'timeout', text: '' }, code: 1, facts: none, worktree: null, seconds: '600.0' });
  assert.match(out, /^## t-1 · Hacer X/);
  assert.match(out, /status: timeout · exit 1 · 600.0s/);
  assert.match(out, /commits: none/);
  assert.match(out, /_The agent left no final message._/);
  assert.match(out, /ended as \*\*timeout\*\*/);
});

test('git facts, the guard and the agent text all appear', () => {
  const facts = { commits: ['abc123 feat: b'], stat: '1 file changed, 2 insertions(+)', dirty: [' M a.txt'] };
  const out = buildReport({ task, run: { status: 'escaped', escaped: 'D:\\repo\\a.txt', text: 'Hecho.' }, code: 1, facts, worktree: 'W' });
  assert.match(out, /worktree guard: wrote D:\\repo\\a.txt/);
  assert.match(out, /commits \(1\):\n  - abc123 feat: b/);
  assert.match(out, /diff: 1 file changed/);
  assert.match(out, /uncommitted \(1\):\n  - ` M a.txt`/);
  assert.match(out, /### Agent summary\n\nHecho./);
});

test('a crashed run (no JSON) is reported from the exit code', () => {
  assert.match(buildReport({ task, run: null, code: 0, facts: none, worktree: null }), /status: ok · exit 0/);
});

test('gitFacts reads the commits since the base and the dirty files', () => {
  const repo = join(mkdtempSync(join(tmpdir(), 'hub-report-')), 'r');
  mkdirSync(repo);
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(join(repo, 'b.txt'), 'b\n');
  git('add', 'b.txt');
  git('commit', '-q', '-m', 'add b');
  writeFileSync(join(repo, 'c.txt'), 'c\n');
  const facts = gitFacts(repo, base);
  assert.equal(facts.commits.length, 1);
  assert.match(facts.commits[0], /add b$/);
  assert.match(facts.stat, /1 file changed/);
  assert.deepEqual(facts.dirty, ['?? c.txt']);
  assert.deepEqual(gitFacts(repo, git('rev-parse', 'HEAD')).commits, []);
});

test('listTasks recent keeps the newest rows, oldest first', () => {
  const db = openTaskDb(':memory:');
  for (const n of [1, 2, 3]) addTask(db, { id: `t-${n}`, repo: 'R', agent: 'a', prompt: `p${n}` });
  assert.deepEqual(listTasks(db, { limit: 2 }).map((t) => t.id), ['t-1', 't-2']);
  assert.deepEqual(listTasks(db, { limit: 2, recent: true }).map((t) => t.id), ['t-2', 't-3']);
});

test('a long agent summary keeps its start and its end', async () => {
  const { clipSummary } = await import('../task-report.mjs');
  const text = `MEDIDAS: 89 s\n${'x'.repeat(6000)}\nVEREDICTO: ok`;
  const out = clipSummary(text);
  assert.match(out, /^MEDIDAS: 89 s/);
  assert.match(out, /VEREDICTO: ok$/);
  assert.match(out, /characters cut from the middle/);
  assert.ok(out.length < 4200);
  assert.equal(clipSummary('short'), 'short');
});
