// tree-lock.mjs — claim a tree before write-permission hub runs start.
//
// This does NOT enforce "one orchestrator per tree" in general: an agent (or
// any other tool outside this hub) does not know this file exists, so it can
// still collide silently with a hub run. What this catches is the collision
// the hub can actually see coming -- two of its own write-capable runs (e.g.
// two `ask_agent` calls from different chat sessions) landing in the same
// Git checkout at the same time, which is exactly the gotcha
// agent-hub/README.md already names: "Workers run with write access in the
// repo ... pass --worktree before letting parallel workers edit."
//
// Conflicts reject in hub-acp.mjs unless explicitly overridden by the caller.
//
// Scope: `allow-all` and `ask` runs call this. Linked worktrees have distinct
// Git roots and therefore independent locks.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { spawnSync } from 'node:child_process';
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

/** Git checkouts share one writer lane; non-repositories keep their own cwd. */
export function treeScope(cwd) {
  const tree = normalizeTree(cwd);
  let marker = false;
  for (let dir = tree; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) { marker = true; break; }
    if (dirname(dir) === dir) break;
  }
  const gitOverride = Boolean(process.env.GIT_DIR || process.env.GIT_WORK_TREE || process.env.GIT_COMMON_DIR);
  // Avoid starting Git for ordinary scratch directories with no Git context.
  if (!marker && !gitOverride) return tree;
  const result = spawnSync('git', ['-C', tree, 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000,
  });
  if (result.error) throw new Error(`cannot determine tree scope: ${result.error.message}`);
  if (result.status === 0) {
    const root = String(result.stdout ?? '').replace(/\r?\n$/, '');
    if (!isAbsolute(root)) throw new Error('cannot determine tree scope: Git returned a non-absolute root');
    return normalizeTree(root);
  }
  // A marker or explicit Git context makes failure ambiguous (e.g. an unsafe
  // directory refusal); do not silently fall back to a narrower scope.
  throw new Error(`cannot determine Git worktree root for ${tree}`);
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

// Old versions only claim their requested subdirectory. Once the root is
// held, inspect existing legacy locks under that root before starting work.
function existingLegacyConflict(locksDir, scope, now) {
  const rootName = basename(lockPathFor(locksDir, scope));
  const prefix = rootName.slice(0, -'.lock'.length) + '_';
  for (const name of readdirSync(locksDir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.lock')) continue;
    const path = join(locksDir, name);
    const holder = readHolder(path);
    if (!holder || typeof holder.cwd !== 'string' || !holder.cwd) {
      return { ok: false, holder: null, indeterminate: true, path };
    }
    let holderScope;
    try { holderScope = treeScope(holder.cwd); } catch {
      return { ok: false, holder, indeterminate: true, path };
    }
    if (holderScope === scope) return describeConflict(path, now, holder.cwd);
  }
  return null;
}

/**
 * Claim the lock for `cwd`, or report who already holds it.
 * Returns { ok: true, path } on success, { ok: false, holder } otherwise.
 * `holder` may be null when the lock file exists but could not be parsed.
 */
function acquireOne(locksDir, cwd, { agent, pid, now }) {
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

export function acquireTreeLock(locksDir, cwd, { agent, pid = process.pid, now = Date.now() } = {}) {
  const requested = normalizeTree(cwd);
  const scope = treeScope(requested);
  // Keep the requested path's legacy lock as well as the checkout-root lock.
  // This retains coordination with older callers using that same directory.
  const held = [];
  const paths = new Set();
  const trees = scope === requested ? [cwd] : [scope, cwd];
  for (const tree of trees) {
    const path = lockPathFor(locksDir, tree);
    if (paths.has(path)) continue;
    paths.add(path);
    let claim;
    try { claim = acquireOne(locksDir, tree, { agent, pid, now }); }
    catch (error) {
      for (const previous of held.reverse()) releaseOwnedPath(previous.path, previous.tree, pid);
      throw error;
    }
    if (!claim.ok) {
      for (const previous of held.reverse()) releaseOwnedPath(previous.path, previous.tree, pid);
      return claim;
    }
    held.push({ path, tree });
    if (held.length === 1) {
      let legacy;
      try { legacy = existingLegacyConflict(locksDir, scope, now); }
      catch (error) {
        for (const previous of held.reverse()) releaseOwnedPath(previous.path, previous.tree, pid);
        throw error;
      }
      if (legacy) {
        for (const previous of held.reverse()) releaseOwnedPath(previous.path, previous.tree, pid);
        return legacy;
      }
    }
  }
  return { ok: true, path: held[0].path, held };
}

function releaseOwnedPath(path, cwd, pid) {
  if (!existsSync(path)) return;
  const holder = readHolder(path);
  // An unreadable record is not proof of ownership; retain it for inspection.
  if (!holder || holder.pid !== pid || typeof holder.cwd !== 'string' || !holder.cwd ||
      normalizeTree(holder.cwd) !== normalizeTree(cwd)) return;
  rmSync(path, { force: true });
}

/** Release only locks still owned by this process for the recorded trees. */
export function releaseTreeLock(locksDir, cwd, pid = process.pid, claim = null) {
  const requested = normalizeTree(cwd);
  const held = claim?.held ?? [...new Set([treeScope(requested), requested])]
    .map((tree) => ({ path: lockPathFor(locksDir, tree), tree }));
  for (const entry of [...held].reverse()) releaseOwnedPath(entry.path, entry.tree, pid);
}
