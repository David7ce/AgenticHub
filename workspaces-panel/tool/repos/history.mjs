// history.mjs — the owner's commits in every GitHub repository, cached in local/history.json.
//
// Clones are counted with git; this covers what is not cloned, public and private,
// on the default branch. A repository is asked again only after a new push.

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { LOCAL_DIR } from '../core/paths.mjs';
import { mapPool } from '../core/pool.mjs';

export const HISTORY_PATH = join(LOCAL_DIR, 'history.json');

const exec = promisify(execFile);
const gh = async (args) => (await exec('gh', args, { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 32 * 1024 * 1024 })).stdout;

const PAGE = 'pageInfo { hasNextPage endCursor } nodes { message author { date email name } }';
const history = (alias, id, after = '') => `${alias}: history(first: 100${after}, author: { id: "${id}" }) { ${PAGE} }`;
const query = (fields, vars = '') => `query($owner: String!, $name: String!${vars}) { repository(owner: $owner, name: $name) {
  defaultBranchRef { target { ... on Commit { ${fields} } } } } }`;

/** `[date, email, name, co-authors]`: what classifyCommit needs, as git log gives it. */
const tuple = ({ message, author }) => [
  String(author.date).slice(0, 10), author.email ?? '', author.name ?? '',
  [...String(message).matchAll(/^co-authored-by:\s*(.+)$/gim)].map((m) => m[1].trim()).join('\u001f'),
];

async function ask(run, repo, text, after) {
  const args = ['api', 'graphql', '-f', `query=${text}`, '-f', `owner=${repo.owner}`, '-f', `name=${repo.name}`];
  if (after) args.push('-f', `after=${after}`);
  return JSON.parse(await run(args)).data.repository.defaultBranchRef?.target ?? null;
}

async function fetchRepo(run, repo, accounts) {
  const fields = ['all: history { totalCount }', ...accounts.map((a, i) => history(`a${i}`, a.id))].join(' ');
  const target = await ask(run, repo, query(fields));
  const commits = [];
  const emails = {};
  for (const [i, account] of accounts.entries()) {
    let page = target?.[`a${i}`];
    while (page) {
      for (const node of page.nodes) {
        commits.push(tuple(node));
        (emails[account.login] ??= new Set()).add(node.author.email);
      }
      if (!page.pageInfo.hasNextPage) break;
      const next = query(history('more', account.id, ', after: $after'), ', $after: String!');
      page = (await ask(run, repo, next, page.pageInfo.endCursor))?.more;
    }
  }
  return {
    pushedAt: repo.pushedAt, total: target?.all.totalCount ?? 0, commits,
    emails: Object.fromEntries(Object.entries(emails).map(([login, set]) => [login, [...set]])),
  };
}

export function readHistory(path = HISTORY_PATH) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    if (value?.repos) return value;
  } catch { /* no cache yet */ }
  return { ids: [], accounts: {}, repos: {} };
}

/** The signed-in account and those of `extra` that are people, not organisations. */
async function ownerAccounts(run, extra) {
  const logins = [(await run(['api', 'user', '-q', '.login'])).trim(), ...extra];
  const found = new Map();
  for (const login of logins) {
    const user = JSON.parse(await run(['api', `users/${login}`]));
    if (user.type === 'User') found.set(user.node_id, { login: user.login, id: user.node_id });
  }
  return [...found.values()];
}

/** Bring the cache up to the listed `repos`. A repository that fails keeps what it had. */
export async function updateHistory(repos, { path = HISTORY_PATH, extra = [], run = gh, log = console.log, jobs = 4 } = {}) {
  let accounts;
  try {
    accounts = await ownerAccounts(run, extra);
  } catch (error) {
    log(`history: not read (${String(error.message).split('\n')[0]})`);
    return false;
  }
  const cache = readHistory(path);
  const ids = accounts.map((a) => a.id);
  const sameAccounts = JSON.stringify(cache.ids) === JSON.stringify(ids);
  const entries = {};
  const stale = [];
  for (const repo of repos) {
    const key = `${repo.owner}/${repo.name}`.toLowerCase();
    if (cache.repos[key]) entries[key] = cache.repos[key];
    if (!sameAccounts || cache.repos[key]?.pushedAt !== repo.pushedAt) stale.push({ ...repo, key });
  }
  let failed = 0;
  await mapPool(stale, jobs, async (repo) => {
    try {
      entries[repo.key] = await fetchRepo(run, repo, accounts);
    } catch {
      failed += 1;
    }
  });
  const emails = {};
  for (const entry of Object.values(entries)) {
    for (const [login, list] of Object.entries(entry.emails ?? {})) {
      emails[login] = [...new Set([...(emails[login] ?? []), ...list])];
    }
  }
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify({ ids, accounts: emails, repos: entries }));
  renameSync(temp, path);
  if (stale.length) log(`history: ${stale.length - failed} repositories read${failed ? `, ${failed} failed` : ''}`);
  return true;
}
