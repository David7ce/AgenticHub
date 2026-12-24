import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readHistory, updateHistory } from '../repos/history.mjs';
import { buildAccounts, classifyCommit } from '../core/accounts.mjs';

const users = { Me: { login: 'Me', node_id: 'U1', type: 'User' }, Org: { login: 'Org', node_id: 'O1', type: 'Organization' }, Other: { login: 'Other', node_id: 'U2', type: 'User' } };
const commit = (date, email) => ({ message: 'x\n\nCo-Authored-By: Claude <noreply@anthropic.com>', author: { date: `${date}T23:30:00+01:00`, email, name: 'n' } });

function fakeGh(calls) {
  return async (args) => {
    if (args[1] === 'user') return 'Me\n';
    if (args[1].startsWith('users/')) return JSON.stringify(users[args[1].slice(6)]);
    const field = (key) => args.find((a) => a.startsWith(`${key}=`))?.slice(key.length + 1);
    calls.push(field('name'));
    const query = field('query');
    const page = (nodes, next = null) => ({ pageInfo: { hasNextPage: Boolean(next), endCursor: next }, nodes });
    const target = { all: { totalCount: 9 } };
    if (query.includes('a0:')) target.a0 = page([commit('2026-01-02', 'me@x')], field('name') === 'long' ? 'c1' : null);
    if (query.includes('a1:')) target.a1 = page([commit('2026-02-03', 'other@x')]);
    if (query.includes('more:')) target.more = page([commit('2026-01-01', 'me@x')]);
    return JSON.stringify({ data: { repository: { defaultBranchRef: { target } } } });
  };
}
const repo = (name, pushedAt = 't1') => ({ owner: 'Org', name, pushedAt });

test('each account\'s commits are fetched once, and again only after a push', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'history-')), 'history.json');
  const calls = [];
  const options = { path, extra: ['Org', 'Other'], run: fakeGh(calls), log: () => {} };
  await updateHistory([repo('a'), repo('long')], options);
  const first = readHistory(path);
  assert.equal(first.repos['org/a'].total, 9);
  assert.deepEqual(first.repos['org/a'].commits.map((c) => c.slice(0, 2)), [['2026-01-02', 'me@x'], ['2026-02-03', 'other@x']]);
  assert.equal(first.repos['org/a'].commits[0][3], 'Claude <noreply@anthropic.com>');
  assert.equal(first.repos['org/long'].commits.length, 3, 'the second page is read');
  assert.deepEqual(first.accounts, { Me: ['me@x'], Other: ['other@x'] });
  calls.length = 0;
  await updateHistory([repo('a'), repo('long', 't2')], options);
  assert.deepEqual([...new Set(calls)], ['long']);
});

test('a second account of the owner counts as the owner, under its own name', () => {
  const accounts = buildAccounts({ name: 'Me', emails: ['me@x'] });
  accounts.push({ name: 'Other', emails: ['other@x'], mine: true });
  assert.deepEqual(classifyCommit({ email: 'other@x' }, accounts), { owner: true, account: 'Other', ai: [] });
});
