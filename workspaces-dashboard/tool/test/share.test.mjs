// The usage summary shared through the private notes: totals only, and no invented quota.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { usageSummary, writeUsageSummary } from '../usage/share.mjs';

const now = new Date('2026-11-27T12:00:00Z');
const by = [{ user: 'Ana', project: 'Secret App', week: 100, total: 900 }, { user: 'Ana', project: 'Web App', week: 20, total: 20 }];
const claude = { agent: 'claude', plan: 'pro', period: 'week', by, estimate: null,
  window: { pct: 0.4234, measuredAt: '2026-11-27T11:00:00Z', resetsAt: '2026-11-30T00:00:00Z' } };

test('a measured quota keeps its percentage and its reset', () => {
  assert.deepEqual(usageSummary([claude], now), {
    updated: '2026-11-27T12:00:00.000Z',
    subscriptions: [{ name: 'Claude Pro', window: 'week', percent: 42.3, estimated: false, resetsAt: '2026-11-30T00:00:00Z', tokens7d: 120 }],
  });
});

test('projects and users never leave the machine', () => {
  assert.doesNotMatch(JSON.stringify(usageSummary([claude], now)), /Secret|Web App|Ana/);
});

test('an estimate is marked, and a share of the record is not a quota', () => {
  const [go, record] = usageSummary([
    { agent: 'opencode', plan: 'go', period: 'month', by: [], window: null, estimate: { pct: 0.1, kind: 'go' } },
    { ...claude, window: null, estimate: { pct: 0.9, kind: 'record' } },
  ], now).subscriptions;
  assert.deepEqual([go.name, go.percent, go.estimated, go.resetsAt], ['OpenCode Go', 10, true, null]);
  assert.deepEqual([record.percent, record.estimated], [null, false]);
});

test('a window that already reset gives no percentage', () => {
  const window = { ...claude.window, resetsAt: '2026-11-27T00:00:00Z' };
  assert.equal(usageSummary([{ ...claude, window }], now).subscriptions[0].percent, null);
});

test('it writes next to the notes and never creates their folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-'));
  try {
    const path = writeUsageSummary(usageSummary([claude], now), dir);
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).subscriptions.length, 1);
    assert.throws(() => writeUsageSummary({}, join(dir, 'none')), /private notes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
