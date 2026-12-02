// tree-lock.mjs — claim a tree before write-permission hub runs start.
//
// This does NOT enforce "one orchestrator per tree" in general: an agent (or
// any other tool outside this hub) does not know this file exists, so it can
// still collide silently with a hub run. What this catches is the collision
// the hub can actually see coming -- two of its own allow-all runs (e.g. two
// `ask_agent` calls from two different chat sessions) landing on the same
// non-worktree cwd at the same time, which is exactly the gotcha
// agent-hub/README.md already names: "Workers run with write access in the
// repo ... pass --worktree before letting parallel workers edit."
//
// Conflicts reject in hub-acp.mjs unless explicitly overridden by the caller.
//
// Scope: only a run with permission "allow-all" should call this. A worktree
// run never needs it -- it already has an exclusive checkout.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { normalizeTree } from './consent.mjs';

// Only malformed records expire by age; live holders retain their claims.
export const STALE_MS = 30 * 60 * 1000;

// One tree, one lock file, however the caller spelled it: the key is the real
// path (symlinks and junctions resolved, case folded on Windows), the same
// form the consent gate compares writeTrees in. Keyed on the text as typed,
// `D:\\Repo` and `d:\\repo`, or a tree and a link to it, each got a lock of
// their own and two writers. Windows and WSL spellings of one tree are still
// two keys: neither side can resolve the other's.
export function lockPathFor(locksDir, cwd) {
  const key = normalizeTree(cwd).replace(/[\\/:]+/g, '_').replace(/^_+/, '');
  return join(locksDir, `${key}.lock`);
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists but belongs to someone else -- still
    // alive, just not ours to signal. Any other error means it is gone.
    return err.code === 'EPERM';
  }
}

function readHolder(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function describeConflict(path, now, cwd) {
  const holder = readHolder(path);
  if (holder) {
    const knownTree = typeof holder.cwd === 'string' && holder.cwd.length > 0;
    return {
      ok: false, holder, stale: !isAlive(holder.pid), path,
      indeterminate: !knownTree,
      collision: knownTree && normalizeTree(holder.cwd) !== normalizeTree(cwd),
    };
  }
  try {
    return { ok: false, holder: null, stale: now - statSync(path).mtimeMs > STALE_MS, indeterminate: true, path };
  } catch {
    // The path can disappear between observation and inspection; reject this
    // attempt instead of treating an unverified claim as safe to bypass.
    return { ok: false, holder: null, indeterminate: true, path };
  }
}

/**
 * Claim the lock for `cwd`, or report who already holds it.
 * Returns { ok: true, path } on success, { ok: false, holder } otherwise.
 * `holder` may be null when the lock file exists but could not be parsed.
 */
export function acquireTreeLock(locksDir, cwd, { agent, pid = process.pid, now = Date.now() } = {}) {
  const path = lockPathFor(locksDir, cwd);
  if (existsSync(path)) {
    // Checking a holder and deleting its path are not atomic. Another caller
    // can replace a stale lock between those operations, so never reap here.
    return describeConflict(path, now, cwd);
  }
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, JSON.stringify({ agent, pid, cwd, startedAt: now }), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return describeConflict(path, now, cwd);
    throw error;
  }
  return { ok: true, path };
}

/** Release the lock, but only if this process is still the one holding it. */
export function releaseTreeLock(locksDir, cwd, pid = process.pid) {
  const path = lockPathFor(locksDir, cwd);
  if (!existsSync(path)) return;
  const holder = readHolder(path);
  // An unreadable record is not proof of ownership; retain it for inspection.
  if (!holder || holder.pid !== pid || typeof holder.cwd !== 'string' || !holder.cwd ||
      normalizeTree(holder.cwd) !== normalizeTree(cwd)) return;
  rmSync(path, { force: true });
}
