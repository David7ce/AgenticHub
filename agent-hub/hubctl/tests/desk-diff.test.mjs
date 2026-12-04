// desk-diff.test.mjs -- the board's change column and panel numbers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { boardRows, diffLabel, parseShortstat, renderBoard } from '../desk.mjs';
import { worktreeDiff } from '../commands/desk.mjs';

test('parseShortstat and diffLabel', () => {
  assert.deepEqual(parseShortstat(' 3 files changed, 12 insertions(+), 3 deletions(-)'), { files: 3, insertions: 12, deletions: 3 });
  assert.deepEqual(parseShortstat(' 1 file changed, 1 deletion(-)'), { files: 1, insertions: 0, deletions: 1 });
  assert.deepEqual(parseShortstat(null), { files: 0, insertions: 0, deletions: 0 });
  assert.equal(diffLabel({ insertions: 12, deletions: 3, commits: 2, untracked: 1 }), '+12 −3 · 2c · ?1');
  assert.equal(diffLabel({ insertions: 0, deletions: 0, commits: 0, untracked: 0 }), 'sin cambios');
  assert.equal(diffLabel(null), null);
});

test('the board shows the panel number, the change column and the key hints', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');
  const inflight = [{ agent: 'opencode', cwd: 'D:/R/wt', sessionId: 's1', started: '2026-12-04T09:58:00Z', updated: '2026-12-04T09:59:50Z', toolCount: 4, lastTool: 'edit a.kt' }];
  const rows = boardRows({ inflight, now, diffs: new Map([['d:/r/wt', { insertions: 5, deletions: 1, commits: 1, untracked: 0 }]]), panels: new Map([['s1', 2]]) });
  assert.equal(rows[0].panel, 2);
  const text = renderBoard({ rows, width: 160, height: 8, now, color: false, showDiff: true, keys: 'teclas: q salir' }).join('\n');
  assert.match(text, /\[2\] opencode/);
  assert.match(text, /cambios/);
  assert.match(text, /\+5 −1 · 1c/);
  assert.match(text, /teclas: q salir/);
  assert.doesNotMatch(renderBoard({ rows, width: 160, height: 8, now, color: false }).join('\n'), /\+5 −1/);
});

test('worktreeDiff counts the detached commits, the diff from before them and untracked files', () => {
  const repo = join(mkdtempSync(join(tmpdir(), 'hub-desk-diff-')), 'r');
  mkdirSync(repo);
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  assert.deepEqual(worktreeDiff(repo), { files: 0, insertions: 0, deletions: 0, commits: 0, untracked: 0 });
  git('checkout', '-q', '--detach');
  writeFileSync(join(repo, 'b.txt'), 'b1\nb2\n');
  git('add', 'b.txt');
  git('commit', '-q', '-m', 'add b');
  writeFileSync(join(repo, 'a.txt'), 'A\n');
  writeFileSync(join(repo, 'new.txt'), 'n\n');
  assert.deepEqual(worktreeDiff(repo), { files: 2, insertions: 3, deletions: 1, commits: 1, untracked: 1 });
  assert.equal(worktreeDiff(join(repo, 'missing')), null);
});

test('quotaNote reads the cached Codex windows, drops reset ones and flags 80 %', async () => {
  const { quotaNote } = await import('../desk.mjs');
  const now = Date.parse('2026-12-04T10:00:00Z');
  const cache = { measuredAt: '2026-12-04T09:48:00Z', plan: 'plus', windows: [
    { label: 'weekly', usedPercent: 82, resetsAt: '2026-12-11T00:00:00Z' },
    { label: '5h', usedPercent: 99, resetsAt: '2026-12-04T09:00:00Z' },
  ] };
  assert.deepEqual(quotaNote(cache, { now }), { text: 'codex plus · semanal 82% · hace 12m', high: true });
  assert.equal(quotaNote({ ...cache, windows: [cache.windows[1]] }, { now }), null);
  assert.equal(quotaNote(null), null);
  const board = renderBoard({ rows: [], width: 120, height: 4, now, color: false, quota: quotaNote(cache, { now }) });
  assert.match(board[0], /MESA DE AGENTES.*codex plus · semanal 82%/);
});
