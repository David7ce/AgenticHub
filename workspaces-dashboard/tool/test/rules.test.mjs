// IA page range aggregation: what the calendar selection shows.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { toClassicScript, writeSharedAssets } from '../pages/shared/document.mjs';
import * as rules from '../usage/rules.mjs';
import { renderCostsPage } from '../pages/usage/usage.mjs';

const source = readFileSync(new URL('../usage/rules.mjs', import.meta.url), 'utf8');

function load() {
  const context = { Map };
  vm.runInNewContext(toClassicScript(source), context);
  return context;
}

const tokens = { input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, reasoning_tokens: 0, unknown_tokens: 0 };
const r = (fields) => ({ ...tokens, project: 'p', model: 'm', ...fields });

test('quota display uses the subscription-specific period', () => {
  const c = load();
  assert.equal(c.quotaPeriod('claude'), 'week');
  assert.equal(c.quotaPeriod('codex'), 'week');
  // Go publishes a monthly window; a week would read as "no reading".
  assert.equal(c.quotaPeriod('opencode'), 'month');
  assert.equal(rules.quotaPeriod('opencode'), 'month');
});

test('the pace mark is the share of the quota period already gone', () => {
  const c = load();
  const now = Date.parse('2026-11-29T00:00:00Z');
  // A week that resets in 2 days: 5 of 7 days have passed.
  assert.ok(Math.abs(c.periodElapsed('week', '2026-12-01T00:00:00Z', now) - 5 / 7) < 1e-9);
  // A month (30 Nov -> 30 Dec has 30 days) that resets in 6 days: 24 of 30 days.
  assert.ok(Math.abs(c.periodElapsed('month', '2026-12-05T00:00:00Z', now) - 24 / 30) < 1e-9);
  // Unknown or already-past resets give no mark instead of a wrong one.
  assert.equal(c.periodElapsed('week', undefined, now), null);
  assert.equal(c.periodElapsed('week', '2026-11-28T00:00:00Z', now), null);
  assert.equal(c.periodElapsed('week', '2026-12-20T00:00:00Z', now), 0);
});

test('range_totals_include_rows_without_hour', () => {
  const c = load();
  const rows = [
    r({ date: '2026-11-20', hour: null, agent: 'claude', input_tokens: 5 }),
    r({ date: '2026-11-20', hour: 3, agent: 'claude', output_tokens: 7 }),
    r({ date: '2026-11-21', hour: 1, agent: 'claude', output_tokens: 100 }),
  ];
  assert.equal(c.dailyWork(rows).get('2026-11-20'), 12);
  const day = c.breakdown(rows, ['2026-11-20', '2026-11-20']);
  assert.equal(day.agents[0].work, 12);
  assert.equal(day.totals.claude.input_tokens, 5);
  assert.equal(c.breakdown(rows, null).agents[0].work, 112);
});

test('work_counts_undisclosed_but_not_cache_reads', () => {
  const c = load();
  assert.equal(c.workTokens(r({ input_tokens: 1, output_tokens: 2, cache_write_tokens: 3, unknown_tokens: 4, cache_read_tokens: 1000 })), 10);
});

test('bills by provider rather than client or model name, and merges the same model across clients', () => {
  const c = load();
  const source = [
    r({ source: 'opencode', agent: 'opencode', model: 'gpt-sol (openai)', output_tokens: 10 }),
    r({ source: 'codex', agent: 'codex', model: 'gpt-sol (openai)', output_tokens: 5 }),
    r({ source: 'opencode', agent: 'opencode', model: 'claude-haiku (opencode-go)', output_tokens: 25 }),
    r({ source: 'opencode', agent: 'opencode', model: 'claude-haiku (opencode)', output_tokens: 2 }),
  ];
  assert.equal(c.billingOf(source[0], false), 'other');
  // OpenCode Zen (free or pay-as-you-go) is OpenCode, but not the Go allowance.
  assert.equal(c.billingOf(source[3], false), 'zen');
  // Claude reached through OpenCode is still Claude; OpenAI only with the ChatGPT connection.
  assert.equal(c.billingOf(r({ source: 'opencode', model: 'claude-opus-5 (claude-agent)' }), false), 'claude');
  assert.equal(c.billingOf(r({ source: 'opencode', model: 'claude-sonnet-5 (anthropic)' }), false), 'claude');
  assert.equal(c.billingOf(r({ source: 'opencode', model: 'gpt-6.1-sol (openai)' }), true), 'codex');
  assert.equal(c.billingOf(r({ source: 'opencode', model: 'gpt-6.1-sol (openai)' }), false), 'other');
  const models = c.breakdown(c.billedRows(source, true), null).models.map((entry) => [entry.key, entry.work]);
  assert.deepEqual(JSON.parse(JSON.stringify(models)), [
    ['opencode · claude-haiku', 25], ['codex · gpt-sol', 15], ['zen · claude-haiku', 2],
  ]);
});

