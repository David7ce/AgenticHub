import test from 'node:test';
import assert from 'node:assert/strict';

import { ageLabel, planPrune } from '../hubctl.mjs';

const rows = [
  { path: '/w/clean-a', dirty: false },
  { path: '/w/dirty-b', dirty: true },
  { path: '/w/clean-c', dirty: false },
];

test('prune removes the clean worktrees and keeps the dirty ones', () => {
  const plan = planPrune(rows);
  assert.deepEqual(plan.remove.map((r) => r.path), ['/w/clean-a', '/w/clean-c']);
  assert.deepEqual(plan.keep.map((r) => r.path), ['/w/dirty-b']);
});

test('--force discards work, so only then are dirty trees removed', () => {
  const plan = planPrune(rows, { force: true });
  assert.equal(plan.remove.length, 3);
  assert.deepEqual(plan.keep, []);
});

test('--force never plans removal of a locked or session-referenced worktree', () => {
  const plan = planPrune([{ path: '/w/locked', dirty: false, locked: true }, { path: '/w/session', dirty: false, referenced: true }], { force: true });
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.keep.map((row) => row.path), ['/w/locked', '/w/session']);
});

test('an empty list plans nothing', () => {
  assert.deepEqual(planPrune([]), { remove: [], keep: [] });
});

test('ages read as days, hours, or unknown', () => {
  assert.equal(ageLabel(3.2), '3d');
  assert.equal(ageLabel(0.5), '12h');
  assert.equal(ageLabel(0.01), '1h');
  assert.equal(ageLabel(null), '?');
});

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { agentWorktrees, readInflightWorktrees, removeIdleWorktree, repoRoots } from '../commands/worktree.mjs';
import { acquireTreeLock, releaseTreeLock } from '../../acp/tree-lock.mjs';
import { existsSync } from 'node:fs';

// The CI runner's tmpdir is C:\Users\runner~1 but git reports the long form C:\Users\runneradmin, and Node has no
// portable call to expand 8.3 names, so a literal string match is fragile. Just check what the test cares about:
// the worktree lives under the repo and under the agent-worktrees folder.
const norm = (p) => p.split(String.fromCharCode(92)).join('/').toLowerCase();
const endsWith = (p, suffix) => norm(p).endsWith(suffix);
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
function repoWithAgentWorktree() {
  const repo = mkdtempSync(join(tmpdir(), 'wt-repo-'));
  git(repo, 'init', '-q');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
  const path = join(repo, '.git', 'agent-worktrees', 'run1-codex');
  mkdirSync(join(repo, '.git', 'agent-worktrees'), { recursive: true });
  const added = git(repo, 'worktree', 'add', '-q', '--detach', path);
  assert.equal(added.status, 0, added.stderr);
  return { repo, path };
}

test('repoRoots adds every --repo to the hub repo, once', () => {
  const roots = repoRoots(['--repo', '/a', '--json', '--repo', '/a', '--repo', '/b'], '/hub');
  assert.equal(roots.length, 3);
  assert.equal(roots[0], '/hub');
  assert.deepEqual(repoRoots(['--repo'], '/hub'), ['/hub']); // a dangling flag names nothing
});

test('agentWorktrees finds the worktrees of other repositories, tagged with theirs, and skips non-repos', () => {
  const { repo, path } = repoWithAgentWorktree();
  const notRepo = mkdtempSync(join(tmpdir(), 'wt-plain-'));
  writeFileSync(join(notRepo, 'x.txt'), 'x');
  const rows = agentWorktrees([notRepo, repo], { locks: [], sessions: { paths: [], unknown: false } });
  assert.equal(rows.length, 1);
  assert.ok(endsWith(rows[0].path, '/.git/agent-worktrees/run1-codex'));
  assert.ok(norm(rows[0].path).startsWith(norm(rows[0].repo)), `${rows[0].path} is not under ${rows[0].repo}`);
  assert.equal(rows[0].dirty, false);
});

test('a tree lock prevents cleanup even with force', () => {
  const { repo, path } = repoWithAgentWorktree();
  const locks = mkdtempSync(join(tmpdir(), 'wt-locks-'));
  const sessionsFile = join(locks, 'sessions.json');
  writeFileSync(sessionsFile, '{}');
  const claim = acquireTreeLock(locks, path, { agent: 'worker' });
  assert.equal(claim.ok, true);
  const sessions = { paths: [], unknown: false };
  assert.equal(agentWorktrees([repo], { locks: [{ cwd: path }], sessions })[0].locked, true);
  assert.equal(agentWorktrees([repo], { locks: [{ malformed: true, cwd: null }], sessions })[0].locked, true);
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir: locks, sessionsFile }), false);
  assert.equal(existsSync(path), true);
  releaseTreeLock(locks, path);
  assert.equal(removeIdleWorktree(repo, path, { locksDir: locks, sessionsFile }), true);
  assert.equal(existsSync(path), false);
});

