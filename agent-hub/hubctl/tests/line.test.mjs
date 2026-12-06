// line.test.mjs -- the header line: the lead's state from Herdr, the queue counts.
import assert from 'node:assert/strict';
import test from 'node:test';

import { isActive, leadState, renderLine, summarizeQueue, tabTitle } from '../commands/line.mjs';

test('the queue counts work in flight and work waiting for the owner', () => {
  const q = summarizeQueue([
    { state: 'running' }, { state: 'queued' }, { state: 'queued' }, { state: 'review' },
    { state: 'blocked', error: 'needs owner: failed 2 times' }, { state: 'blocked', error: 'consent: denied' },
    { state: 'done' }, { state: 'cancelled' },
  ]);
  assert.deepEqual(q, { running: 1, queued: 2, review: 1, owner: 1 });
});

test('the lead is the claude pane in roles/lead; a blocked one wins, none is off', () => {
  const pane = (cwd, agent_status, agent = 'claude') => ({ cwd, agent, agent_status });
  assert.equal(leadState([pane('D:\\x\\agent-hub\\roles\\lead', 'working')]), 'working');
  assert.equal(leadState([pane('D:/x/roles/lead', 'done'), pane('D:/x/roles/lead', 'blocked')]), 'blocked');
  assert.equal(leadState([pane('D:/x/roles/lead', 'unknown')]), 'idle');
  assert.equal(leadState([pane('D:/x/roles/lead', 'working', null)]), 'off', 'a plain shell there is not the lead');
  assert.equal(leadState([pane('D:/x/agent-hub', 'working')]), 'off');
  assert.equal(leadState([]), 'off');
});

test('the line and the tab title say the same, the title only what is not zero', () => {
  const state = { lead: 'working', queue: { running: 1, queued: 0, review: 2, owner: 0 } };
  assert.equal(renderLine(state), 'lead ● working · 1 running · 0 queued · 2 review · 0 owner');
  assert.match(renderLine(state, { color: true }), /\x1b\[32m● working\x1b\[0m/);
  assert.equal(tabTitle(state), 'lead ● 1 run 2 rev');
  assert.equal(tabTitle({ lead: 'done', queue: { running: 0, queued: 0, review: 0, owner: 0 } }), 'lead ○');
});

test('a status bar shows the team only while something is going on', () => {
  const none = { running: 0, queued: 0, review: 0, owner: 0 };
  assert.equal(isActive({ lead: 'off', queue: none }), false);
  assert.equal(isActive({ lead: 'done', queue: none }), true);
  assert.equal(isActive({ lead: 'off', queue: { ...none, review: 1 } }), true);
});