test('hidden agents leave the spend rows', () => {
  const c = load();
  const rows = [
    r({ model: 'a (opencode)' }),
    r({ model: 'b (opencode-go)' }),
    r({ source: 'codex', model: 'c (openai)' }),
  ];
  assert.deepEqual(c.visibleRows(rows, ['zen'], false).map((row) => row.model), ['b (opencode-go)', 'c (openai)']);
  assert.equal(c.visibleRows(rows, [], false), rows, 'an empty list returns the same rows');
});

test('ranking orders by work tokens with cache reads apart', () => {
  const c = load();
  const rows = [
    r({ date: '2026-11-23', agent: 'claude', output_tokens: 10, cache_read_tokens: 9999 }),
    r({ date: '2026-11-23', agent: 'opencode', output_tokens: 30 }),
  ];
  const { agents } = c.breakdown(rows, ['2026-11-23', '2026-11-23']);
  assert.deepEqual(JSON.parse(JSON.stringify(agents.map((a) => [a.key, a.work]))), [['opencode', 30], ['claude', 10]]);
  assert.equal(agents[1].cacheRead, 9999);
});

test('ranges pick their days; projects and models are top 8', () => {
  const c = load();
  const rows = [
    r({ date: '2026-11-23', agent: 'claude', output_tokens: 10 }),
    r({ date: '2026-11-18', agent: 'claude', output_tokens: 20 }),
    r({ date: '2026-11-01', agent: 'claude', output_tokens: 40 }),
    ...Array.from({ length: 10 }, (_, i) => r({ date: '2026-10-01', agent: 'codex', project: 'q' + i, model: 'x' + i, unknown_tokens: i + 1 })),
  ];
  assert.equal(c.breakdown(rows, ['2026-11-17', '2026-11-23']).agents[0].work, 30);
  assert.equal(c.breakdown(rows, ['2026-11-01', '2026-11-30']).agents[0].work, 70);
  assert.equal(c.breakdown(rows, ['2026-11-01', '2026-11-30']).projects[0].key, 'p');
  const october = c.breakdown(rows, ['2026-10-01', '2026-10-31']);
  assert.equal(october.projects.length, 8);
  assert.equal(october.models[0].key, 'codex · x9');
  assert.equal(c.inRange(rows, null).length, rows.length);
});

test('ia_page_renders_with_empty_ledger', () => {
  const html = renderCostsPage({ schemaVersion: 2, rows: [] });
  assert.match(html, /data-cal="weeks"/);
  assert.ok(!html.includes('id="period"') && !html.includes('id="date"'));
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
});

test('only rows timed per step go into the hourly chart', () => {
  const c = load();
  assert.equal(c.hasStepHour(r({ source: 'claude-code', hour: 10 })), true);
  assert.equal(c.hasStepHour(r({ source: 'codex', hour: 10, input_tokens: 5 })), true);
  // A Codex thread total sits at the thread's start hour.
  assert.equal(c.hasStepHour(r({ source: 'codex', hour: 10, unknown_tokens: 5 })), false);
  // OpenCode replies carry their own time; session totals only their start.
  assert.equal(c.hasStepHour(r({ source: 'opencode', hour: 10, stepHours: true })), true);
  assert.equal(c.hasStepHour(r({ source: 'opencode', hour: 10 })), false);
  assert.equal(c.hasStepHour(r({ source: 'claude-code', hour: null })), false);
});

