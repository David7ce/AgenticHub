import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

import { parsePinList } from '../repos/projects.mjs';

import { fetchRemotes, parseOwners, readRemotes, remoteOnlyRows, updateRemotes } from '../repos/remotes.mjs';

const repo = (owner, name, extra = {}) => ({ owner, name, url: `https://github.com/${owner}/${name}`, fork: false, archived: false, pushedAt: '2026-12-01T10:00:00Z', createdAt: '2026-01-01T10:00:00Z', stars: 0, ...extra });
const gh = (args) => {
  if (args[1] === 'user') return 'Me\n';
  if (args[1] === 'user/orgs') return 'my-org\n';
  if (args[1] === '--paginate') return '';
  return JSON.stringify([{ name: `${args[2]}-repo`, url: `https://github.com/${args[2]}/r`, isFork: true, isArchived: false, pushedAt: 'x', createdAt: 'y', stargazerCount: 2 }]);
};

test('owners file: an account, and optionally the user it belongs to', () => {
  assert.deepEqual(parseOwners('# c\n\nOther\nOtherOrg => Other\n'), { Other: null, OtherOrg: 'Other' });
});

test('the account, its organisations and the extra ones are listed once each', () => {
  const rows = fetchRemotes({ extra: ['Other', 'my-org'], run: gh });
  assert.deepEqual(rows.map((r) => r.owner), ['Me', 'my-org', 'Other']);
  assert.equal(rows[0].fork, true);
  assert.equal(rows[0].stars, 2);
});

test('a repository cloned here is not listed again, whatever its folder or letter case', () => {
  const local = [{ webUrl: 'https://github.com/me/Here', owner: 'Me' }];
  const rows = remoteOnlyRows(local, [repo('Me', 'here'), repo('Me', 'away'), repo('my-org', 'x'), repo('OtherOrg', 'y')],
    { defaultUser: 'Me', owners: { OtherOrg: 'Other' } });
  assert.deepEqual(rows.map((r) => [r.owner, r.project, r.name]),
    [['Me', 'Me', 'away'], ['Me', 'My Org', 'x'], ['Other', 'OtherOrg', 'y']]);
  assert.ok(rows.every((r) => r.remoteOnly && r.local === '' && r.commits === null && !r.working));
});

test('the cache is renewed only when old, and survives a failed listing', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'remotes-')), 'remotes.json');
  const now = new Date('2026-12-24T00:00:00Z');
  assert.equal(updateRemotes({ path, now, run: gh, extra: [], log: () => {} }), true);
  const first = readFileSync(path, 'utf8');
  const fail = () => { throw new Error('offline'); };
  assert.equal(updateRemotes({ path, now, run: fail, extra: [], log: () => {} }), false, 'still fresh: not asked');
  const later = new Date('2026-12-26T00:00:00Z');
  assert.equal(updateRemotes({ path, now: later, run: fail, extra: [], log: () => {} }), false);
  assert.equal(readFileSync(path, 'utf8'), first);
  assert.equal(readRemotes(path).length, 2);
});

test('an archived repository that is only on GitHub is marked as never listed', () => {
  const rows = remoteOnlyRows([], [repo('Me', 'live'), repo('Me', 'old', { archived: true })], { defaultUser: 'Me' });
  assert.deepEqual(rows.map((r) => [r.name, r.hidden]), [['live', false], ['old', true]]);
});

test('pills: on this PC hides remote-only rows; forks not cloned are hidden, and Forks lists only forks', () => {
  const c = { shellLang: () => 'es' };
  vm.runInNewContext(readFileSync(new URL('../pages/repos/common.js', import.meta.url), 'utf8'), c);
  const here = { fork: true };
  const away = { remoteOnly: true };
  const fork = { remoteOnly: true, fork: true };
  const old = { remoteOnly: true, hidden: true };
  const shown = (options) => [here, away, fork, old].filter((r) => c.showsRepo(r, options));
  assert.deepEqual(shown({ localOnly: false, showForks: false }), [here, away]);
  assert.deepEqual(shown({ localOnly: true, showForks: false }), [here]);
  assert.deepEqual(shown({ localOnly: false, showForks: true }), [here, fork]);
  assert.deepEqual(shown({ localOnly: true, showForks: true }), [here]);
});

/** The page's common script, run outside the browser. */
function pageHelpers() {
  const c = { shellLang: () => 'es' };
  vm.runInNewContext(readFileSync(new URL('../pages/repos/common.js', import.meta.url), 'utf8'), c);
  return c;
}

test('pins: capped at fifteen, kept on top in the order they came, broken storage means none', () => {
  const c = pageHelpers();
  const full = Array.from({ length: 15 }, (_, i) => `me/r${i}`);
  assert.equal(c.togglePin(full, 'me/extra').length, 15);
  assert.equal(c.togglePin(full, 'me/r0').includes('me/r0'), false);
  const rows = ['a', 'b', 'c', 'd'].map((name) => ({ owner: 'me', name }));
  assert.deepEqual([...c.pinnedFirst(rows, ['me/d', 'me/b'])].map((r) => r.name), ['b', 'd', 'a', 'c']);
  assert.equal(c.parsePins('not json').length, 0);
  assert.equal(c.parsePins(null).length, 0);
  assert.equal(c.pinId({ owner: 'me', name: 'x', webUrl: 'https://github.com/Org/Repo' }), 'org/repo');
  assert.deepEqual(parsePinList('# note\nOrg/Repo\n\n  me/x  \n'), ['org/repo', 'me/x']);
});

test('pins: clicks override the list file until the file changes', () => {
  const c = pageHelpers();
  const file = ['me/a', 'me/b'];
  assert.deepEqual([...c.loadPins(file, null)], file);
  const saved = c.savePins(file, ['me/b', 'me/c']);
  assert.deepEqual([...c.loadPins(file, saved)], ['me/b', 'me/c']);
  assert.deepEqual([...c.loadPins(['me/a'], saved)], ['me/a']);
  assert.deepEqual([...c.loadPins(file, 'not json')], file);
  // Without a file the browser list is all there is.
  assert.deepEqual([...c.loadPins([], c.savePins([], ['me/c']))], ['me/c']);
});
