import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { pendingRepos, pendingText } from '../repos/pending.mjs';

const sh = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
const commit = (dir, file) => { writeFileSync(join(dir, file), file); sh(dir, 'add', file); sh(dir, 'commit', '-qm', file); };

function workspace() {
  const base = mkdtempSync(join(tmpdir(), 'pending-'));
  const origin = join(base, 'origin');
  const root = join(base, 'root');
  execFileSync('git', ['init', '-q', '-b', 'main', origin]);
  commit(origin, 'a');
  for (const name of ['clean', 'busy']) execFileSync('git', ['clone', '-q', origin, join(root, name)], { stdio: 'pipe' });
  execFileSync('git', ['init', '-q', '-b', 'main', join(root, 'only-here')]);
  commit(join(root, 'only-here'), 'b');
  commit(join(root, 'busy'), 'c');
  writeFileSync(join(root, 'busy', 'a'), 'edited');
  writeFileSync(join(root, 'busy', 'new'), 'new');
  return { origin, root };
}

test('each repository says what it needs; one with nothing to do is only counted', async () => {
  const { root } = workspace();
  const { pending, total } = await pendingRepos({ root });
  assert.equal(total, 3);
  assert.deepEqual(pending.map((r) => [r.path, r.todo]), [
    ['busy', ['commit 1', 'sin seguimiento 1', 'push 1']],
    ['only-here', ['sin remoto (solo en este PC)']],
  ]);
});

test('only a repository pushed since its last fetch is fetched', async () => {
  const { origin, root } = workspace();
  commit(origin, 'd');
  const fetched = [];
  const seen = await pendingRepos({
    root,
    pushedSince: ({ path }) => path === 'clean',
    onFetch: (path) => fetched.push(path),
  });
  assert.deepEqual(fetched, ['clean']);
  assert.deepEqual(seen.pending.find((r) => r.path === 'clean').todo, ['pull 1']);
});

test('the report names the age of the GitHub list and the command for what is behind', () => {
  const text = pendingText({ total: 3, pending: [{ path: 'x/clean', name: 'clean', todo: ['pull 1'] }] }, '2026-12-24T00:00:00Z', new Date('2026-12-24T02:30:00Z'));
  assert.match(text, /hace 2 h/);
  assert.match(text, /x\/clean +pull 1/);
  assert.match(text, /2 repos sin nada pendiente/);
  assert.match(text, /cli\.mjs sync clean$/);
});
