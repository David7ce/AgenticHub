import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';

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

test('a Git checkout and its subdirectories share one writer lane', () => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  const firstDir = join(repo, 'first');
  const secondDir = join(repo, 'second');
  mkdirSync(firstDir, { recursive: true });
  mkdirSync(secondDir, { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const root = acquireTreeLock(dir, repo, { agent: 'root' });
  assert.equal(root.ok, true);
  assert.equal(acquireTreeLock(dir, firstDir, { agent: 'subdir' }).ok, false);
  releaseTreeLock(dir, repo, process.pid, root);
  const subdir = acquireTreeLock(dir, firstDir, { agent: 'subdir' });
  assert.equal(subdir.ok, true);
  assert.equal(subdir.held.length, 2, 'also keeps the legacy subdirectory lock');
  assert.equal(acquireTreeLock(dir, repo, { agent: 'root' }).ok, false);
  assert.equal(acquireTreeLock(dir, secondDir, { agent: 'sibling' }).ok, false);
  releaseTreeLock(dir, firstDir, process.pid, subdir);
  assert.ok(subdir.held.every((entry) => !existsSync(entry.path)));
});

test('simultaneous root and subdirectory claims admit only one process', { timeout: 15000 }, async (t) => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  const subdir = join(repo, 'sub');
  mkdirSync(subdir, { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const moduleUrl = new URL('../tree-lock.mjs', import.meta.url).href;
  const script = `import { acquireTreeLock, releaseTreeLock } from ${JSON.stringify(moduleUrl)};
    const [locks, cwd] = process.argv.slice(1);
    const claim = acquireTreeLock(locks, cwd, {agent:'test'});
    process.stdout.write(JSON.stringify({ok:claim.ok})+'\\n');
    process.stdin.once('data',()=>{ if(claim.ok)releaseTreeLock(locks,cwd,process.pid,claim); });`;
  const run = (cwd) => spawn(process.execPath, ['--input-type=module', '-e', script, dir, cwd], { stdio: ['pipe', 'pipe', 'pipe'] });
  const children = [run(repo), run(subdir)];
  t.after(() => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const results = await Promise.all(children.map(async (child) => JSON.parse(String((await once(child.stdout, 'data'))[0]).trim())));
  for (const child of children) child.stdin.end('done');
  await Promise.all(children.map((child) => once(child, 'close')));
  assert.equal(results.filter((result) => result.ok).length, 1);
});

test('an existing legacy subdirectory lock is respected without leaking the root lock', () => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  const subdir = join(repo, 'sub');
  mkdirSync(subdir, { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const legacy = lockPathFor(dir, subdir);
  writeFileSync(legacy, JSON.stringify({ agent: 'old', pid: process.pid, cwd: subdir }));
  const result = acquireTreeLock(dir, subdir, { agent: 'new' });
  assert.equal(result.ok, false);
  assert.equal(result.holder.agent, 'old');
  assert.equal(existsSync(legacy), true);
  assert.equal(existsSync(lockPathFor(dir, repo)), false);
});

test('an existing legacy sibling lock blocks the same Git checkout', () => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  const oldDir = join(repo, 'old');
  const newDir = join(repo, 'new');
  mkdirSync(oldDir, { recursive: true });
  mkdirSync(newDir, { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const legacy = lockPathFor(dir, oldDir);
  writeFileSync(legacy, JSON.stringify({ agent: 'old', pid: process.pid, cwd: oldDir }));
  const result = acquireTreeLock(dir, newDir, { agent: 'new' });
  assert.equal(result.ok, false);
  assert.equal(result.holder.agent, 'old');
  assert.equal(existsSync(legacy), true);
  assert.equal(existsSync(lockPathFor(dir, repo)), false);
});

test('separate linked worktrees keep independent writer lanes', () => {
  const dir = locksDir();
  const repo = join(dir, 'repo');
  const linked = join(repo, '.git', 'agent-worktrees', 'linked');
  mkdirSync(repo);
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  assert.equal(spawnSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'init', '--allow-empty']).status, 0);
  mkdirSync(join(repo, '.git', 'agent-worktrees'), { recursive: true });
  assert.equal(spawnSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', linked]).status, 0);
  const root = acquireTreeLock(dir, repo, { agent: 'root' });
  const other = acquireTreeLock(dir, linked, { agent: 'linked' });
  assert.equal(root.ok, true);
  assert.equal(other.ok, true);
  releaseTreeLock(dir, repo, process.pid, root);
  releaseTreeLock(dir, linked, process.pid, other);
  const linkedFirst = acquireTreeLock(dir, linked, { agent: 'linked' });
  const rootSecond = acquireTreeLock(dir, repo, { agent: 'root' });
  assert.equal(linkedFirst.ok, true);
  assert.equal(rootSecond.ok, true);
  releaseTreeLock(dir, linked, process.pid, linkedFirst);
  releaseTreeLock(dir, repo, process.pid, rootSecond);
});

test('a Git marker with an unreadable root fails closed', () => {
  const dir = locksDir();
  const repo = join(dir, 'broken');
  mkdirSync(join(repo, '.git'), { recursive: true });
  assert.throws(() => acquireTreeLock(dir, repo, { agent: 'test' }), /cannot determine Git worktree root/);
  assert.equal(existsSync(lockPathFor(dir, repo)), false);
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
