// task-escalation.test.mjs -- two tries per rung, then up the ladder, then
// the owner; a consent denial is never retried.
import assert from 'node:assert/strict';
import test from 'node:test';

import { addTask, claimNext, finishTask, getTask, openTaskDb } from '../tasks.mjs';
import { afterFailure, escalationOnReject, nextRung, TOP } from '../task-escalation.mjs';
import { rejectTask } from '../task-review.mjs';

function queue(agent = 'opencode', model = null) {
  const db = openTaskDb(':memory:');
  const task = addTask(db, { repo: 'D:/r', agent, model, prompt: 'do the thing' });
  return { db, id: task.id };
}

function failOnce(db, id, status = 'failed') {
  claimNext(db);
  finishTask(db, id, { state: 'blocked', error: 'tests failed' });
  return afterFailure(db, id, status);
}

test('the ladder: opencode and claude haiku go to claude sonnet; sonnet is the top', () => {
  assert.deepEqual(nextRung({ agent: 'opencode', model: 'opencode-go/x' }), TOP);
  assert.deepEqual(nextRung({ agent: 'claude', model: 'haiku' }), TOP);
  assert.equal(nextRung({ agent: 'claude', model: 'sonnet' }), null);
  assert.equal(nextRung({ agent: 'claude', model: null }), null);
});

test('a failure is retried once on the same rung, then escalated with a note', () => {
  const { db, id } = queue();
  assert.equal(failOnce(db, id).action, 'retry');
  assert.equal(getTask(db, id).state, 'queued');
  const second = failOnce(db, id);
  assert.equal(second.action, 'escalate');
  const task = getTask(db, id);
  assert.equal(task.agent, 'claude');
  assert.equal(task.model, 'sonnet');
  assert.equal(task.attempts, 0);
  assert.equal(task.state, 'queued');
  assert.match(task.prompt, /Escalation .*opencode -> claude \(sonnet\)/);
});

test('two failures on the top rung leave the task for the owner', () => {
  const { db, id } = queue('claude', 'sonnet');
  failOnce(db, id, 'timeout');
  const last = failOnce(db, id, 'timeout');
  assert.equal(last.action, 'owner');
  assert.equal(getTask(db, id).state, 'blocked');
  assert.match(getTask(db, id).error, /^needs owner: failed 2 times on claude \(sonnet\)/);
});

test('a consent denial or a rejected launch is never retried', () => {
  for (const status of ['denied', 'rejected']) {
    const { db, id } = queue();
    claimNext(db);
    finishTask(db, id, { state: 'blocked', error: 'consent: not granted' });
    assert.equal(afterFailure(db, id, status).action, 'none');
    assert.equal(getTask(db, id).state, 'blocked');
  }
});

test('reject: plain requeue for the first tries, escalation on the third', () => {
  const { db, id } = queue();
  for (let round = 1; round <= 2; round += 1) {
    claimNext(db);
    finishTask(db, id, { state: 'review' });
    const back = rejectTask(db, id, `round ${round}`, { escalate: true });
    assert.equal(back.state, 'queued');
    assert.equal(back.agent, round < 2 ? 'opencode' : 'claude');
  }
  assert.equal(getTask(db, id).model, 'sonnet');
});

test('reject without escalate keeps the old behaviour', () => {
  const { db, id } = queue();
  for (let round = 1; round <= 3; round += 1) {
    claimNext(db);
    finishTask(db, id, { state: 'review' });
    rejectTask(db, id, 'again');
  }
  assert.equal(getTask(db, id).agent, 'opencode');
});

test('a rejection on the top rung after two tries goes to the owner', () => {
  const { db, id } = queue('claude', 'sonnet');
  for (let round = 1; round <= 2; round += 1) {
    db.prepare("UPDATE tasks SET state = 'queued' WHERE id = ?").run(id);
    claimNext(db);
    finishTask(db, id, { state: 'review' });
  }
  const task = getTask(db, id);
  assert.equal(task.attempts, 2);
  const moved = escalationOnReject(db, task, 'still wrong');
  assert.equal(moved.state, 'blocked');
  assert.match(moved.error, /needs owner: rejected 2 times/);
});
