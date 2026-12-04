// Unit tests for the agent desk: counters, panel and board frames, the Herdr
// grid plan and slot assignment.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignSlots, boardRows, counters, createStats, fit, gridPlan, renderBoard, renderPanel, stateOf, tally, visible,
} from '../desk.mjs';
import { shortPath } from '../tail.mjs';

const at = (s) => `2026-12-04T05:00:${String(s).padStart(2, '0')}Z`;
const NOW = Date.parse('2026-12-04T05:01:00Z');

test('fit pads or cuts by visible width, ignoring colour escapes', () => {
  assert.equal(fit('ab', 4), 'ab  ');
  const cut = fit('\x1b[1mabcdef\x1b[0m', 4);
  assert.equal(visible(cut), 4);
  assert.match(cut, /…/);
});

test('tally counts tools by kind, failures, and the stop decides done or failed', () => {
  const s = createStats();
  for (const line of [
    { t: at(1), type: 'tool', kind: 'read' }, { t: at(2), type: 'tool', kind: 'edit' },
    { t: at(3), type: 'tool', kind: 'execute' }, { t: at(4), type: 'tool', kind: 'search' },
    { t: at(5), type: 'failed' },
  ]) tally(s, line);
  assert.deepEqual([s.tools, s.read, s.edit, s.exec, s.search, s.failed], [4, 1, 1, 1, 1, 1]);
  assert.equal(counters(s), '·1 ✎1 $1 ?1 ✗1');
  assert.equal(stateOf(s, Date.parse(at(10))), 'working');
  assert.equal(stateOf(s, Date.parse(at(5)) + 3 * 60_000), 'quiet');
  tally(s, { t: at(9), type: 'stop', text: 'end_turn' });
  assert.equal(s.state, 'done');
  assert.equal(tally(createStats(), { t: at(9), type: 'stop', text: 'cancelled' }).state, 'failed');
});

test('a panel is exactly rows tall, keeps its header, and shows the newest lines', () => {
  const s = createStats();
  tally(s, { t: at(0), type: 'tool', kind: 'read' });
  const lines = Array.from({ length: 50 }, (_, i) => `line ${i}`);
  const frame = renderPanel({ label: 'opencode:repo', title: 'Tarea', stats: s, lines, rows: 10, cols: 40, now: NOW, color: false });
  assert.equal(frame.length, 10);
  assert.match(frame[0], /^● opencode:repo · Tarea/);
  assert.match(frame[1], /1 tools/);
  assert.equal(frame.at(-1).trim(), 'line 49');
  // One column of margin so a full line never wraps.
  assert.ok(frame.every((l) => visible(l) <= 39));
});

test('board rows flag waiting, stalled and quiet runs and carry the task title', () => {
  const inflight = [
    { agent: 'opencode', cwd: 'D:\\A', started: '2026-12-04T04:50:00Z', updated: '2026-12-04T05:00:59Z', toolCount: 3, lastTool: 'read', sessionId: 'a' },
    { agent: 'codex', cwd: 'D:\\B', started: '2026-12-04T04:40:00Z', updated: '2026-12-04T04:50:00Z', sessionId: 'b' },
    { agent: 'claude', cwd: 'D:\\C', started: '2026-12-04T04:30:00Z', updated: '2026-12-04T05:00:00Z', pendingPermission: { title: 'edit x' }, sessionId: 'c' },
    { agent: 'opencode', cwd: 'D:\\D', started: '2026-12-04T04:00:00Z', alive: false, sessionId: 'd' },
  ];
  const rows = boardRows({ inflight, tasksByTree: new Map([['d:/a', 'Mi tarea']]), now: NOW });
  assert.deepEqual(rows.map((r) => r.state), ['waiting', 'quiet', 'working']);
  assert.equal(rows[2].title, 'Mi tarea');
  assert.match(rows[0].lastTool, /espera permiso: edit x/);
  const board = renderBoard({ rows, finished: [{ label: 'x', ok: true, durationMs: 60_000 }], events: ['e1'], width: 100, height: 12, now: NOW, color: false });
  assert.equal(board.length, 12);
  assert.match(board[0], /MESA DE AGENTES/);
  assert.ok(board.some((l) => l.includes('terminadas: ✓ x 1m')));
  assert.ok(board.some((l) => l.includes('e1')));
});

test('gridPlan splits the board pane into 2x2 or 3x2 with equal shares', () => {
  const four = gridPlan(4);
  assert.deepEqual(four.map((s) => [s.id, s.from, s.direction, s.ratio]), [
    ['s0', 'board', 'down', 0.24], ['s1', 's0', 'right', 0.5], ['s2', 's0', 'down', 0.5], ['s3', 's1', 'down', 0.5],
  ]);
  const six = gridPlan(6);
  assert.equal(six.length, 6);
  assert.deepEqual(six.slice(1, 3).map((s) => +s.ratio.toFixed(3)), [0.333, 0.5]);
});

test('assignSlots fills free slots, then reuses the oldest finished, then overflows', () => {
  const slots = [
    { id: 's0', sessionId: 'old', done: true, doneAt: 1 },
    { id: 's1', sessionId: null },
    { id: 's2', sessionId: 'live', done: false },
    { id: 's3', sessionId: 'older', done: true, doneAt: 0 },
  ];
  const runs = ['live', 'n1', 'n2', 'n3', 'n4'].map((sessionId) => ({ sessionId }));
  const { assign, overflow } = assignSlots(slots, runs);
  assert.deepEqual(assign.map((a) => [a.slot, a.run.sessionId]), [['s1', 'n1'], ['s3', 'n2'], ['s0', 'n3']]);
  assert.deepEqual(overflow.map((r) => r.sessionId), ['n4']);
});

test('paths show relative to the run, and a write to the main checkout is flagged', () => {
  const base = 'D:\\W\\Repo\\.git\\agent-worktrees\\w1';
  assert.equal(shortPath('D:\\W\\Repo\\.git\\agent-worktrees\\w1\\src\\a.kt', base), 'src/a.kt');
  assert.equal(shortPath('D:\\W\\Repo\\app\\b.kt', base), '[main] app/b.kt');
  assert.equal(shortPath(base, base), '.');
  assert.equal(shortPath('C:\\other\\c.txt', base), 'C:\\other\\c.txt');
});
