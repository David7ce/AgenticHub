// worktree-guard-e2e.test.mjs — a run in a hub worktree that edits the main
// checkout is stopped and recorded as 'escaped'; an edit inside it passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const hub = resolve(here, '../hub-acp.mjs');
const fixture = resolve(here, '../../mcp/tests/fixtures/fake-acp-agent.mjs');

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'hub-wt-guard-'));
  const repo = join(dir, 'repo');
  const cwd = join(repo, '.git', 'agent-worktrees', 'run-1');
  const results = join(dir, 'results');
  const empty = join(dir, 'empty-store');
  const registry = join(dir, 'registry.json');
  const consent = join(dir, 'consent.json');
  for (const d of [repo, results, empty]) mkdirSync(d, { recursive: true });
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  git('worktree', 'add', '-q', '--detach', cwd);
  writeFileSync(registry, JSON.stringify({
    agents: { fake: { command: process.execPath, args: [fixture] } },
  }));
  writeFileSync(consent, JSON.stringify({
    fake: { enabled: true, overseerAck: true, expires: '2099-01-01T00:00:00Z', writeTrees: [repo], limits: {} },
  }));
  return {
    dir, repo, cwd, registry,
    env: {
      ...process.env,
      AGENT_HUB_RESULTS: results,
      AGENT_HUB_INFLIGHT: join(results, 'inflight'),
      AGENT_HUB_LOG: join(dir, 'runs.jsonl'),
      AGENT_HUB_LOCKS: join(dir, 'locks'),
      AGENT_HUB_CONSENT: consent,
      AGENT_HUB_ALLOW_OUTSIDE: '',
      HUB_CANCEL_WAIT_MS: '500',
      HUB_USAGE_CLAUDE_DIR: empty,
      HUB_USAGE_OPENCODE_DB: join(empty, 'none.db'),
      HUB_USAGE_CODEX_DIR: empty,
    },
  };
}

function run(box, editPath) {
  return spawnSync(process.execPath, [
    hub, '--agent', 'fake', '--permission', 'allow-all', '--cwd', box.cwd,
    '--registry', box.registry, '--json', '--no-save', '--prompt', 'edit something',
  ], { encoding: 'utf8', env: { ...box.env, FAKE_TOOL_EDIT: editPath } });
}

const lastRecord = (box) =>
  JSON.parse(readFileSync(join(box.dir, 'runs.jsonl'), 'utf8').trim().split('\n').at(-1));

test('an edit in the main checkout stops the turn as escaped', () => {
  const box = sandbox();
  const result = run(box, join(box.repo, 'src', 'a.txt'));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /worktree/);
  assert.equal(JSON.parse(result.stdout).status, 'escaped');
  const record = lastRecord(box);
  assert.equal(record.status, 'escaped');
  assert.ok(record.escaped.endsWith('a.txt'));
});

test('an edit inside the worktree is left alone', () => {
  const box = sandbox();
  const result = run(box, join(box.cwd, 'src', 'a.txt'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'ok');
  assert.equal(lastRecord(box).escaped ?? null, null);
});