test('Go share adds each model against its own allowance; the week is half the month', () => {
  const c = load();
  const models = [
    { id: 'flash', monthly: { go: 100, 'go-plus': 200 } },
    { id: 'pro', monthly: { go: 20 } },
  ];
  const local = { flash: { weekUsd: 5, recentUsd: 10 }, pro: { weekUsd: 1, recentUsd: 2 }, stray: { weekUsd: 9, recentUsd: 9 } };
  const share = c.goShare(local, models, 'go');
  assert.ok(Math.abs(share.week - (5 / 50 + 1 / 10)) < 1e-9);
  assert.ok(Math.abs(share.month - (10 / 100 + 2 / 20)) < 1e-9);
  assert.ok(Math.abs(c.goShare(local, models, 'go-plus').week - 5 / 100) < 1e-9);
  assert.equal(c.goShare({}, models, 'go'), null);
  assert.equal(c.goShare(local, [], 'go'), null);
});

test('activity stats: peak day and streaks of days with work, the same for every subscription', () => {
  const c = load();
  const rows = [
    r({ date: '2026-11-20', output_tokens: 5 }),
    r({ date: '2026-11-21', output_tokens: 50 }),
    r({ date: '2026-11-21', input_tokens: 10 }),
    r({ date: '2026-11-22', output_tokens: 1 }),
    // Cache reads alone are not work: the 23rd breaks the streak.
    r({ date: '2026-11-23', cache_read_tokens: 999 }),
    r({ date: '2026-11-25', output_tokens: 2 }),
    r({ date: '2026-11-26', output_tokens: 3 }),
  ];
  const stats = c.activityStats(rows, '2026-11-26');
  assert.deepEqual(JSON.parse(JSON.stringify(stats)), { peakDay: '2026-11-21', peakWork: 60, currentStreak: 2, longestStreak: 3, activeDays: 5 });
  // A streak still counts when today has no use yet.
  assert.equal(c.activityStats(rows, '2026-11-27').currentStreak, 2);
  assert.equal(c.activityStats(rows, '2026-11-28').currentStreak, 0);
  assert.equal(c.activityStats([], '2026-11-26'), null);
});

test('the browser script and the module apply the same rules', () => {
  const browser = {};
  vm.runInNewContext(toClassicScript(source), browser);
  const row = { source: 'opencode', model: 'x (opencode-go)', input_tokens: 1, output_tokens: 2, unknown_tokens: 4 };
  for (const name of Object.keys(rules).filter((n) => typeof rules[n] === 'function')) assert.equal(typeof browser[name], 'function', name);
  assert.equal(browser.workTokens(row), 7);
  assert.equal(rules.workTokens(row), 7);
  assert.equal(browser.billingOf(row), rules.billingOf(row));
  assert.throws(() => toClassicScript("import x from 'y';"), /cannot import/);
});

