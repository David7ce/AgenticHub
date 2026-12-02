import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

import { acquireTreeLock, lockPathFor, releaseTreeLock, STALE_MS } from '../tree-lock.mjs';

function locksDir() {
  return mkdtempSync(join(tmpdir(), 'tree-lock-'));
}

test('lockPathFor keeps the Windows and WSL spellings distinct', () => {
  const a = lockPathFor('/locks', 'D:\\Workspaces\\AgentHub');
  const b = lockPathFor('/locks', '/mnt/d/Workspaces/AgentHub');
  assert.notEqual(a, b, 'the two spellings of the same tree are not unified here -- each caller locks by its own cwd spelling');
  assert.match(a, /AgentHub\.lock$/i);
});

test('one tree reached by two spellings is one lock', (t) => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  assert.equal(lockPathFor(dir, repo), lockPathFor(dir, `${repo}/`), 'a trailing separator is the same tree');
  assert.equal(lockPathFor(dir, repo), lockPathFor(dir, join(dir, 'x', '..', 'repo')));
  const link = join(dir, 'link');
  try {
    symlinkSync(repo, link, 'junction');
  } catch {
    return t.skip('cannot create a link here');
  }
  assert.equal(acquireTreeLock(dir, repo, { agent: 'a' }).ok, true);
  const second = acquireTreeLock(dir, link, { agent: 'b' });
  assert.equal(second.ok, false, 'a link to a claimed tree is the claimed tree');
  assert.equal(second.holder.agent, 'a');
  releaseTreeLock(dir, link);
  assert.equal(acquireTreeLock(dir, link, { agent: 'b' }).ok, true);
});

test('an unclaimed tree is acquired', () => {
  const dir = locksDir();
  const result = acquireTreeLock(dir, '/repo', { agent: 'opencode', pid: 111, now: 1000 });
  assert.equal(result.ok, true);
  assert.ok(existsSync(result.path));
  assert.deepEqual(JSON.parse(readFileSync(result.path, 'utf8')), {
    agent: 'opencode',
    pid: 111,
    cwd: '/repo',
    startedAt: 1000,
  });
});

test('a second run against the same tree is refused while the first is live', () => {
  const dir = locksDir();
  acquireTreeLock(dir, '/repo', { agent: 'opencode', pid: process.pid, now: Date.now() });
  const second = acquireTreeLock(dir, '/repo', { agent: 'claude', pid: process.pid + 1, now: Date.now() });
  assert.equal(second.ok, false);
  assert.equal(second.holder.agent, 'opencode');
});

test('two trees with distinct flattened names do not contend', () => {
  const dir = locksDir();
  const a = acquireTreeLock(dir, '/repo-a', { agent: 'opencode', pid: 1, now: 0 });
  const b = acquireTreeLock(dir, '/repo-b', { agent: 'claude', pid: 2, now: 0 });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
});

test('a lock whose process is dead is reported and retained for inspection', () => {
  const dir = locksDir();
  // A pid this high is virtually guaranteed not to exist on this machine.
  acquireTreeLock(dir, '/repo', { agent: 'opencode', pid: 999_999, now: Date.now() });
  const result = acquireTreeLock(dir, '/repo', { agent: 'claude', pid: process.pid, now: Date.now() });
  assert.equal(result.ok, false);
  assert.equal(result.stale, true);
  assert.equal(JSON.parse(readFileSync(result.path, 'utf8')).agent, 'opencode');
});

test('concurrent callers cannot reclaim the same stale lock', async () => {
  const dir = locksDir();
  const tree = join(dir, 'repo');
  acquireTreeLock(dir, tree, { agent: 'old', pid: 999999 });
  const moduleUrl = new URL('../tree-lock.mjs', import.meta.url).href;
  const script = `import { acquireTreeLock } from ${JSON.stringify(moduleUrl)};
    const [dir, tree] = process.argv.slice(1);
    process.stdout.write(JSON.stringify(acquireTreeLock(dir, tree, {agent:'new'})));`;
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, dir, tree]);
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(JSON.parse(output)) : reject(new Error(`child exited ${code}`)));
  });
  const results = await Promise.all([run(), run()]);
  assert.ok(results.every((result) => !result.ok && result.stale));
  assert.equal(JSON.parse(readFileSync(lockPathFor(dir, tree), 'utf8')).agent, 'old');
});

test('a lock older than STALE_MS is retained while the pid is alive', () => {
  const dir = locksDir();
  const start = 1_000_000;
  acquireTreeLock(dir, '/repo', { agent: 'opencode', pid: process.pid, now: start });
  const result = acquireTreeLock(dir, '/repo', {
    agent: 'claude',
    pid: process.pid,
    now: start + STALE_MS + 1,
  });
  assert.equal(result.ok, false);
});

test('release only removes the lock if this pid still owns it', () => {
  const dir = locksDir();
  const path = acquireTreeLock(dir, '/repo', { agent: 'opencode', pid: 111, now: 0 }).path;

  releaseTreeLock(dir, '/repo', 222); // not the owner
  assert.ok(existsSync(path), 'a non-owner release must not clear another run\'s lock');

  releaseTreeLock(dir, '/repo', 111);
  assert.ok(!existsSync(path));
});

test('colliding tree names cannot release each other even with the same pid', () => {
  const dir = locksDir();
  const first = join(dir, 'a_b');
  const second = join(dir, 'a', 'b');
  const claim = acquireTreeLock(dir, first, { agent: 'one', pid: process.pid });
  const collision = acquireTreeLock(dir, second, { agent: 'two', pid: process.pid });
  assert.equal(claim.ok, true);
  assert.equal(collision.ok, false);
  assert.equal(collision.collision, true);
  releaseTreeLock(dir, second, process.pid);
  assert.equal(existsSync(claim.path), true);
  releaseTreeLock(dir, first, process.pid);
  assert.equal(existsSync(claim.path), false);
});

test('release retains a legacy lock without a verifiable tree', () => {
  const dir = locksDir();
  const path = lockPathFor(dir, '/repo');
  writeFileSync(path, JSON.stringify({ agent: 'old', pid: process.pid }));
  releaseTreeLock(dir, '/repo', process.pid);
  assert.equal(existsSync(path), true);
  assert.equal(acquireTreeLock(dir, '/repo').indeterminate, true);
});

test('releasing a lock that was never acquired is a no-op', () => {
  const dir = locksDir();
  assert.doesNotThrow(() => releaseTreeLock(dir, '/never-locked', process.pid));
});

test('release retains a malformed lock because ownership is unknown', () => {
  const dir = locksDir();
  const path = lockPathFor(dir, '/repo');
  writeFileSync(path, '{incomplete');
  releaseTreeLock(dir, '/repo');
  assert.equal(readFileSync(path, 'utf8'), '{incomplete');
});
