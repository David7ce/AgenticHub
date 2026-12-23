import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkCodexAdapter,
  checkCodexModels,
  checkFrontier,
  checkGrants,
  checkHandoffFresh,
  checkRoadmap,
  checkHooks,
  checkLeftovers,
  checkOpencodeMcp,
  declaredOpencodeMcp,
  checkPermissionAvailability,
  checkRegistryConsent,
  findBrokenLinks,
  latestCodexModels,
  renderDoctor,
} from '../doctor.mjs';

const NOW = Date.parse('2026-11-08T00:00:00Z');
const grant = (extra = {}) => ({ enabled: true, overseerAck: true, expires: '2027-01-08T00:00:00Z', ...extra });

test('permission diagnostics warn about restricted modes and flag unusable grants without widening them', () => {
  const consent = {
    read: grant({ limits: { maxPermission: 'allow-reads' } }),
    deny: grant({ limits: { maxPermission: 'deny' } }),
    write: grant({ limits: { maxPermission: 'allow-all' } }),
    disabled: { enabled: false, overseerAck: true, limits: { maxPermission: 'deny' } },
    unacknowledged: { enabled: true, overseerAck: false, limits: { maxPermission: 'deny' } },
  };
  const original = structuredClone(consent);
  const rows = checkPermissionAvailability(consent);
  assert.ok(rows.some((r) => r.level === 'warn' && /no verified read-only mode/.test(r.detail)));
  assert.deepEqual(rows.filter((r) => r.level === 'fail').map((r) => r.detail.split(' ')[0]), ['read', 'deny']);
  assert.ok(rows.filter((r) => r.level === 'fail').every((r) => /do not widen consent/.test(r.detail)));
  assert.deepEqual(consent, original);
});

test('registry and consent must name the same agents', () => {
  const rows = checkRegistryConsent(
    { agents: { a: {}, b: {} } },
    { _note: 'x', a: grant(), ghost: grant() },
  );
  assert.ok(rows.some((r) => r.level === 'fail' && /b is in acp\/agents.json/.test(r.detail)));
  assert.ok(rows.some((r) => r.level === 'fail' && /ghost is enabled/.test(r.detail)));
  assert.equal(checkRegistryConsent({ agents: { a: {} } }, { a: grant() })[0].level, 'ok');
});

test('a disabled entry for a registered agent is enough', () => {
  const rows = checkRegistryConsent({ agents: { s: {} } }, { s: { enabled: false } });
  assert.equal(rows[0].level, 'ok');
});

test('expiry is ok, warn within 14 days, fail once past', () => {
  const level = (expires) => checkGrants({ a: grant({ expires, limits: {} }) }, { now: NOW })
    .find((r) => r.check === 'consent').level;
  assert.equal(level('2027-01-08T00:00:00Z'), 'ok');
  assert.equal(level('2026-11-15T00:00:00Z'), 'warn');
  assert.equal(level('2026-11-01T00:00:00Z'), 'fail');
});

test('limits: missing is a warn, a missing write tree or bad permission is a fail', () => {
  assert.ok(checkGrants({ a: grant() }, { now: NOW }).some((r) => r.check === 'limits' && r.level === 'warn'));
  const rows = checkGrants(
    { a: grant({ limits: { maxPermission: 'root', writeTrees: ['D:/nope'] } }) },
    { now: NOW, exists: () => false },
  );
  assert.ok(rows.some((r) => r.level === 'fail' && /maxPermission is invalid/.test(r.detail)));
  assert.ok(rows.some((r) => r.level === 'fail' && /does not exist: D:\/nope/.test(r.detail)));
});

test('a budget promised in the scope text must match the enforced cap', () => {
  const mismatch = checkGrants({ a: grant({ scope: 'Budget 0.50 USD per call.', limits: {} }) }, { now: NOW });
  assert.ok(mismatch.some((r) => r.check === 'budget' && r.level === 'warn'));
  const match = checkGrants({ a: grant({ scope: 'Budget 0,50 USD per call.', limits: { maxBudgetUsd: 0.5 } }) }, { now: NOW });
  assert.equal(match.some((r) => r.check === 'budget'), false);
});

