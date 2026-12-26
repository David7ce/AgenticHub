// What is shared through the private notes: totals, no invented quota, no client's name.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { keepReadings, listedAccounts, pendingSummary, usageSummary, writeShared } from '../usage/share.mjs';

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

test('a valid reading survives a machine that has none, and an old one does not', () => {
  const reading = (percent, resetsAt, estimated = false) => ({ name: 'Claude', percent, estimated, resetsAt });
  const mine = (percent, estimated = false) => ({ subscriptions: [{ name: 'Claude Pro', percent, estimated, resetsAt: null, tokens7d: 5 }] });
  const merge = (now_, before) => keepReadings(now_, { subscriptions: [before] }, now).subscriptions;
  const later = '2026-11-30T00:00:00Z';
  assert.deepEqual(merge(mine(null), reading(53, later)), [{ name: 'Claude Pro', percent: 53, estimated: false, resetsAt: later, tokens7d: 5 }]);
  assert.equal(merge(mine(20, true), reading(53, later))[0].percent, 53, 'a reading beats a guess');
  assert.equal(merge(mine(60), reading(53, later))[0].percent, 60, 'a new reading wins');
  assert.equal(merge(mine(null), reading(53, '2026-11-27T00:00:00Z'))[0].percent, null, 'it has reset');
  assert.equal(merge({ subscriptions: [] }, reading(53, later)).length, 1);
  assert.deepEqual(keepReadings(mine(1), null, now), mine(1));
});

const NOTES = '# Repositories\n\n## Forks (2)\n\n## Ana (3)\n\n## Ana-Org (1)\n';
const found = { total: 9, pending: [
  { path: 'Ana/web', name: 'web', key: 'ana/web', todo: ['push 1'] },
  { path: 'Works/secret-client', name: 'secret-client', key: 'client/secret-client', todo: ['commit 2'] },
  { path: 'Works/local-only', name: 'local-only', key: undefined, todo: ['sin remoto (solo en este PC)'] },
] };

test('only repositories of the listed accounts are named', () => {
  const summary = pendingSummary(found, listedAccounts(NOTES), { machine: 'Laptop', now });
  assert.deepEqual(summary, { machine: 'Laptop', updated: now.toISOString(), total: 9, pending: [{ name: 'web', todo: ['push 1'] }], unnamed: 2 });
  assert.equal(pendingSummary(found, listedAccounts('')).pending.length, 0, 'without the list, none is named');
});

test('it writes one file per machine and never creates the notes folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-'));
  try {
    writeFileSync(join(dir, 'repos.md'), NOTES);
    const written = writeShared({ usage: [claude], found, dir, machine: 'My PC.local', now });
    assert.deepEqual(written, [join(dir, 'usage.json'), join(dir, 'machines', 'my-pc-local.json')]);
    assert.doesNotMatch(readFileSync(written[1], 'utf8'), /secret|client|Works|local-only/);
    assert.equal(writeShared({ usage: null, found, dir, machine: 'b', now }).length, 1, 'no readings: usage.json is left alone');
    assert.throws(() => writeShared({ usage: null, found, dir: join(dir, 'none') }), /private notes/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
