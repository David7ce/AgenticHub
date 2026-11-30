// Users and Projects filters, and the identity they work on.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCatalog, makeIdentify, repoIdentity, UNASSIGNED } from '../core/identity.mjs';
import { folderLabels } from '../core/labels.mjs';
import {
  decodeFilter, encodeFilter, filterKey, filterProjects, matchesFilter, noFilter, toggleFilterUser, withProject,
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
const WEB = filterKey({ user: 'Ana', project: 'Web App' });
const WIKI = filterKey({ user: 'Bea', project: 'Wiki, A/B' });

test('a ledger path becomes user, project and repo, never a path', () => {
  const identify = makeIdentify(ROWS, ROOT, USERS);
  assert.deepEqual(identify('Ana-user/Ana-code/web-app/atlas'), { user: 'Ana', project: 'Web App', repo: 'Atlas' });
  assert.deepEqual(identify('ana-user/ana-code/web-app/ATLAS/src'), { user: 'Ana', project: 'Web App', repo: 'Atlas' });
  assert.deepEqual(identify('Hub/agent'), { user: 'Ana', project: 'Hub', repo: 'Hub' });
  assert.deepEqual(identify('Hub/panel/working'), { user: 'Ana', project: 'Hub', repo: 'Hub Private' });
  assert.deepEqual(identify('workspace-root'), { user: 'Ana', project: '', repo: '' });
  assert.deepEqual(identify('Bea-user/wiki'), { user: 'Bea', project: 'Wiki', repo: 'Wiki' });
  assert.deepEqual(identify('Ana-user'), { user: 'Ana', project: '', repo: '' });
  for (const label of ['temporary', 'external/Foo', 'unknown-project', '.cache', 'Hubble']) assert.deepEqual(identify(label), UNASSIGNED, label);
});

test('folders outside a *-user account belong to the configured user', () => {
  assert.deepEqual(folderLabels(['Vaults', 'x'], USERS), { owner: 'Ana', project: 'Vaults' });
  assert.deepEqual(folderLabels(['Vaults', 'x'], { Vaults: 'Bea', '*': 'Ana' }), { owner: 'Bea', project: 'Vaults' });
  assert.deepEqual(folderLabels(['Bea-user', 'x'], USERS), { owner: 'Bea', project: '' });
  assert.deepEqual(folderLabels(['Vaults', 'x']), { owner: 'Vaults', project: '' });
});

test('a folder project mapping groups its repos and usage labels', () => {
  const projects = { 'ana-user/ana-code': 'Ana Code' };
  assert.deepEqual(folderLabels(['Ana-user', 'Ana-code', 'web-app', 'atlas'], USERS, projects), { owner: 'Ana', project: 'Ana Code' });
  assert.deepEqual(folderLabels(['Ana-user', 'Ana-code'], USERS, projects), { owner: 'Ana', project: 'Ana Code' });
  // Unmapped siblings keep the folder-derived project.
  assert.deepEqual(folderLabels(['Ana-user', 'Ana-code', 'other', 'atlas'], USERS, { 'ana-user/ana-code/web-app': 'Web' }), { owner: 'Ana', project: 'Other' });
  const identify = makeIdentify(ROWS, ROOT, USERS, { 'bea-user/wiki/notes': 'Docs' });
  assert.deepEqual(identify('Bea-user/wiki/notes/2026'), { user: 'Bea', project: 'Docs', repo: 'Docs' });
});

test('the catalog lists projects once, without reference clones or unassigned items', () => {
  assert.deepEqual(CATALOG, [{ user: 'Ana', project: 'Hub' }, { user: 'Ana', project: 'Web App' }, { user: 'Bea', project: 'Wiki, A/B' }]);
  assert.deepEqual(buildCatalog([UNASSIGNED]), []);
  assert.deepEqual(buildCatalog([{ user: 'Ana', project: '' }]), [], 'a name without project is not offered');
});

test('without a user there are no projects to choose; with one, only theirs', () => {
  assert.deepEqual(filterProjects(CATALOG, noFilter()), []);
  assert.deepEqual(withProject(CATALOG, noFilter(), WEB), noFilter());
  const ana = toggleFilterUser(CATALOG, noFilter(), 'Ana');
  assert.deepEqual(filterProjects(CATALOG, ana).map((e) => e.project), ['Hub', 'Web App']);
  assert.deepEqual(withProject(CATALOG, ana, WIKI), ana);
  assert.equal(withProject(CATALOG, ana, WEB).project, WEB);
});

test('users add up; releasing one drops the project that was theirs', () => {
  const both = toggleFilterUser(CATALOG, toggleFilterUser(CATALOG, noFilter(), 'Bea'), 'Ana');
  assert.deepEqual(both.users, ['Ana', 'Bea']);
  const wiki = withProject(CATALOG, both, WIKI);
  assert.deepEqual(toggleFilterUser(CATALOG, wiki, 'Ana'), { users: ['Bea'], project: WIKI });
  assert.deepEqual(toggleFilterUser(CATALOG, wiki, 'Bea'), { users: ['Ana'], project: '' });
  assert.deepEqual(toggleFilterUser(CATALOG, { users: ['Ana'], project: WEB }, 'Ana'), noFilter());
});

test('items of no user show only when nothing is filtered; clones follow the user', () => {
  const [atlas, , hub] = ROWS.map(repoIdentity);
  const clone = repoIdentity(ROWS.at(-1));
  const show = (state) => [atlas, hub, clone, UNASSIGNED].map((item) => matchesFilter(state, item));
  assert.deepEqual(show(noFilter()), [true, true, true, true]);
  assert.deepEqual(show({ users: ['Ana'], project: '' }), [true, true, true, false]);
  assert.deepEqual(show({ users: ['Ana'], project: WEB }), [true, false, false, false], 'a project never brings the clones along');
  assert.equal(matchesFilter({ users: ['Ana'], project: WEB }, clone, { byUser: true }), true, 'the clones view of Repositories');
  assert.equal(matchesFilter({ users: ['Bea'], project: '' }, clone, { byUser: true }), false);
  assert.deepEqual(show({ users: ['Bea'], project: '' }), [false, false, false, false]);
});

test('the URL keeps the filter, with odd names, and ignores what it does not know', () => {
  for (const state of [noFilter(), { users: ['Bea'], project: WIKI }, { users: ['Ana', 'Bea'], project: '' }, { users: ['Ana', 'Bea'], project: WEB }]) {
    assert.deepEqual(decodeFilter(CATALOG, `#ws-tab-focus&${encodeFilter(state)}&v=dirty`), state);
  }
  for (const none of ['#roadmap', '', null]) assert.equal(decodeFilter(CATALOG, none), null);
  for (const text of ['#f=*', '#f=u:Nobody;p:Nobody/X', '#f=garbage', '#f=u:%E0%A4%A', '#f=p:Ana/Hub', '#f=']) {
    assert.deepEqual(decodeFilter(CATALOG, text), noFilter(), text);
  }
  assert.deepEqual(decodeFilter(CATALOG, '#f=u:Ana;p:Bea/Wiki'), { users: ['Ana'], project: '' });
});
