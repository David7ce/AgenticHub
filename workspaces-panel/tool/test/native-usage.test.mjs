import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { nativeSnapshots, normalizeCodexActivity, normalizeOpenCodeStats, queryCodexActivity, readOpenCodeStats } from '../usage/native.mjs';
import { buildCostsView } from '../usage/view.mjs';
import { renderCostsPage } from '../pages/build.mjs';

const NOW = new Date('2026-11-30T12:00:00Z');

test('Codex account activity keeps only valid aggregate data, not thread or account details', () => {
  const reading = normalizeCodexActivity({
    summary: { lifetimeTokens: 123, peakDailyTokens: 12, invalid: 'private', currentStreakDays: -1 },
    dailyUsageBuckets: [{ startDate: '2026-11-29', tokens: 11 }, { startDate: '2026-02-30', tokens: 7 },
      { startDate: '2026-11-30', tokens: 0 }, { startDate: '2026-11-28', tokens: -2 }],
    threadUsage: { threadId: 'do-not-retain' }, accountId: 'do-not-retain',
  }, NOW);
  assert.deepEqual(reading, { measuredAt: NOW.toISOString(), source: 'account/usage/read',
    summary: { lifetimeTokens: 123, peakDailyTokens: 12 },
    daily: [{ date: '2026-11-29', tokens: 11 }, { date: '2026-11-30', tokens: 0 }] });
  assert.equal(normalizeCodexActivity({ summary: {}, dailyUsageBuckets: null }, NOW), null);
  assert.equal(normalizeCodexActivity(null, NOW), null);
});

function fakeServer(respond) {
  return () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => { child.killed = true; };
    let buffer = '';
    child.stdin.on('data', (chunk) => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        if (msg.id != null) child.stdout.write(`${JSON.stringify(respond(msg))}\n`);
      }
    });
    fakeServer.last = child;
    return child;
  };
}

test('Codex activity requests the account endpoint and releases its server', async () => {
  const seen = [];
  const result = await queryCodexActivity({ now: NOW, timeoutMs: 1000, spawnImpl: fakeServer((msg) => {
    seen.push(msg);
    return msg.method === 'initialize' ? { id: msg.id, result: {} }
      : { id: msg.id, result: { summary: { lifetimeTokens: 42 }, dailyUsageBuckets: [] } };
  }) });
  assert.deepEqual(seen.map((m) => m.method), ['initialize', 'account/usage/read']);
  assert.equal(seen[0].params.capabilities.experimentalApi, true);
  assert.deepEqual(seen[1].params, {});
  assert.equal(result.summary.lifetimeTokens, 42);
  assert.equal(fakeServer.last.killed, true);
});

test('Codex supports the Windows npm shim with a fixed, non-interpolated command', async () => {
  let args;
  const server = fakeServer((msg) => msg.method === 'initialize' ? { id: msg.id, result: {} }
    : { id: msg.id, result: { summary: { lifetimeTokens: 1 } } });
  const reading = await queryCodexActivity({ platform: 'win32', comspec: 'cmd.exe', now: NOW,
    spawnImpl: (...value) => { args = value; return server(); } });
  assert.equal(reading.summary.lifetimeTokens, 1);
  assert.equal(args[0], 'cmd.exe');
  assert.deepEqual(args[1], ['/d', '/s', '/c', '"codex" app-server']);
  assert.equal(args[2].windowsVerbatimArguments, true);
});

test('Codex activity fails closed on unsupported endpoint or timeout', async () => {
  const error = await queryCodexActivity({ timeoutMs: 1000, spawnImpl: fakeServer((m) =>
    m.method === 'initialize' ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601 } }) });
  assert.equal(error, null);
  const silent = await queryCodexActivity({ timeoutMs: 25, spawnImpl: () => {
    const c = new EventEmitter(); c.stdin = new PassThrough(); c.stdout = new PassThrough(); c.kill = () => {}; return c;
  } });
  assert.equal(silent, null);
});

test('OpenCode reports native local stats without provider credentials or project records', () => {
  const data = { range: { from: NOW.getTime() - 1000, to: NOW.getTime() }, sessions: 4, steps: 5, cost: 0,
    tokens: { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } }, projects: ['private'] };
  const result = normalizeOpenCodeStats(data, NOW);
  assert.equal(result.reportedCost, 0);
  assert.deepEqual(result.tokens, { input: 1, output: 2, reasoning: 3, cacheRead: 4, cacheWrite: 5 });
  assert.equal('projects' in result, false);
  assert.equal(normalizeOpenCodeStats({ range: { from: 5, to: 4 } }, NOW), null);
  assert.equal(normalizeOpenCodeStats(null, NOW), null);
});

test('OpenCode native call is bounded and handles absent or invalid output', () => {
  let seen;
  const run = (...args) => { seen = args; return { status: 0, stdout: JSON.stringify({ range: { from: 1, to: 2 } }) }; };
  assert.ok(readOpenCodeStats({ run, platform: 'linux', now: NOW }));
  assert.equal(seen[0], 'opencode');
  assert.deepEqual(seen[1], ['stats', '--days', '30', '--cost', '--models', '--json']);
  assert.equal(seen[2].timeout, 15_000);
  assert.equal(readOpenCodeStats({ run: () => ({ status: 1 }), now: NOW }), null);
  assert.equal(readOpenCodeStats({ run: () => ({ status: 0, stdout: '{' }), now: NOW }), null);
});

test('failed native reads preserve their timestamps as cached and never add ledger rows', () => {
  const snapshot = normalizeCodexActivity({ summary: { lifetimeTokens: 42 } }, NOW);
  const native = nativeSnapshots({ codex: snapshot });
  assert.equal(native.codex.freshness, 'live');
  const cached = nativeSnapshots({ previous: native });
  assert.equal(cached.codex.freshness, 'cached');
  assert.equal(cached.codex.measuredAt, NOW.toISOString());
  const ledger = { rows: [], limits: { native: cached, subscription: {} } };
  const view = buildCostsView(ledger, NOW);
  assert.equal(view.native.codex.summary.lifetimeTokens, 42);
  assert.deepEqual(ledger.rows, []);
});


test('usage page embeds native readings separately and provides a numeric manual form', () => {
  const codex = normalizeCodexActivity({ summary: { lifetimeTokens: 42 },
    dailyUsageBuckets: [{ startDate: '2026-11-29', tokens: 7 }] }, NOW);
  const ledger = { schemaVersion: 2, rows: [], limits: { native: { codex }, subscription: {} } };
  const html = renderCostsPage(ledger, NOW);
  assert.match(html, /id="nativeReadings"/);
  assert.match(html, /id="nativeManualForm"/);
  assert.match(html, /id="nativeValue" type="number"/);
  assert.match(html, /"lifetimeTokens":42/);
  assert.match(html, /"rows":\[\]/);
});
