// remotes.mjs — every repository of the owner's GitHub accounts, cached in local/remotes.json.
//
// The listing needs `gh` signed in and the network; `build` only reads the cache.
// Which of them are on this machine is worked out at build time and never tracked.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { displayLabel, folderLabels } from '../core/labels.mjs';
import { LOCAL_DIR, PROJECTS_DIR } from '../core/paths.mjs';
import { repoKeyFromWebUrl } from './stars.mjs';

export const REMOTES_PATH = join(LOCAL_DIR, 'remotes.json');
/** Private note: accounts that are also the owner's, `Account` or `Account => User`. */
export const OWNERS_PATH = join(PROJECTS_DIR, 'working', 'owners.txt');
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const FIELDS = 'name,url,isFork,isArchived,pushedAt,createdAt,stargazerCount';

const SHARED = '.[] | {owner: .owner.login, name, url: .html_url, fork, archived, pushedAt: .pushed_at, createdAt: .created_at, stars: .stargazers_count}';

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 });

export function parseOwners(text) {
  const owners = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const [account, user] = line.split('=>').map((part) => part.trim());
    if (account && !account.startsWith('#')) owners[account] = user || null;
  }
  return owners;
}

export const readOwners = (path = OWNERS_PATH) => (existsSync(path) ? parseOwners(readFileSync(path, 'utf8')) : {});

/** The signed-in account, its organisations and `extra`, with all their repositories. */
export function fetchRemotes({ extra = [], run = gh } = {}) {
  const lines = (text) => text.split(/\r?\n/).filter(Boolean);
  const accounts = [...lines(run(['api', 'user', '-q', '.login'])), ...lines(run(['api', 'user/orgs', '-q', '.[].login']))];
  for (const account of extra) {
    if (!accounts.some((a) => a.toLowerCase() === account.toLowerCase())) accounts.push(account);
  }
  const listed = accounts.flatMap((owner) => JSON.parse(run(['repo', 'list', owner, '--limit', '1000', '--json', FIELDS]))
    .map((r) => ({
      owner, name: r.name, url: r.url, fork: r.isFork, archived: r.isArchived,
      pushedAt: r.pushedAt, createdAt: r.createdAt, stars: r.stargazerCount,
    })));
  // Other people's repositories the account collaborates on.
  const shared = lines(run(['api', '--paginate', 'user/repos?per_page=100&affiliation=collaborator', '-q', SHARED]))
    .map((line) => JSON.parse(line));
  const seen = new Set(listed.map((r) => `${r.owner}/${r.name}`.toLowerCase()));
  return [...listed, ...shared.filter((r) => !seen.has(`${r.owner}/${r.name}`.toLowerCase()))];
}

function readCache(path) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(value?.repos) ? value : null;
  } catch {
    return null;
  }
}

export const readRemotes = (path = REMOTES_PATH) => readCache(path)?.repos ?? [];
export const remotesListedAt = (path = REMOTES_PATH) => readCache(path)?.fetchedAt ?? null;

/** Renew a cache older than `maxAge` (a day), or any with `force`. A failure keeps the old one. */
export function updateRemotes({ path = REMOTES_PATH, now = new Date(), force = false, maxAge = MAX_AGE_MS, run = gh, extra = Object.keys(readOwners()), log = console.log } = {}) {
  const cache = readCache(path);
  if (!force && cache && now - Date.parse(cache.fetchedAt) < maxAge) return false;
  try {
    const repos = fetchRemotes({ extra, run });
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify({ fetchedAt: now.toISOString(), repos }, null, 2)}\n`);
    log(`remotes: ${repos.length} repositories listed`);
    return true;
  } catch (error) {
    log(`remotes: not listed (${String(error.message).split('\n')[0]}); ${cache ? 'keeping the last list' : 'only local repositories are shown'}`);
    return false;
  }
}

/** Page rows for the remotes that have no clone among `rows`. */
export function remoteOnlyRows(rows, remotes, { defaultUser, owners = {} }) {
  const here = new Set(rows.map((row) => repoKeyFromWebUrl(row.webUrl)?.toLowerCase()).filter(Boolean));
  const stamp = (iso) => String(iso ?? '').replace('T', ' ').slice(0, 16);
  return remotes.filter((r) => !here.has(`${r.owner}/${r.name}`.toLowerCase())).map((r) => {
    const user = owners[r.owner] || (r.owner in owners ? r.owner : defaultUser);
    // The same project names the folders give: an organisation is its own project.
    const project = r.owner.toLowerCase() === user.toLowerCase()
      ? user : folderLabels([`${user}-user`, r.owner, r.name], {}, {}).project;
    return {
      owner: user, project, name: r.name, displayName: displayLabel(r.name), local: '', remote: r.url, webUrl: r.url, remoteHost: 'GitHub',
      branch: '', created: stamp(r.createdAt), lastCommit: stamp(r.pushedAt), commits: null,
      dirty: 0, ahead: 0, behind: 0, hasUpstream: false, stashes: 0, otherBranches: [], working: false,
      stars: r.stars ?? null, remoteOnly: true, fork: r.fork,
      // Archived and not cloned: kept for the record. Never listed, its commits still count.
      hidden: Boolean(r.archived), key: `${r.owner}/${r.name}`.toLowerCase(),
    };
  });
}
