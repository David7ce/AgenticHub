// projects.mjs — which project each repository of the table belongs to.
//
// The folders decide for organisations; a personal account's repositories are
// "<account> Code", and a private note can group any repository under a project.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { displayLabel } from '../core/labels.mjs';
import { PROJECTS_DIR } from '../core/paths.mjs';
import { repoKeyFromWebUrl } from './stars.mjs';

/** Private note: `owner/repo => Project` lines. */
export const PROJECTS_PATH = join(PROJECTS_DIR, 'working', 'projects.txt');
const KEPT = new Set(['Git Fork', 'Git Clone']);

export function parseProjects(text) {
  const mapping = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const [repo, project] = line.split('=>').map((part) => part.trim());
    if (project && !repo.startsWith('#')) mapping[repo.toLowerCase()] = project;
  }
  return mapping;
}

export const readProjects = (path = PROJECTS_PATH) => (existsSync(path) ? parseProjects(readFileSync(path, 'utf8')) : {});

/** Private note: one `owner/repo` per line, pinned to the top of the table on every machine. */
export const PINS_PATH = join(PROJECTS_DIR, 'working', 'pins.txt');

export const parsePinList = (text) => String(text ?? '').split(/\r?\n/)
  .map((line) => line.trim().toLowerCase()).filter((line) => line && !line.startsWith('#'));

export const readPinList = (path = PINS_PATH) => (existsSync(path) ? parsePinList(readFileSync(path, 'utf8')) : []);

/** Sets `project` (and `stars`, `fork`) on local and remote-only rows alike, in place. */
export function applyProjects(rows, { accounts, mapping = {}, remotes = [] }) {
  const personal = new Map(accounts.map((name) => [name.toLowerCase(), name]));
  const listed = new Map(remotes.map((r) => [`${r.owner}/${r.name}`.toLowerCase(), r]));
  for (const row of rows) {
    const full = repoKeyFromWebUrl(row.webUrl);
    const key = full?.toLowerCase();
    if (key && row.stars == null) row.stars = listed.get(key)?.stars ?? null;
    if (listed.get(key)?.fork || row.project === 'Git Fork') row.fork = true;
    const mapped = key && mapping[key];
    if (mapped === '-') {
      row.hidden = true;
      continue;
    }
    if (mapped) {
      // Listed by name, so it is the owner's own work even when it began as a fork.
      Object.assign(row, { project: mapped, ...(row.fork && { fork: false }) });
      row.displayName = displayLabel(full.split('/')[1]);
      continue;
    }
    if (KEPT.has(row.project)) continue;
    const account = full
      ? personal.get(full.split('/')[0].toLowerCase())
      : /[\\/][^\\/]+-code[\\/]/i.test(row.local) && row.owner;
    if (account) row.project = `${account} Code`;
  }
  return rows;
}
