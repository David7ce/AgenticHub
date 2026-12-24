import test from 'node:test';
import assert from 'node:assert/strict';

import { applyProjects, parseProjects } from '../repos/projects.mjs';
import { fetchRemotes } from '../repos/remotes.mjs';

const row = (full, extra = {}) => ({ owner: 'Me', project: 'Desktop App', name: full?.split('/')[1] ?? 'x', webUrl: full ? `https://github.com/${full}` : null, local: '', stars: null, ...extra });
const run = (rows, mapping = {}, remotes = []) => applyProjects(rows, { accounts: ['Me', 'Second'], mapping, remotes });

test('a repository of a personal account goes under "<account> Code"; organisations and forks keep theirs', () => {
  const rows = run([row('me/app'), row('Second/site'), row('my-org/x', { project: 'My Org' }), row('Me/fork', { project: 'Git Fork' })]);
  assert.deepEqual(rows.map((r) => r.project), ['Me Code', 'Second Code', 'My Org', 'Git Fork']);
});

test('a repository only on disk under a *-code folder goes with its owner\'s code', () => {
  const rows = run([row(null, { local: 'D:\\W\\Me-user\\Me-code\\games\\x', project: 'Games' }), row(null, { local: '/w/Me-user/Other/x', project: 'Other' })]);
  assert.deepEqual(rows.map((r) => r.project), ['Me Code', 'Other']);
});

test('the private mapping wins, makes a fork count as own and names the folder after the repository', () => {
  const mapping = parseProjects('# c\nme/daw => AI Lab\nMe/Notes-private => Hub\n');
  const [daw, notes] = run([row('Me/daw', { fork: true, remoteOnly: true }), row('me/Notes-private', { name: 'working', project: 'Panel' })], mapping);
  assert.deepEqual([daw.project, daw.fork], ['AI Lab', false]);
  assert.deepEqual([notes.project, notes.displayName, notes.name], ['Hub', 'Notes Private', 'working']);
});

test('a clone knows it is a fork, from the GitHub list or its Git-Forks folder', () => {
  const rows = run([row('me/a'), row('them/b', { project: 'Git Fork' }), row('me/c')], {}, [{ owner: 'Me', name: 'a', fork: true }]);
  assert.deepEqual(rows.map((r) => Boolean(r.fork)), [true, true, false]);
});

test('a clone takes its stars from the GitHub list', () => {
  const [r] = run([row('my-org/vault')], {}, [{ owner: 'my-org', name: 'vault', stars: 575 }]);
  assert.equal(r.stars, 575);
});

test('a repository mapped to "-" is left off the panel', () => {
  const [r] = run([row('them/clip', { remoteOnly: true })], { 'them/clip': '-' });
  assert.equal(r.hidden, true);
});

test('repositories shared with the account are listed too', () => {
  const gh = (args) => {
    if (args[1] === 'user') return 'Me\n';
    if (args[1] === 'user/orgs') return '';
    if (args[1] === '--paginate') return JSON.stringify({ owner: 'them', name: 'shared', url: 'u', fork: false, archived: false, pushedAt: 'p', createdAt: 'c', stars: 1 }) + '\n';
    return '[]';
  };
  assert.deepEqual(fetchRemotes({ run: gh }).map((r) => `${r.owner}/${r.name}`), ['them/shared']);
});
