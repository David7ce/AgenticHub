// task-review.test.mjs -- accept fast-forwards a tested worktree and closes the
// task; reject requeues it with the review and keeps the worktree.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { acceptTask, rejectTask, safeRelative } from '../task-review.mjs';
import { addTask, claimNext, finishTask, openTaskDb } from '../tasks.mjs';

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

/** A repo with one commit, a task in review and its worktree. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'hub-review-'));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'core.autocrlf', 'false');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'user.email', 't@example.invalid');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  writeFileSync(join(repo, '.gitignore'), 'build/\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  const tree = join(repo, '.git', 'agent-worktrees', 'w1');
  git(repo, 'worktree', 'add', '-q', '--detach', tree, 'HEAD');
  const db = openTaskDb(join(dir, 'hub.db'));
  const task = addTask(db, { repo, agent: 'fake', prompt: 'do it' });
  claimNext(db);
  finishTask(db, task.id, { state: 'review', worktree: tree });
  return { dir, repo, tree, db, id: task.id };
}

const PASS = `"${process.execPath}" -e "process.exit(0)"`;
const FAIL = `"${process.execPath}" -e "process.exit(3)"`;

test('accept tests, fast-forwards, copies artifacts, removes the worktree and closes the task', () => {
  const box = setup();
  writeFileSync(join(box.tree, 'a.txt'), 'two\n');
  git(box.tree, 'commit', '-q', '-am', 'change a');
  mkdirSync(join(box.tree, 'build'));
  writeFileSync(join(box.tree, 'build', 'out.bin'), 'artifact');

  const out = acceptTask(box.db, box.id, { cmd: PASS, copy: ['build'], evidenceDir: join(box.dir, 'ev') });
  assert.equal(out.task.state, 'done');
  assert.equal(readFileSync(join(box.repo, 'a.txt'), 'utf8'), 'two\n');
  assert.equal(git(box.repo, 'rev-parse', 'HEAD'), out.sha);
  assert.equal(readFileSync(join(box.repo, 'build', 'out.bin'), 'utf8'), 'artifact');
  assert.equal(existsSync(box.tree), false);
  assert.equal(out.task.worktree, null);
  assert.match(readFileSync(out.evidence, 'utf8'), /fast-forward[\s\S]*change a[\s\S]*PASS/);
});

test('accept refuses a dirty worktree unless --commit, and failing tests merge nothing', () => {
  const box = setup();
  writeFileSync(join(box.tree, 'a.txt'), 'dirty\n');
  assert.throws(() => acceptTask(box.db, box.id, { cmd: PASS }), /uncommitted changes/);

  const before = git(box.repo, 'rev-parse', 'HEAD');
  assert.throws(() => acceptTask(box.db, box.id, { cmd: FAIL, commit: 'wip' }), /tests failed/);
  assert.equal(git(box.repo, 'rev-parse', 'HEAD'), before, 'nothing merged');

  const out = acceptTask(box.db, box.id, { cmd: PASS });
  assert.equal(out.task.state, 'done');
  assert.equal(readFileSync(join(box.repo, 'a.txt'), 'utf8'), 'dirty\n');
});

test('accept refuses when the main branch moved, and when there is nothing new', () => {
  const box = setup();
  assert.throws(() => acceptTask(box.db, box.id, { verify: false }), /no new commits/);
  writeFileSync(join(box.tree, 'b.txt'), 'b\n');
  git(box.tree, 'add', 'b.txt');
  git(box.tree, 'commit', '-q', '-m', 'add b');
  writeFileSync(join(box.repo, 'c.txt'), 'c\n');
  git(box.repo, 'add', 'c.txt');
  git(box.repo, 'commit', '-q', '-m', 'main moved');
  assert.throws(() => acceptTask(box.db, box.id, { verify: false }), /moved since the task started: rebase/);
  assert.throws(() => acceptTask(box.db, box.id, { verify: false, copy: ['../x'] }), /inside the repo/);
});

test('reject appends the review, requeues, and keeps the worktree on the row', () => {
  const box = setup();
  const task = rejectTask(box.db, box.id, 'falta el test de b', { now: new Date('2026-12-04T10:00:00Z') });
  assert.equal(task.state, 'queued');
  assert.equal(task.worktree, box.tree);
  assert.match(task.prompt, /^do it\n\n--- Revisión 2026-12-04 10:00 \(intento 1\) ---\nfalta el test de b\n/);
  assert.throws(() => rejectTask(box.db, box.id, 'x'), /review or blocked/);
  assert.throws(() => rejectTask(box.db, box.id, ''), /--reason/);
});

test('safeRelative keeps paths inside the tree', () => {
  assert.equal(safeRelative('build/out'), join('build', 'out'));
  assert.equal(safeRelative('../x'), null);
  assert.equal(safeRelative('C:\\x'), process.platform === 'win32' ? null : 'C:\\x');
  assert.equal(safeRelative(''), null);
});
