// identity.mjs — whose project a path belongs to, with the names the Repos page shows.
// Paths only classify; they are never shown as project names.

import { relative } from 'node:path';

import { folderLabels, userOf } from './labels.mjs';

/** Sessions opened at the workspace root: the ledger cannot say which repo they touched. */
export const GENERAL = 'Workspaces (general)';
export const UNASSIGNED = { user: '', project: '', repo: '' };

const slashes = (path) => String(path).replace(/\\/g, '/');

/** `identify(label)` for a ledger label (a root-relative path), from the scanned repos. */
export function makeIdentify(rows, root, users = {}) {
  const repos = rows
    .map((row) => ({ path: slashes(relative(root, row.local)).toLowerCase(), ...repoIdentity(row) }))
    .sort((a, b) => b.path.length - a.path.length);
  const tops = new Set(repos.map((r) => r.path.split('/')[0]));
  return (label) => {
    const path = slashes(label);
    if (path === 'workspace-root') {
      const user = userOf('', users);
      return user ? { user, project: GENERAL, repo: GENERAL } : UNASSIGNED;
    }
    const lower = path.toLowerCase();
    const hit = repos.find((r) => lower === r.path || lower.startsWith(`${r.path}/`));
    if (hit) return { user: hit.user, project: hit.project, repo: hit.repo };
    // A folder that holds repos, without being one.
    const parts = path.split('/');
    if (!tops.has(parts[0].toLowerCase())) return UNASSIGNED;
    const { owner, project } = folderLabels([...parts, '_'], users);
    const name = project || GENERAL;
    return { user: owner, project: name, repo: name };
  };
}

export function repoIdentity(row) {
  const repo = row.displayName || row.name;
  return { user: row.owner, project: row.project || repo, repo };
}

/** The distinct identities the filters offer, sorted. Reference clones are not projects. */
export function buildCatalog(items) {
  const seen = new Map();
  for (const { user, project, repo } of items) {
    if (user && project !== 'Git Clone') seen.set(JSON.stringify([user, project, repo]), { user, project, repo });
  }
  return [...seen.values()].sort((a, b) => a.user.localeCompare(b.user)
    || a.project.localeCompare(b.project) || a.repo.localeCompare(b.repo));
}