test('a session reference protects its worktree and an unreadable registry fails closed', () => {
  const { repo, path } = repoWithAgentWorktree();
  const locks = mkdtempSync(join(tmpdir(), 'wt-sessions-'));
  const sessionsFile = join(locks, 'sessions.json');
  writeFileSync(sessionsFile, JSON.stringify({ task: { state: 'idle', cwd: repo, worktree: { path } } }));
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir: locks, sessionsFile }), false);
  writeFileSync(sessionsFile, JSON.stringify({ task: { state: 'idle', cwd: join(path, 'subdir'), worktree: null } }));
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir: locks, sessionsFile }), false);
  writeFileSync(sessionsFile, JSON.stringify({ task: { state: 'idle', cwd: join(path, 'subdir'), worktree: null } }));
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir: locks, sessionsFile }), false);
  writeFileSync(sessionsFile, '{broken');
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir: locks, sessionsFile }), false);
  assert.equal(existsSync(path), true);
  writeFileSync(sessionsFile, JSON.stringify({ task: { state: 'closed', cwd: repo, worktree: { path } } }));
  assert.equal(removeIdleWorktree(repo, path, { locksDir: locks, sessionsFile }), true);
});

test('inflight records protect their worktree, including at the final removal check', () => {
  const { repo, path } = repoWithAgentWorktree();
  const dir = mkdtempSync(join(tmpdir(), 'wt-inflight-'));
  const locksDir = join(dir, 'locks');
  const inflightDir = join(dir, 'inflight');
  const sessionsFile = join(dir, 'sessions.json');
  mkdirSync(inflightDir);
  writeFileSync(sessionsFile, '{}');
  const sessions = { paths: [], unknown: false };
  const record = join(inflightDir, 'run.json');
  // The recorded session cwd can be a scratch directory; projectCwd is the tree actually used.
  writeFileSync(record, JSON.stringify({ platform: process.platform, cwd: join(dir, 'scratch'), projectCwd: join(path, 'nested') }));
  const rows = agentWorktrees([repo], { locks: [], sessions, inflight: readInflightWorktrees(inflightDir) });
  assert.equal(rows[0].inflight, true);
  assert.equal(planPrune(rows, { force: true }).remove.length, 0);
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir, sessionsFile, inflightDir }), false);
  assert.equal(existsSync(path), true);
  writeFileSync(record, '{broken');
  assert.equal(removeIdleWorktree(repo, path, { force: true, locksDir, sessionsFile, inflightDir }), false);
  assert.equal(existsSync(path), true);
});

test('legacy restricted and cross-platform inflight records fail closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wt-old-inflight-'));
  const file = join(dir, 'run.json');
  writeFileSync(file, JSON.stringify({ platform: process.platform, cwd: join(tmpdir(), 'agenthub-readonly', 'legacy') }));
  assert.equal(readInflightWorktrees(dir).unknown, true);
  writeFileSync(file, JSON.stringify({ platform: process.platform === 'win32' ? 'linux' : 'win32', cwd: '/other' }));
  assert.equal(readInflightWorktrees(dir).unknown, true);
});

test('Linux inflight protection distinguishes case-sensitive worktree paths', { skip: process.platform !== 'linux' }, () => {
  const { repo, path } = repoWithAgentWorktree();
  const other = join(repo, '.git', 'agent-worktrees', 'RUN1-CODEX');
  const added = git(repo, 'worktree', 'add', '-q', '--detach', other);
  assert.equal(added.status, 0, added.stderr);
  const dir = mkdtempSync(join(tmpdir(), 'wt-case-inflight-'));
  writeFileSync(join(dir, 'run.json'), JSON.stringify({ platform: 'linux', cwd: path }));
  const rows = agentWorktrees([repo], { locks: [], sessions: { paths: [], unknown: false }, inflight: readInflightWorktrees(dir) });
  assert.equal(rows.find((row) => row.path === path)?.inflight, true);
  assert.equal(rows.find((row) => row.path === other)?.inflight, false);
});
