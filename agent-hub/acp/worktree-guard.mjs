// worktree-guard.mjs -- keep a run inside the agent worktree it was given.
//
// A hub-managed run works in `<repo>/.git/agent-worktrees/<id>`. Agents that
// run with allow-all (OpenCode's build mode) never ask before editing, so a
// prompt naming the repo's absolute path was enough for one to write to the
// main checkout instead (seen 2026-12-04). Two pieces close that:
//
//   localizePrompt  rewrites the repo path in the prompt to the worktree and
//                   says where to work, before the agent sees it;
//   escapingPath    names the first file a mutating tool call touches outside
//                   the worktree (or the temp dir), so hub-acp can stop the turn.
//
// This is a guard on what the agent reports, not an OS sandbox: a shell
// command that writes elsewhere is not seen here.

import { tmpdir } from 'node:os';
import { posix, win32 } from 'node:path';
import { isInside } from './consent.mjs';

const MUTATING = new Set(['edit', 'delete', 'move']);
const MARKER = /[\\/]\.git[\\/]agent-worktrees[\\/][^\\/]+[\\/]?$/i;

/** The repo a hub worktree belongs to, or null when `cwd` is not one. */
export function worktreeRepo(cwd) {
  const text = String(cwd ?? '');
  const match = MARKER.exec(text);
  return match ? text.slice(0, match.index) : null;
}

/** Paths a tool call says it touches: its locations, else its raw input. */
export function toolPaths(update) {
  const paths = [];
  for (const location of Array.isArray(update?.locations) ? update.locations : []) {
    if (typeof location?.path === 'string' && location.path) paths.push(location.path);
  }
  const raw = update?.rawInput;
  if (raw && typeof raw === 'object' && typeof raw.command !== 'string') {
    for (const key of ['filePath', 'file_path', 'path', 'destination', 'newPath']) {
      if (typeof raw[key] === 'string' && raw[key]) paths.push(raw[key]);
    }
  }
  return paths;
}

/**
 * The first path a mutating tool call touches outside `root` and the extra
 * allowed roots, or null. Read-only kinds and calls that name no path pass.
 */
export function escapingPath(update, root, { allowed = [tmpdir()], platform = process.platform } = {}) {
  if (!root) return null;
  const kind = String(update?.kind ?? '');
  if (!MUTATING.has(kind)) return null;
  const repo = worktreeRepo(root);
  const { resolve } = platform === 'win32' ? win32 : posix;
  for (const path of toolPaths(update)) {
    // A relative path is relative to the run's cwd, which is the worktree.
    const full = resolve(root, path);
    if (isInside(full, root, platform)) continue;
    // The main checkout is never an allowed place, even under an allowed dir.
    if (repo && isInside(full, repo, platform)) return path;
    if (allowed.some((dir) => dir && isInside(full, dir, platform))) continue;
    return path;
  }
  return null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The prompt the agent sees in a worktree: every spelling of the repo path
 * (either slash, any case, a trailing separator) becomes the worktree path, and
 * a closing line says where the working copy is. Prompts for runs that are not in
 * a hub worktree come back unchanged.
 */
export function localizePrompt(prompt, cwd) {
  const repo = worktreeRepo(cwd);
  const text = String(prompt ?? '');
  if (!repo) return text;
  const worktree = String(cwd).replace(/[\\/]+$/, '');
  // Match the repo path with either separator, not followed by more of a name
  // (so D:\repo does not rewrite D:\repo-other).
  const parts = repo.replace(/[\\/]+$/, '').split(/[\\/]+/).map(escapeRe);
  const pattern = new RegExp(`${parts.join('[\\\\/]+')}(?![\\w.-])`, 'gi');
  const rewritten = text.replace(pattern, worktree);
  const note = `Tu copia de trabajo es ${worktree} (un worktree de ${repo}). ` +
    'Lee, edita, prueba y haz commit solo ahí; no escribas en ' + repo + ' ni fuera de tu copia. ' +
    'Your working copy is that folder: write only inside it.';
  return `${rewritten}\n\n${note}`;
}
