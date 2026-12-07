import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  addTask,
  claimNext,
  costAmount,
  finishTask,
  getTask,
  listTasks,
  newTaskId,
  openTaskDb,
  readTaskCounts,
  renderQueueLine,
  renderTasks,
  retryTask,
  setTaskWorktree,
} from '../tasks.mjs';

function fresh() {
  return openTaskDb(':memory:');
}

test('addTask stores a queued task with a generated id', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/repo', agent: 'opencode', prompt: 'do the thing' });
  assert.match(task.id, /^t-\d{8}-\d{6}-[0-9a-f]{8}$/);
  assert.equal(task.state, 'queued');
  assert.equal(task.title, 'do the thing');
  assert.equal(task.attempts, 0);
  assert.equal(getTask(db, task.id).agent, 'opencode');
});

test('addTask rejects an empty prompt, repo or agent', () => {
  const db = fresh();
  assert.throws(() => addTask(db, { repo: 'D:/r', agent: 'a', prompt: '  ' }), /needs a prompt/);
  assert.throws(() => addTask(db, { repo: '', agent: 'a', prompt: 'x' }), /needs a repo/);
  assert.throws(() => addTask(db, { repo: 'D:/r', agent: '', prompt: 'x' }), /needs an agent/);
});

test('claimNext takes the oldest task once and marks it running', () => {
  const db = fresh();
  const first = addTask(db, { repo: 'D:/r', agent: 'opencode', prompt: 'one' });
  addTask(db, { repo: 'D:/r', agent: 'opencode', prompt: 'two' });

  const claimed = claimNext(db, '2026-11-09T00:00:00Z');
  assert.equal(claimed.id, first.id);
  assert.equal(claimed.state, 'running');
  assert.equal(claimed.attempts, 1);
  assert.equal(claimed.started_at, '2026-11-09T00:00:00Z');

  const second = claimNext(db, '2026-11-09T00:01:00Z');
  assert.notEqual(second.id, first.id);
  assert.equal(claimNext(db, '2026-11-09T00:02:00Z'), null);
});

test('claimNext refuses a task another worker already took', () => {
  const db = fresh();
  addTask(db, { repo: 'D:/r', agent: 'opencode', prompt: 'only' });
  const first = claimNext(db);
  assert.ok(first);
  assert.equal(claimNext(db), null);
  assert.equal(getTask(db, first.id).state, 'running');
});

test('finishTask moves to review without evidence but done requires it', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'opencode', prompt: 'x' });
  claimNext(db);

  const review = finishTask(db, task.id, { state: 'review', result: 'ok', cost: 0.01 });
  assert.equal(review.state, 'review');
  assert.equal(review.cost, 0.01);
  assert.ok(review.finished_at);

  assert.throws(() => finishTask(db, task.id, { state: 'done' }), /needs --evidence/);
  const done = finishTask(db, task.id, { state: 'done', evidence: 'D:/diff.patch' });
  assert.equal(done.state, 'done');
  assert.equal(done.evidence, 'D:/diff.patch');
});

test('finishTask rejects an unknown state', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
  assert.throws(() => finishTask(db, task.id, { state: 'exploded' }), /unknown task state/);
});

test('retryTask returns a blocked task to the queue and clears the error', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
  claimNext(db);
  finishTask(db, task.id, { state: 'blocked', error: 'boom' });

  const retried = retryTask(db, task.id);
  assert.equal(retried.state, 'queued');
  assert.equal(retried.error, null);
  assert.equal(retried.started_at, null);
  assert.throws(() => retryTask(db, 'missing'), /no such task/);
});

test('setTaskWorktree records where the run happened', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
  setTaskWorktree(db, task.id, 'D:/r/.git/agent-worktrees/run');
  assert.equal(getTask(db, task.id).worktree, 'D:/r/.git/agent-worktrees/run');
});

test('listTasks filters by state and renderTasks prints a table', () => {
  const db = fresh();
  addTask(db, { repo: 'D:/r', agent: 'opencode', prompt: 'one' });
  const two = addTask(db, { repo: 'D:/r', agent: 'codex', prompt: 'two' });
  claimNext(db);
  finishTask(db, two.id, { state: 'blocked', error: 'no' });

  assert.equal(listTasks(db).length, 2);
  assert.equal(listTasks(db, { state: 'blocked' }).length, 1);
  const text = renderTasks(listTasks(db));
  assert.match(text, /ID\s+STATE/);
  assert.match(text, new RegExp(two.id));
  assert.equal(renderTasks([]), 'no tasks\n');
});

