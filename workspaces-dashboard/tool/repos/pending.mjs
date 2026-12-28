// pending.mjs — what still needs commit, push or pull, without syncing the tree.
//
// Reading a clone costs no network. Only one that GitHub says was pushed after
// its last fetch is fetched; nothing runs in the background.

import { statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

import { git, runGit } from '../core/git.mjs';
import { OVERRIDES, readExclusions } from '../core/local.mjs';
import { resolveRoot } from '../core/paths.mjs';
import { mapPool } from '../core/pool.mjs';
import { resolveRemote } from './remote.mjs';
import { DEFAULT_DEPTH, filterExcludedRepos, findRepos, readHiddenWork, readState } from './scan.mjs';
import { repoKeyFromWebUrl } from './stars.mjs';

// A failed fetch leaves an empty FETCH_HEAD behind: that is no contact.
const mtime = (path) => {
  try {
    const stat = statSync(path);
    return stat.size ? stat.mtimeMs : 0;
  } catch { return 0; }
};

/** When this clone last heard from its remote: fetch, push or the clone itself. */
async function lastContact(repo, upstream) {
  const dir = await git(repo, ['rev-parse', '--absolute-git-dir']);
  if (!dir) return 0;
  const refs = upstream ? [`refs/remotes/${upstream}`, `logs/refs/remotes/${upstream}`] : [];
  return Math.max(...['FETCH_HEAD', 'packed-refs', 'config', ...refs].map((file) => mtime(join(dir, file))));
}

/** `pushedAt` per `owner/repo` of the GitHub list -> "was it pushed after `contact`?" */
export function pushedAfter(remotes) {
  const pushed = new Map(remotes.map((r) => [`${r.owner}/${r.name}`.toLowerCase(), Date.parse(r.pushedAt)]));
  return ({ key, contact }) => Boolean(key && pushed.get(key) > contact);
}

/** For `sync`: true only when GitHub lists the repo and nothing was pushed since this clone's last contact. */
export function unchangedSince(remotes) {
  const pushed = new Map(remotes.map((r) => [`${r.owner}/${r.name}`.toLowerCase(), Date.parse(r.pushedAt)]));
  return async (repo, key, upstream) => pushed.has(key) && pushed.get(key) < await lastContact(repo, upstream);
}

async function inspect(path, repo, { pushedSince, onFetch }) {
  const ignoreChanges = OVERRIDES[basename(repo)]?.ignoreChanges ?? [];
  let [state, remote] = await Promise.all([readState(repo, { ignoreChanges }), git(repo, ['remote', 'get-url', 'origin'])]);
  if (!state) return { path, name: basename(repo), todo: ['ilegible (git status falla)'] };

  let failed = false;
  const key = repoKeyFromWebUrl(resolveRemote(remote ?? '').webUrl)?.toLowerCase();
  if (remote && pushedSince({ path, key, contact: await lastContact(repo, state.upstream) })) {
    onFetch(path);
    failed = !(await runGit(repo, ['fetch', '--quiet'], { timeout: 180_000 })).ok;
    state = await readState(repo, { ignoreChanges });
  }

  const { stashes, otherBranches } = await readHiddenWork(repo);
  const untracked = state.changes.untracked ?? 0;
  const todo = [
    state.dirty > untracked && `commit ${state.dirty - untracked}`,
    untracked && `sin seguimiento ${untracked}`,
    state.ahead && `push ${state.ahead}`,
    state.behind && `pull ${state.behind}`,
    failed && 'fetch falló',
    !remote && 'sin remoto (solo en este PC)',
    remote && !state.upstream && `rama ${state.branch} sin upstream`,
    otherBranches.length && `ramas sin subir: ${otherBranches.join(', ')}`,
    stashes && `stash ${stashes}`,
  ].filter(Boolean);
  return { path, name: basename(repo), key, todo };
}

export async function pendingRepos({ root, depth = DEFAULT_DEPTH, jobs = 8, pushedSince = () => false, onFetch = () => {} } = {}) {
  const base = resolveRoot(root);
  const repos = filterExcludedRepos(findRepos(base, depth), base, readExclusions());
  const all = await mapPool(repos, jobs, (repo) => inspect(relative(base, repo).replace(/\\/g, '/') || '.', repo, { pushedSince, onFetch }));
  return { total: all.length, pending: all.filter((r) => r.todo.length).sort((a, b) => a.path.localeCompare(b.path)) };
}

export function pendingText({ total, pending }, listedAt, now = new Date()) {
  const minutes = Math.round((now - Date.parse(listedAt)) / 60_000);
  const age = !listedAt ? 'sin lista de GitHub' : `lista de GitHub de hace ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`}`;
  const width = Math.max(0, ...pending.map((r) => r.path.length));
  const behind = pending.filter((r) => r.todo.some((t) => t.startsWith('pull '))).map((r) => r.name);
  return [
    age,
    ...pending.map((r) => `  ${r.path.padEnd(width)}  ${r.todo.join(' · ')}`),
    `${total - pending.length} repos sin nada pendiente`,
    ...(behind.length ? [`bajar solo los atrasados: node workspaces-dashboard/tool/cli.mjs sync ${behind.join(' ')}`] : []),
  ].join('\n');
}
