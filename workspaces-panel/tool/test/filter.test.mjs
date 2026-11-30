// Users and Projects filters, and the identity they work on.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCatalog, GENERAL, makeIdentify, repoIdentity, UNASSIGNED } from '../core/identity.mjs';
import { folderLabels } from '../core/labels.mjs';
import {
  ALL_FILTER, allowedEntries, decodeFilter, encodeFilter, filterKey, matchesFilter, setFilterRepos, setFilterUsers,
} from '../pages/shared/filter-state.mjs';

const ROOT = 'D:/W';
const USERS = { '*': 'Ana' };
const repo = (local, owner, project, displayName) => ({ local: `D:\\W\\${local}`, owner, project, name: displayName, displayName });
const ROWS = [
  repo('Ana-user\\Ana-code\\web-app\\atlas', 'Ana', 'Web App', 'Atlas'),
  repo('Ana-user\\Ana-code\\web-app\\tracker', 'Ana', 'Web App', 'Tracker'),
  repo('Hub', 'Ana', 'Hub', 'Hub'),
  repo('Hub\\panel\\working', 'Ana', 'Hub', 'Hub Private'),
  repo('Bea-user\\wiki\\vault', 'Bea', 'Wiki, A/B', 'Vault'),
  repo('Git-clones\\x', 'Ana', 'Git Clone', 'X'),
];
const CATALOG = buildCatalog(ROWS.map(repoIdentity));
const key = (name) => filterKey(CATALOG.find((e) => e.repo === name));
const ALL = { ...ALL_FILTER };

test('a ledger path becomes user, project and repo, never a path', () => {
  const identify = makeIdentify(ROWS, ROOT, USERS);
  assert.deepEqual(identify('Ana-user/Ana-code/web-app/atlas'), { user: 'Ana', project: 'Web App', repo: 'Atlas' });
  assert.deepEqual(identify('ana-user/ana-code/web-app/ATLAS/src'), { user: 'Ana', project: 'Web App', repo: 'Atlas' });
  assert.deepEqual(identify('Hub/agent'), { user: 'Ana', project: 'Hub', repo: 'Hub' });
  assert.deepEqual(identify('Hub/panel/working'), { user: 'Ana', project: 'Hub', repo: 'Hub Private' });
  assert.deepEqual(identify('workspace-root'), { user: 'Ana', project: GENERAL, repo: GENERAL });
  assert.deepEqual(identify('Bea-user/wiki'), { user: 'Bea', project: 'Wiki', repo: 'Wiki' });
  assert.deepEqual(identify('Ana-user'), { user: 'Ana', project: GENERAL, repo: GENERAL });
  for (const label of ['temporary', 'external/Foo', 'unknown-project', '.cache', 'Hubble']) assert.deepEqual(identify(label), UNASSIGNED, label);
});

test('folders outside a *-user account belong to the configured user', () => {
  assert.deepEqual(folderLabels(['Vaults', 'x'], USERS), { owner: 'Ana', project: 'Vaults' });
  assert.deepEqual(folderLabels(['Vaults', 'x'], { Vaults: 'Bea', '*': 'Ana' }), { owner: 'Bea', project: 'Vaults' });
  assert.deepEqual(folderLabels(['Bea-user', 'x'], USERS), { owner: 'Bea', project: '' });
  assert.deepEqual(folderLabels(['Vaults', 'x']), { owner: 'Vaults', project: '' });
});

test('the catalog has no reference clones or unassigned items', () => {
  assert.deepEqual([...new Set(CATALOG.map((e) => e.project))], ['Hub', 'Web App', 'Wiki, A/B']);
  assert.deepEqual(buildCatalog([UNASSIGNED]), []);
});

test('projects depend on users: removing a user drops theirs, adding one brings theirs', () => {
  const onlyAna = setFilterUsers(CATALOG, ALL, ['Ana']);
  assert.deepEqual([...new Set(allowedEntries(CATALOG, onlyAna).map((e) => e.user))], ['Ana']);
  const picked = setFilterRepos(CATALOG, ALL, [key('Atlas'), key('Vault')]);
  const left = setFilterUsers(CATALOG, picked, ['Ana']);
  assert.deepEqual(left.repos, [key('Atlas')]);
  assert.deepEqual(setFilterUsers(CATALOG, left, ['Ana', 'Bea']), { users: null, repos: [key('Atlas'), key('Vault')] });
  // Only Bea's project was selected: without Bea, that is no project filter at all.
  assert.deepEqual(setFilterUsers(CATALOG, setFilterRepos(CATALOG, ALL, [key('Vault')]), ['Ana']), { users: ['Ana'], repos: null });
});

test('choosing everything is the same as no filter, and none is a state of its own', () => {
  assert.deepEqual(setFilterUsers(CATALOG, ALL, ['Bea', 'Ana']), ALL);
  assert.deepEqual(setFilterRepos(CATALOG, ALL, CATALOG.map((e) => filterKey(e))), ALL);
  const none = setFilterRepos(CATALOG, ALL, []);
  assert.deepEqual(none, { users: null, repos: [] });
  assert.ok(ROWS.map(repoIdentity).every((item) => !matchesFilter(none, item)));
  assert.ok(ROWS.map(repoIdentity).every((item) => !matchesFilter({ users: [], repos: null }, item)));
});

test('items without a project show only when nothing is filtered; clones follow the user', () => {
  const ana = setFilterUsers(CATALOG, ALL, ['Ana']);
  assert.equal(matchesFilter(ALL, UNASSIGNED), true);
  assert.equal(matchesFilter(ana, UNASSIGNED), false);
  const clone = repoIdentity(ROWS.at(-1));
  assert.equal(matchesFilter(ana, clone), true);
  assert.equal(matchesFilter(setFilterUsers(CATALOG, ALL, ['Bea']), clone), false);
  assert.equal(matchesFilter(setFilterRepos(CATALOG, ALL, [key('Atlas')]), clone), true);
});

test('the URL keeps the filter, with odd names, and ignores what it does not know', () => {
  const states = [ALL, setFilterUsers(CATALOG, ALL, ['Bea']), setFilterUsers(CATALOG, ALL, []),
    setFilterRepos(CATALOG, ALL, []), setFilterRepos(CATALOG, ALL, [key('Vault'), key('Atlas')]),
    setFilterRepos(CATALOG, setFilterUsers(CATALOG, ALL, ['Ana']), [key('Hub'), key('Hub Private')])];
  for (const state of states) assert.deepEqual(decodeFilter(CATALOG, `#ws-tab-focus&${encodeFilter(CATALOG, state)}`), state);
  assert.ok(encodeFilter(CATALOG, states.at(-1)).endsWith('p:Ana/Hub'), 'a whole project is one key');
  assert.equal(decodeFilter(CATALOG, '#roadmap'), null);
  assert.equal(decodeFilter(CATALOG, ''), null);
  assert.equal(decodeFilter(CATALOG, null), null);
  assert.deepEqual(decodeFilter(CATALOG, '#f=u:Nobody;p:Nobody/X'), ALL);
  assert.deepEqual(decodeFilter(CATALOG, '#f=u:Ana;p:Bea/Wiki'), { users: ['Ana'], repos: null });
  assert.deepEqual(decodeFilter(CATALOG, '#f=garbage'), ALL);
  assert.deepEqual(decodeFilter(CATALOG, '#f=u:%E0%A4%A'), ALL);
});
