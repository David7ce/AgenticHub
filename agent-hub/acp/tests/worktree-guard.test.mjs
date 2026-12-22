// The worktree guard: rewriting the repo path in a prompt to the run's
// worktree, and naming a mutating tool call that writes outside it.

import assert from 'node:assert/strict';
import test from 'node:test';

import { escapingPath, localizePrompt, toolPaths, worktreeRepo } from '../worktree-guard.mjs';

const WT = 'D:\\R\\repo\\.git\\agent-worktrees\\20261204-x';

test('worktreeRepo finds the repo of a hub worktree, and nothing for other folders', () => {
  assert.equal(worktreeRepo(WT), 'D:\\R\\repo');
  assert.equal(worktreeRepo(`${WT}\\`), 'D:\\R\\repo');
  assert.equal(worktreeRepo('/home/d7/repo/.git/agent-worktrees/abc'), '/home/d7/repo');
  assert.equal(worktreeRepo('D:\\R\\repo'), null);
});

test('localizePrompt rewrites every spelling of the repo path and says where to work', () => {
  const out = localizePrompt('Repo: D:\\R\\repo (lee D:/R/repo/AGENTS.md y d:\\r\\REPO\\README). Otro: D:\\R\\repo-other', WT);
  const [body, , note] = out.split('\n');
  assert.match(note, /Tu copia de trabajo es D:\\R\\repo\\\.git\\agent-worktrees\\20261204-x/);
  assert.ok(body.includes(`Repo: ${WT} (lee ${WT}/AGENTS.md y ${WT}\\README)`));
  // A sibling whose name starts the same is left alone.
  assert.ok(body.endsWith('Otro: D:\\R\\repo-other'));
  assert.equal(localizePrompt('hola D:\\R\\repo', 'D:\\R\\repo'), 'hola D:\\R\\repo');
});

test('toolPaths reads locations and file inputs, never a shell working directory', () => {
  assert.deepEqual(toolPaths({ locations: [{ path: 'a' }, { line: 1 }], rawInput: { filePath: 'b' } }), ['a', 'b']);
  assert.deepEqual(toolPaths({ rawInput: { command: 'npm test', path: 'D:\\R' } }), []);
});

test('escapingPath flags a write to the main checkout or elsewhere, not inside the worktree or temp', () => {
  const edit = (path) => ({ kind: 'edit', locations: [{ path }] });
  assert.equal(escapingPath(edit('D:\\R\\repo\\app\\a.kt'), WT, { allowed: [], platform: 'win32' }), 'D:\\R\\repo\\app\\a.kt');
  assert.equal(escapingPath(edit(`${WT}\\app\\a.kt`), WT, { allowed: [], platform: 'win32' }), null);
  assert.equal(escapingPath(edit('C:\\Temp\\x.txt'), WT, { allowed: ['C:\\Temp'], platform: 'win32' }), null);
  assert.equal(escapingPath({ kind: 'move', rawInput: { destination: 'E:\\x' } }, WT, { allowed: [], platform: 'win32' }), 'E:\\x');
  // The main checkout stays forbidden even when it sits under an allowed dir.
  assert.equal(escapingPath(edit('D:\\R\\repo\\a.kt'), WT, { allowed: ['D:\\R'], platform: 'win32' }), 'D:\\R\\repo\\a.kt');
  // Relative paths count from the worktree, and `..` can still climb out of it.
  assert.equal(escapingPath(edit('src/seed/seed.hpp'), WT, { allowed: [], platform: 'win32' }), null);
  assert.equal(escapingPath(edit('..\\..\\..\\app\\a.kt'), WT, { allowed: [], platform: 'win32' }), '..\\..\\..\\app\\a.kt');
  // Reads, searches and commands are not judged here.
  assert.equal(escapingPath({ kind: 'read', locations: [{ path: 'D:\\elsewhere' }] }, WT, { allowed: [], platform: 'win32' }), null);
  assert.equal(escapingPath(edit('D:\\x'), null), null);
});