test('costAmount accepts a number and the ACP { amount } shape', () => {
  assert.equal(costAmount(0.01), 0.01);
  assert.equal(costAmount({ amount: 0, currency: 'USD' }), 0);
  assert.equal(costAmount(undefined), null);
  assert.equal(costAmount('nope'), null);
});

test('finishTask stores an object cost as a number', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
  claimNext(db);
  const closed = finishTask(db, task.id, {
    state: 'review',
    cost: { amount: 0.02, currency: 'USD' },
  });
  assert.equal(closed.cost, 0.02);
});

test('finishTask clears the worktree only when the key is present', () => {
  const db = fresh();
  const task = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
  claimNext(db);
  setTaskWorktree(db, task.id, 'D:/r/.git/agent-worktrees/run');

  const kept = finishTask(db, task.id, { state: 'review', result: 'ok' });
  assert.equal(kept.worktree, 'D:/r/.git/agent-worktrees/run');

  const cleared = finishTask(db, task.id, { state: 'done', evidence: 'diff', worktree: null });
  assert.equal(cleared.worktree, null);
});

test('readTaskCounts returns null for a missing file and counts for a real one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-'));
  const path = join(dir, 'hub.db');
  try {
    assert.equal(readTaskCounts(path), null);
    const db = openTaskDb(path);
    addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'x' });
    db.close();
    assert.equal(readTaskCounts(path).queued, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('renderQueueLine shows only the open states', () => {
  assert.equal(renderQueueLine(null), null);
  assert.equal(renderQueueLine({ done: 2 }), null);
  assert.equal(renderQueueLine({ queued: 2, running: 1, done: 5 }), '2 queued · 1 running');
  assert.equal(renderQueueLine({ review: 1, blocked: 1 }), '1 review · 1 blocked');
});

test('newTaskId is stable in shape and unique', () => {
  // Same second on purpose: this is the case that used to collide at ~1.6 %.
  const fixed = new Date('2026-11-10T12:00:00');
  const ids = new Set(Array.from({ length: 500 }, () => newTaskId(fixed)));
  assert.equal(ids.size, 500);
});

test('parseAge reads days, hours and minutes', async () => {
  const { parseAge } = await import('../tasks.mjs');
  assert.equal(parseAge('7d'), 7 * 86_400_000);
  assert.equal(parseAge('12h'), 12 * 3_600_000);
  assert.equal(parseAge('30m'), 30 * 60_000);
  assert.throws(() => parseAge('7'), /bad age/);
});

test('pruneTasks removes old closed tasks of one state and keeps the rest', async () => {
  const { pruneTasks } = await import('../tasks.mjs');
  const db = fresh();
  const old = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'old' });
  const recent = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'recent' });
  const withTree = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'tree' });
  const parent = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'parent' });
  addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'child', parent: parent.id });
  const done = addTask(db, { repo: 'D:/r', agent: 'a', prompt: 'done' });
  for (const t of [old, recent, withTree, parent]) finishTask(db, t.id, { state: 'cancelled' });
  finishTask(db, withTree.id, { state: 'cancelled', worktree: 'W' });
  finishTask(db, done.id, { state: 'done', evidence: 'e' });
  const set = db.prepare('UPDATE tasks SET finished_at = ? WHERE id = ?');
  const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
  for (const t of [old, withTree, parent, done]) set.run(tenDaysAgo, t.id);

  const opts = { state: 'cancelled', olderMs: 7 * 86_400_000, worktreeExists: (p) => p === 'W' };
  const dry = pruneTasks(db, { ...opts, dryRun: true });
  assert.deepEqual(dry.removed.map((t) => t.id), [old.id]);
  assert.deepEqual(dry.kept.map((k) => k.task.id).sort(), [withTree.id, parent.id].sort());
  assert.ok(getTask(db, old.id), 'dry run deletes nothing');

  pruneTasks(db, opts);
  assert.equal(getTask(db, old.id), null);
  for (const t of [recent, withTree, parent, done]) assert.ok(getTask(db, t.id));
  assert.throws(() => pruneTasks(db, { ...opts, state: 'review' }), /cancelled, done or blocked/);
});
