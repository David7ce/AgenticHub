import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { acquireTreeLock, lockPathFor } from '../tree-lock.mjs';
// Spawned hub-acp runs write transcripts under the results dir: keep them out of the real one.
process.env.AGENT_HUB_RESULTS = mkdtempSync(join(tmpdir(), 'hub-results-'));

// Proves the wiring end to end: a real hub-acp.mjs process, told another
// allow-all run already holds the tree lock, still completes the turn but
// logs the warning instead of silently racing. The fake-agent fixture
// answers instantly, so pre-claiming the lock ourselves (rather than racing
// two real processes) is what makes this deterministic.

const HERE = dirname(fileURLToPath(import.meta.url));
const HUB_ACP = resolve(HERE, '..', 'hub-acp.mjs');
const FIXTURE = resolve(HERE, '..', '..', 'mcp', 'tests', 'fixtures', 'fake-acp-agent.mjs');

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'hub-acp-lock-'));
  const registry = join(dir, 'agents.json');
  const consent = join(dir, 'consent.json');
  const log = join(dir, 'runs.jsonl');
  const locks = join(dir, 'locks');
  const cwd = join(dir, 'tree');
  writeFileSync(
    registry,
    JSON.stringify({ agents: { fake: { label: 'Fake', command: process.execPath, args: [FIXTURE] } } }),
  );
  writeFileSync(
    consent,
    JSON.stringify({ fake: { enabled: true, overseerAck: true, expires: '2099-01-01T00:00:00Z' } }),
  );
  mkdirSync(cwd, { recursive: true });
  return { dir, registry, consent, log, locks, cwd };
}

function runHubAcp(paths, extraArgs = [], extraEnv = {}) {
  const result = spawnSync(
    process.execPath,
    [
      HUB_ACP,
      '--agent', 'fake',
      '--prompt', 'ping',
      '--permission', 'allow-all',
      '--cwd', paths.cwd,
      '--registry', paths.registry,
      '--json',
      '--no-save',
      ...extraArgs,
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, AGENT_HUB_CONSENT: paths.consent, AGENT_HUB_LOG: paths.log, AGENT_HUB_LOCKS: paths.locks, ...extraEnv },
    },
  );
  return { ...result, json: JSON.parse(result.stdout) };
}

test('an allow-all run against a free tree logs no concurrency warning', () => {
  const paths = sandbox();
  const { status, json } = runHubAcp(paths);
  assert.equal(status, 0);
  assert.equal(json.ok, true);
  const record = JSON.parse(readFileSync(paths.log, 'utf8').trim());
  assert.equal(record.concurrentWrite, null);
});

test('a missing Git executable fails closed and is audited', () => {
  const paths = sandbox();
  mkdirSync(join(paths.cwd, '.git'));
  const { status, json } = runHubAcp(paths, [], { PATH: '' });
  assert.equal(status, 1);
  assert.equal(json.status, 'rejected');
  assert.match(json.error, /cannot determine tree scope/);
  assert.equal(JSON.parse(readFileSync(paths.log, 'utf8').trim()).status, 'rejected');
});

test('an allow-all run against an already-held tree is rejected', () => {
  const paths = sandbox();
  acquireTreeLock(paths.locks, resolve(paths.cwd), { agent: 'claude', pid: process.pid, now: Date.now() });

  const { status, json, stderr } = runHubAcp(paths);
  assert.equal(status, 1);
  assert.equal(json.ok, false);
  assert.equal(json.status, 'rejected');
  assert.match(stderr, /rejected: claude .* is already writing/);

  const record = JSON.parse(readFileSync(paths.log, 'utf8').trim());
  assert.match(record.concurrentWrite, /claude/);
});

test('a checkout-root lock rejects a write started in its subdirectory', () => {
  const paths = sandbox();
  assert.equal(spawnSync('git', ['init', '-q', paths.cwd]).status, 0);
  const subdir = join(paths.cwd, 'nested');
  mkdirSync(subdir);
  acquireTreeLock(paths.locks, paths.cwd, { agent: 'root-writer', pid: process.pid });
  paths.cwd = subdir;
  const { status, json } = runHubAcp(paths);
  assert.equal(status, 1);
  assert.equal(json.status, 'rejected');
  assert.match(json.error, /root-writer.*already writing/);
});

test('a stale lock remains in place and cannot be bypassed by the concurrent-write flag', () => {
  const paths = sandbox();
  const claim = acquireTreeLock(paths.locks, resolve(paths.cwd), { agent: 'old', pid: 999999 });
  const { status, json, stderr } = runHubAcp(paths, ['--allow-concurrent-write']);
  assert.equal(status, 1);
  assert.equal(json.status, 'rejected');
  assert.match(stderr, /possibly stale tree lock/);
  assert.equal(JSON.parse(readFileSync(claim.path, 'utf8')).agent, 'old');
});

test('an unreadable lock cannot be bypassed by the concurrent-write flag', () => {
  const paths = sandbox();
  mkdirSync(paths.locks, { recursive: true });
  const file = lockPathFor(paths.locks, resolve(paths.cwd));
  writeFileSync(file, '{incomplete');
  const { status, json, stderr } = runHubAcp(paths, ['--allow-concurrent-write']);
  assert.equal(status, 1);
  assert.equal(json.status, 'rejected');
  assert.match(stderr, /unreadable or changing tree lock/);
  assert.equal(readFileSync(file, 'utf8'), '{incomplete');
});

test('a tree-name collision is explicit and cannot be bypassed', () => {
  const paths = sandbox();
  const first = join(paths.dir, 'a_b');
  const second = join(paths.dir, 'a', 'b');
  mkdirSync(first);
  mkdirSync(second, { recursive: true });
  paths.cwd = second;
  const claim = acquireTreeLock(paths.locks, first, { agent: 'other', pid: process.pid });
  const { status, json } = runHubAcp(paths, ['--allow-concurrent-write']);
  assert.equal(status, 1);
  assert.match(json.error, /tree-lock filename collision/);
  assert.equal(JSON.parse(readFileSync(claim.path, 'utf8')).cwd, first);
});

test('allow-reads fails closed before touching the lock', () => {
  const paths = sandbox();
  acquireTreeLock(paths.locks, resolve(paths.cwd), { agent: 'claude', pid: process.pid, now: Date.now() });

  const { status, json, stderr } = runHubAcp(paths, ['--permission', 'allow-reads']);
  assert.equal(status, 1);
  assert.equal(json.ok, false);
  assert.equal(json.status, 'rejected');
  assert.doesNotMatch(stderr, /warning:/);

  const record = JSON.parse(readFileSync(paths.log, 'utf8').trim());
  assert.equal(record.status, 'rejected');
});