test('findBrokenLinks ignores external links, anchors and code, and resolves relative to the file', () => {
  const files = { '/r/a.md': '[ok](b.md) [bad](missing.md) [web](https://x.y) [anchor](#top) `[code](nope.md)`\n```\n[fenced](gone.md)\n```' };
  const broken = findBrokenLinks(Object.keys(files), {
    read: (p) => files[p],
    exists: (p) => p.replace(/\\/g, '/').endsWith('/r/b.md'),
  });
  assert.deepEqual(broken.map((b) => b.target), ['missing.md']);
});

test('stale inflight files and locks are flagged; live or unknown ones are not', () => {
  const rows = checkLeftovers(
    [{ pid: 1, agent: 'a', alive: false }, { pid: 2, agent: 'b', alive: null }],
    [{ cwd: 'D:/t', pid: 3, alive: false }],
  );
  assert.equal(rows.length, 2);
  assert.equal(checkLeftovers([], [])[0].level, 'ok');
  const damaged = checkLeftovers([], [{ malformed: true, path: 'broken.lock', alive: null }]);
  assert.equal(damaged[0].level, 'warn');
  assert.match(damaged[0].detail, /unreadable tree lock.*broken\.lock/);
});

test('the pre-commit guard is only ok when hooksPath points at a present hook', () => {
  const exists = (p) => p.replace(/\\/g, '/').endsWith('/.githooks/pre-commit');
  assert.equal(checkHooks('/r', { hooksPath: '.githooks', exists })[0].level, 'ok');
  assert.equal(checkHooks('/r', { hooksPath: null, exists })[0].level, 'warn');
  assert.match(checkHooks('/r', { hooksPath: 'hooks', exists })[0].detail, /not \.githooks/);
  assert.equal(checkHooks('/r', { hooksPath: '.githooks', exists: () => false })[0].level, 'warn');
});

test('opencode mcp list output is parsed per server, and skipping is a warn', () => {
  const rows = checkOpencodeMcp('\x1b[32m✓\x1b[0m agent-hub   connected\n✗ playwright  failed', ['agent-hub', 'playwright']);
  assert.equal(rows.find((r) => /agent-hub/.test(r.detail)).level, 'ok');
  assert.equal(rows.find((r) => /playwright/.test(r.detail)).level, 'fail');
  assert.equal(checkOpencodeMcp(null)[0].level, 'warn');
});

test('renderDoctor prints one line per check and a tally', () => {
  const text = renderDoctor({ counts: { ok: 1, warn: 0, fail: 1 }, checks: [
    { check: 'x', level: 'ok', detail: 'fine' },
    { check: 'y', level: 'fail', detail: 'broken' },
  ] });
  assert.match(text, /ok {4}x/);
  assert.match(text, /FAIL {2}y/);
  assert.match(text, /1 ok · 0 warn · 1 fail/);
});

test('the frozen zed codex adapter is a fail; notes do not count', () => {
  const zed = { agents: { codex: { command: 'npx', args: ['-y', '@zed-industries/codex-acp@0.16.0'] } } };
  assert.equal(checkCodexAdapter(zed)[0].level, 'fail');
  const good = { agents: { codex: {
    command: 'npx', args: ['-y', '@agentclientprotocol/codex-acp@2.6.0'],
    notes: 'replaces @zed-industries/codex-acp@0.16.0',
  } } };
  assert.equal(checkCodexAdapter(good)[0].level, 'ok');
  const unpinned = { agents: { codex: { command: 'npx', args: ['-y', '@agentclientprotocol/codex-acp'] } } };
  assert.equal(checkCodexAdapter(unpinned)[0].level, 'warn');
  assert.deepEqual(checkCodexAdapter({ agents: {} }), []);
});

test('latestCodexModels picks the highest version per family', () => {
  const cache = { models: [
    { slug: 'gpt-6.1-sol' }, { slug: 'gpt-6-sol' }, { slug: 'gpt-5.6-sol' },
    { slug: 'gpt-6-luna' }, { slug: 'gpt-5.6-luna' }, { slug: 'gpt-reserve' }, { slug: 'codex-auto-review' },
  ] };
  const latest = latestCodexModels(cache);
  assert.equal(latest.sol.slug, 'gpt-6.1-sol');
  assert.equal(latest.luna.slug, 'gpt-6-luna');
  assert.equal(latest.terra, undefined);
});