test('a build removes assets it no longer writes and keeps live readings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'panel-assets-'));
  try {
    mkdirSync(join(dir, 'shared', 'client'), { recursive: true });
    writeFileSync(join(dir, 'shared', 'client', 'old.js'), '');
    writeFileSync(join(dir, 'shared', 'claude-usage-live.js'), 'live');
    writeSharedAssets(dir);
    assert.equal(existsSync(join(dir, 'shared', 'client', 'old.js')), false);
    assert.equal(readFileSync(join(dir, 'shared', 'claude-usage-live.js'), 'utf8'), 'live');
    assert.ok(existsSync(join(dir, 'shared', 'usage', 'rules.js')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a quota reads the same everywhere: measured, estimated, old or already reset', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const at = (h) => new Date(now + h * 3600_000).toISOString();
  const read = (window, estimate = null) => rules.quotaStatus({ window, estimate, period: 'week', now });
  const guess = { pct: .4, kind: 'record' };
  const ok = read({ pct: .5, measuredAt: at(-1), resetsAt: at(24) }, guess);
  assert.deepEqual([ok.pct, ok.estimated, ok.state, ok.note], [.5, false, 'ok', 'measured']);
  assert.ok(ok.elapsed > .8 && ok.elapsed < .9);
  assert.equal(read({ pct: .8, measuredAt: at(-1), resetsAt: at(24) }).state, 'high');
  assert.deepEqual([read({ pct: .9, measuredAt: at(-7), resetsAt: at(24) }).state, read({ pct: .9, measuredAt: at(-7) }).note], ['soft', 'old']);
  // An old account reading gives way to the estimate, and says why.
  const stale = read({ pct: .03, measuredAt: at(-30), resetsAt: at(24) }, { pct: .4, kind: 'go' });
  assert.deepEqual([stale.pct, stale.estimated, stale.state, stale.note], [.4, true, 'soft', 'estimate_old']);
  const gone = read({ pct: .9, measuredAt: at(-1), resetsAt: at(-1) }, guess);
  assert.deepEqual([gone.pct, gone.note, gone.elapsed], [null, 'expired', null]);
  const est = read(null, guess);
  assert.deepEqual([est.pct, est.estimated, est.state, est.note], [.4, true, 'soft', 'record']);
  assert.deepEqual([read(null).pct, read(null).note], [null, 'missing']);
  assert.equal(read({ pct: 0, measuredAt: at(-1), resetsAt: at(24) }, guess).pct, 0, 'a measured zero is not missing');
});

test('only account readings count as a window; estimates come from the record, the reference or Go', () => {
  const room = [{ agent: 'claude', label: '7d', source: 'record', pct: null, recordPct: .6 }, { agent: 'codex', label: 'week', source: 'measured', pct: .3 }];
  assert.equal(rules.quotaWindow(room, 'claude', 'week'), null);
  assert.equal(rules.quotaWindow(room, 'codex', 'week').pct, .3);
  assert.deepEqual(rules.quotaEstimate({ room }, 'claude', 'week'), { pct: .6, kind: 'record' });
  assert.equal(rules.quotaEstimate({ room }, 'codex', 'week'), null);
  const view = { goLocal: { m: { weekUsd: 0, recentUsd: 2 } }, goModels: [{ id: 'm', monthly: { go: 10 } }] };
  assert.deepEqual(rules.quotaEstimate(view, 'opencode', 'month', 'go'), { pct: .2, kind: 'go' });
  assert.equal(rules.quotaEstimate(view, 'opencode', 'week', 'go'), null);
  assert.equal(rules.quotaEstimate(null, 'opencode', 'month', null), null);
});

test('a period compares with the equally long one before it, only if the history covers it', () => {
  assert.deepEqual(rules.lastDaysRange('2026-12-01', 7), ['2026-11-25', '2026-12-01']);
  assert.deepEqual(rules.lastDaysRange('2026-12-01', 1), ['2026-12-01', '2026-12-01']);
  const rows = [r({ date: '2026-11-24', input_tokens: 10 }), r({ date: '2026-11-18', input_tokens: 10 }), r({ date: '2026-11-25', input_tokens: 30 })];
  const week = ['2026-11-25', '2026-12-01'];
  assert.equal(rules.periodChange(rows, week, '2026-11-18'), .5);
  assert.equal(rules.periodChange(rows, week, '2026-11-19'), null, 'the earlier week is not whole');
  assert.equal(rules.periodChange([rows[2]], week, '2026-11-01'), null, 'nothing to compare with');
  assert.equal(rules.periodChange([rows[0]], week, '2026-11-01'), -1);
  assert.equal(rules.periodChange(rows, null, '2026-11-01'), null);
});

test('project colours belong to the largest projects of all history', () => {
  const rows = ['a', 'b', 'c'].map((project, i) => r({ user: 'u', project, date: '2026-11-01', input_tokens: i + 1 }));
  assert.deepEqual(rules.topProjects([...rows, r({ project: '', date: '2026-11-01', input_tokens: 99 })], 2), ['["u","c"]', '["u","b"]']);
});
