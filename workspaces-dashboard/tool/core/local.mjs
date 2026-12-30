// local.mjs — everything read from workspaces-dashboard/local/ (per-machine, ignored by git).
// See local/README.md for the shape of each file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { usersWithDefault } from './labels.mjs';
import { LOCAL_DIR } from './paths.mjs';

/**
 * A JSON file from local/, or `fallback` when it is absent or empty. A file
 * that exists but is broken is an error: silently ignoring it would publish
 * wrong owners or show excluded repos.
 */
export function readLocalJson(name, fallback, dir = LOCAL_DIR) {
  const path = join(dir, name);
  if (!existsSync(path)) return fallback;
  const text = readFileSync(path, 'utf8').trim();
  if (!text) return fallback;
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`workspaces-dashboard/local/${name} is not valid JSON: ${error.message}`);
  }
  const wantArray = Array.isArray(fallback);
  if (Array.isArray(value) !== wantArray || value === null || typeof value !== 'object') {
    throw new Error(`workspaces-dashboard/local/${name} must be a JSON ${wantArray ? 'array' : 'object'}`);
  }
  return value;
}

const config = readLocalJson('config.json', {});

/** Owner of repos with no owner folder (Code-library/). */
export const GITHUB_USER = process.env.AGENTHUB_GITHUB_USER || config.githubUser || 'local-user';
/**
 * Whose commits the activity view counts: `author` in config.json is one email or an
 * array of them (AGENTHUB_AUTHOR: comma-separated). A commit by any of them counts.
 */
const rawAuthors = process.env.AGENTHUB_AUTHOR ? process.env.AGENTHUB_AUTHOR.split(',') : config.author;
export const AUTHORS = (Array.isArray(rawAuthors) ? rawAuthors : [rawAuthors])
  .map((a) => String(a ?? '').trim())
  .filter(Boolean);
if (!AUTHORS.length) AUTHORS.push('local@localhost');
/**
 * Display form, e.g. for "N commits by …": the account name, never an address.
 * `authorName` in config.json overrides it.
 */
export const AUTHOR = config.authorName || config.githubUser || 'local-user';
/** Billing groups hidden from the spend pages (`hiddenAgents` in config.json), e.g. `["zen"]`. */
export const HIDDEN_AGENTS = new Set((Array.isArray(config.hiddenAgents) ? config.hiddenAgents : [])
  .map((agent) => String(agent ?? '').trim()).filter(Boolean));
/** Per-repo `owner` / `project` / `name` / `working` / `ignoreChanges` exceptions, keyed by folder name. */
export const OVERRIDES = readLocalJson('overrides.json', {});
/** Top-level folder -> user, `*` for any other (default: `githubUser`); see local/README.md. */
export const USERS = usersWithDefault(readLocalJson('users.json', {}), process.env.AGENTHUB_GITHUB_USER || config.githubUser);
/**
 * Folder path -> project (`local/projects.json`), applied to repo and usage
 * labels. Keys are root-relative folder paths, lowercased here; the longest
 * matching prefix wins. A per-repo `overrides.json` `project` still wins for
 * repos. See local/README.md.
 */
export const PROJECTS = Object.fromEntries(Object.entries(readLocalJson('projects.json', {}))
  .map(([path, project]) => [String(path).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase(), String(project)])
  .filter(([path]) => path));
/** Pinned owner avatars, keyed by normalised owner name. */
export const OWNER_ICON_PINS = readLocalJson('icons.json', {});

function readPathList(name, dir) {
  const value = readLocalJson(name, [], dir);
  if (value.some((entry) => typeof entry !== 'string')) {
    throw new Error(`workspaces-dashboard/local/${name} must contain only root-relative path strings`);
  }
  return value;
}

/** Root-relative paths to leave out of the scan. */
export const readExclusions = (dir) => readPathList('exclusions.json', dir);
/** Root-relative project paths whose tokens do not count as spend. */
export const readUsageExclusions = (dir) => readPathList('usage-exclusions.json', dir)
  .map((path) => path.replace(/\\/g, '/').replace(/\/+$/, '')).filter(Boolean);