test('models.json behind the Codex cache is a warn; a missing cache is a warn, not a fail', () => {
  const catalog = { models: [{ id: 'gpt-6-sol', agent: 'codex' }] };
  const rows = checkCodexModels(catalog, { models: [{ slug: 'gpt-6.1-sol' }] });
  assert.equal(rows[0].level, 'warn');
  assert.match(rows[0].detail, /newest sol is gpt-6.1-sol/);
  assert.equal(checkCodexModels(catalog, { models: [{ slug: 'gpt-6-sol' }] })[0].level, 'ok');
  assert.equal(checkCodexModels(catalog, null)[0].level, 'warn');
});

test('a frontier model enabled for routing is a warn', () => {
  assert.equal(checkFrontier({ models: [{ id: 'opus', tier: 'frontier', enabled: true }] })[0].level, 'warn');
  assert.equal(checkFrontier({ models: [{ id: 'opus', tier: 'frontier', enabled: false }] })[0].level, 'ok');
});

test('an MCP server that is still starting is a warning, a failed one is a failure', () => {
  const rows = checkOpencodeMcp('✓ agent-hub   connected\n○ playwright  pending', ['agent-hub', 'playwright']);
  assert.equal(rows.find((r) => /playwright/.test(r.detail)).level, 'warn');
  const failed = checkOpencodeMcp('✗ agent-hub   failed\n✓ playwright  connected', ['agent-hub', 'playwright']);
  assert.equal(failed.find((r) => /agent-hub/.test(r.detail)).level, 'fail');
});

test('a cold OpenCode instance that lists no servers is a start-up warning, not a missing server', () => {
  const rows = checkOpencodeMcp('No MCP servers configured\n', ['agent-hub', 'playwright']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].level, 'warn');
  assert.match(rows[0].detail, /cold start/);
});

test('declared extra servers are checked too, but only as warnings', () => {
  const out = '✓ agent-hub    connected\n✗ comfy-local  failed: protocol\n✓ magnific     connected\n✓ playwright   connected';
  const rows = checkOpencodeMcp(out, ['agent-hub', 'playwright'], ['comfy-local', 'magnific', 'agent-hub']);
  assert.deepEqual(rows.map((r) => r.level), ['ok', 'ok', 'warn', 'ok']);
  assert.match(rows[2].detail, /comfy-local .*failed: protocol/);
});

test('declared MCP servers are read from every OpenCode config, old and new shape', () => {
  const names = declaredOpencodeMcp([
    { mcp: { servers: { 'agent-hub': {}, magnific: {} } } },
    { mcp: { 'comfy-local': { type: 'local' }, off: { type: 'local', disabled: true } } },
    null,
  ]);
  assert.deepEqual(names, ['agent-hub', 'magnific', 'comfy-local']);
});

test('handoff freshness warns on a stale file or a vanished commit hash', () => {
  const H = 3_600_000;
  const fresh = checkHandoffFresh({ handoffMtimeMs: 100 * H, lastCommitMs: 110 * H, text: 'ultimo: `c0b1260`' });
  assert.deepEqual(fresh.map((r) => r.level), ['ok']);
  const stale = checkHandoffFresh({ handoffMtimeMs: 0, lastCommitMs: 30 * H });
  assert.match(stale[0].detail, /30h older/);
  const gone = checkHandoffFresh({ handoffMtimeMs: 0, lastCommitMs: 0, text: '`abc1234` y `bee1234f` y `plainword`', commitExists: (h) => h === 'abc1234' });
  assert.equal(gone.length, 1);
  assert.match(gone[0].detail, /bee1234f/);
  assert.deepEqual(checkHandoffFresh({ handoffMtimeMs: null }), []);
});

test('daily token cap warns at 80 % and fails at the cap; an unpriced token-capped agent is not flagged', async () => {
  const { checkDailyTokens, checkUnpricedCaps } = await import('../doctor.mjs');
  const consent = { codex: { enabled: true, limits: { maxDailyTokens: 1_000_000, maxDailyUsd: 3 } } };
  assert.deepEqual(checkDailyTokens(consent, () => 500_000), []);
  assert.equal(checkDailyTokens(consent, () => 850_000)[0].level, 'warn');
  assert.equal(checkDailyTokens(consent, () => 1_000_000)[0].level, 'fail');
  assert.deepEqual(checkUnpricedCaps(consent, { models: [{ agent: 'codex', enabled: true }] }), []);
});

import { withRetries } from '../doctor.mjs';
test('withRetries pauses between attempts, stops at the first good result and caps the tries', () => {
  const pauses = [];
  let calls = 0;
  const flaky = withRetries(() => ++calls, (n) => n < 3, { sleep: (ms) => pauses.push(ms), pauseMs: 7 });
  assert.equal(flaky, 3);
  assert.deepEqual(pauses, [7, 7]);

  let always = 0;
  withRetries(() => ++always, () => true, { tries: 4, sleep: () => {} });
  assert.equal(always, 4);

  let once = 0;
  withRetries(() => ++once, () => false, { sleep: () => assert.fail('must not sleep after a good first result') });
  assert.equal(once, 1);
});

import { checkCodexLimits } from '../doctor.mjs';
test('checkCodexLimits: silent without a fresh reading, ok/warn/fail by the fullest window', () => {
  const NOW = Date.parse('2026-11-12T12:00:00Z');
  const cache = (pct, extra = {}) => ({
    measuredAt: '2026-11-12T11:30:00Z', plan: 'plus', reached: null,
    windows: [{ slot: 'primary', label: 'weekly', usedPercent: pct, windowMins: 10080, resetsAt: '2026-11-14T00:53:35Z' }], ...extra,
  });
  assert.deepEqual(checkCodexLimits(null, { now: NOW }), []);
  assert.deepEqual(checkCodexLimits({ ...cache(10), measuredAt: '2026-11-10T00:00:00Z' }, { now: NOW }), []); // two days old
  const ok = checkCodexLimits(cache(74), { now: NOW })[0];
  assert.equal(ok.level, 'ok');
  assert.match(ok.detail, /plus · semanal 74%/);
  assert.equal(checkCodexLimits(cache(88), { now: NOW })[0].level, 'warn');
  assert.equal(checkCodexLimits(cache(100), { now: NOW })[0].level, 'fail');
  assert.equal(checkCodexLimits(cache(50, { reached: 'rate_limit_reached' }), { now: NOW })[0].level, 'fail');
  // the weekly window reset at 00:53 on the 14th: a 92% reading taken the evening before must not warn
  assert.deepEqual(checkCodexLimits(cache(92, { measuredAt: '2026-11-13T23:00:00Z' }), { now: Date.parse('2026-11-14T10:00:00Z') }), []);
});

test('the roadmap check warns about several P0 and past dates; today is not past', () => {
  const block = (name, text) => `### ${name}\n\n- **Prioridad:** ${text}\n\n`;
  const levels = (text) => checkRoadmap(text, '2026-12-01').map((r) => r.level);
  assert.deepEqual(levels(block('A', 'P0 — antes del 2026-12-01.')), ['ok']);
  assert.deepEqual(levels(block('A', 'P0 — antes del 2026-11-30.')), ['warn']);
  assert.deepEqual(levels(block('A', 'P0.') + block('B', 'P0.')), ['warn']);
  assert.deepEqual(levels(''), ['ok']);
  for (const text of ['P2 — vivo desde 2026-11-28.', 'P2 — decidido el 2026-11-28, sin fecha.']) assert.deepEqual(levels(block('A', text)), ['ok'], text);
  for (const text of ['P0 — vence 2026-11-30.', 'P0 — vence el **2026-11-30**.', 'P1 — vivo desde 2026-12-05, entregar hasta el 2026-11-30.', 'P0 — cierre: 2026-11-30.']) assert.deepEqual(levels(block('A', text)), ['warn'], text);
});
