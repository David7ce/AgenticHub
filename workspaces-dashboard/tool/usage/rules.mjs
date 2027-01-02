// rules.mjs — the usage rules every page shares: what counts as work, who is billed,
// plans, quota periods and aggregation. Pure and without imports: the build also serves
// it to the browser as a classic script (`usage/rules.js`), so each rule exists once.
// `range` is [startISO, endISO] or null (all).

/** Plans per subscription. Product names, not translated. */
export const PLANS = {
  opencode: { go: 'Go', 'go-plus': 'Go Plus', 'go-teams': 'Go Teams', zen: 'Zen' },
  codex: { go: 'Go', plus: 'Plus', pro: 'Pro', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' },
  claude: { pro: 'Pro', max: 'Max', ultra: 'Ultra', team: 'Team', enterprise: 'Enterprise' },
};

const RANGE_AGENTS = ['claude', 'opencode', 'codex', 'zen', 'other'];
const RANGE_FIELDS = ['input_tokens', 'cache_write_tokens', 'cache_read_tokens', 'output_tokens', 'reasoning_tokens', 'unknown_tokens'];

/** The quota window each subscription publishes: Claude and Codex weekly, OpenCode Go monthly. */
export function quotaPeriod(agent) {
  return agent === 'opencode' ? 'month' : 'week';
}

/** Share of a quota period already gone (0..1), from its next reset: the pace mark on the
 *  usage bar. A week is 7 days; a month runs from the same day one calendar month before
 *  the reset. No reset, or one already past, gives null rather than a guessed mark. */
export function periodElapsed(period, resetsAt, now) {
  const end = Date.parse(resetsAt);
  if (!Number.isFinite(end) || end <= now) return null;
  let start;
  if (period === 'month') {
    const d = new Date(end);
    d.setUTCMonth(d.getUTCMonth() - 1);
    start = d.getTime();
  } else {
    start = end - 7 * 86_400_000;
  }
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

/** The account reading of a subscription for its period, among measured or copied ones. */
export function quotaWindow(rows, agent, period) {
  return (rows ?? []).find((r) => r.agent === agent && ['measured', 'manual'].includes(r.source)
    && (r.label === period || (period === 'week' && r.label === '7d'))) ?? null;
}

/** What the panel can estimate without an account reading: `{ pct, kind }` or null. */
export function quotaEstimate(view, agent, period, plan) {
  if (agent === 'claude') {
    const r = (view?.room ?? []).find((x) => x.agent === 'claude' && ['estimated', 'record'].includes(x.source)
      && (x.label === period || (period === 'week' && x.label === '7d')));
    if (Number.isFinite(r?.pct)) return { pct: r.pct, kind: 'reference' };
    return Number.isFinite(r?.recordPct) ? { pct: r.recordPct, kind: 'record' } : null;
  }
  if (agent !== 'opencode') return null;
  // Local calendar-week estimates do not establish the provider's quota window.
  if (period === 'week') return null;
  const share = goShare(view?.goLocal, view?.goModels, plan || 'go');
  return share ? { pct: share[period], kind: 'go' } : null;
}

/**
 * How a quota reads right now, the same on every page: `pct` (0..1 or null), whether it is
 * an estimate, its state and why. An estimate never stands in for a window that expired.
 */
export function quotaStatus({ window, estimate, period, now }) {
  const resetsAt = Date.parse(window?.resetsAt);
  const expired = resetsAt <= now;
  const old = now - Date.parse(window?.measuredAt) > 6 * 3600_000;
  // An account reading older than six hours gives way to the local estimate, marked as such.
  const stale = old && Boolean(estimate);
  const measured = expired || stale ? null : window?.pct ?? null;
  const guess = measured == null && !expired ? estimate ?? null : null;
  const pct = measured ?? guess?.pct ?? null;
  return {
    pct,
    estimated: Boolean(guess),
    state: old || guess ? 'soft' : pct >= .8 ? 'high' : 'ok',
    note: expired ? 'expired' : stale ? 'estimate_old' : old ? 'old' : measured != null ? 'measured' : guess?.kind ?? 'missing',
    elapsed: periodElapsed(period, window?.resetsAt, now),
  };
}

/** Model family is not billing evidence: e.g. Haiku running on Go belongs to Go. */
export function billingOf(row, openAiViaChatGpt) {
  const provider = /\(([^()]+)\)$/.exec(row.model ?? '')?.[1];
  if (provider === 'opencode-go') return 'opencode';
  // OpenCode Zen: free or pay-as-you-go models, outside the Go allowance.
  if (provider === 'opencode') return 'zen';
  // Claude Code's own harness labels models without a provider (or anthropic); OpenCode
  // reaches the same subscription through its `claude-agent` (or `anthropic`) provider.
  if (provider === 'claude-agent'
      || (provider === 'anthropic' && (row.source === 'claude-code' || row.source === 'opencode'))
      || (row.source === 'claude-code' && !provider)) return 'claude';
  if ((row.source === 'codex' && (!provider || provider === 'openai'))
      || (row.source === 'opencode' && provider === 'openai' && openAiViaChatGpt)) return 'codex';
  return 'other';
}

/** Rows whose billing group is not hidden (local `hiddenAgents`). */
export function visibleRows(rows, hidden, openAiViaChatGpt) {
  const skip = new Set(hidden ?? []);
  return skip.size ? (rows ?? []).filter((row) => !skip.has(billingOf(row, openAiViaChatGpt))) : rows;
}

/** Rows timed per step (message, call or reply); totals at a session start would pile a day into one hour. */
export function hasStepHour(row) {
  if (!Number.isInteger(row.hour)) return false;
  if (row.source === 'claude-code') return true;
  if (row.source === 'codex') return !(Number(row.unknown_tokens) > 0);
  return row.stepHours === true;
}

/**
 * Share of the Go allowance that known local usage represents, at base rates.
 * Each model has its own monthly allowance for the plan (the week is half of
 * it); a model without one is left out. An estimate, not an account reading.
 */
export function goShare(local, models, plan) {
  let week = 0;
  let month = 0;
  let used = false;
  for (const model of models ?? []) {
    const limit = Number(model?.monthly?.[plan]);
    const spent = local?.[model.id];
    if (!(limit > 0) || !spent) continue;
    week += (Number(spent.weekUsd) || 0) / (limit / 2);
    month += (Number(spent.recentUsd) || 0) / limit;
    used = used || spent.weekUsd > 0 || spent.recentUsd > 0;
  }
  return used ? { week, month } : null;
}

/**
 * History of one subscription measured the same way for all: the day with
 * most work and runs of consecutive days with any work. A streak is current
 * while it reaches today or yesterday (today may not have started yet).
 */
export function activityStats(rows, today) {
  const byDay = new Map();
  for (const row of rows) {
    const value = workTokens(row);
    if (value > 0) byDay.set(row.date, (byDay.get(row.date) ?? 0) + value);
  }
  if (!byDay.size) return null;
  const days = [...byDay.keys()].sort();
  const next = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  let peakDay = days[0];
  let longestStreak = 0;
  let run = 0;
  let previous = null;
  for (const day of days) {
    if (byDay.get(day) > byDay.get(peakDay)) peakDay = day;
    run = previous && next(previous) === day ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = day;
  }
  const last = days[days.length - 1];
  const current = last === today || next(last) === today ? run : 0;
  return { peakDay, peakWork: byDay.get(peakDay), currentStreak: current, longestStreak, activeDays: days.length };
}

export function billedRows(rows, openAiViaChatGpt) {
  return rows.map((row) => ({
    ...row, client: row.agent, agent: billingOf(row, openAiViaChatGpt),
    model: row.model?.replace(/ \((opencode-go|opencode|openai|anthropic)\)$/, '') || 'unknown-model',
  }));
}

export function modelScopeKey(row) {
  return JSON.stringify([row.agent, row.model]);
}

/**
 * Tokens that cost allowance: input + output + cache writes, plus totals a
 * source cannot split (Codex reports one undisclosed total per thread).
 * Cache reads are shown apart.
 */
export function workTokens(row) {
  return (Number(row.input_tokens) || 0) + (Number(row.output_tokens) || 0)
    + (Number(row.cache_write_tokens) || 0) + (Number(row.unknown_tokens) || 0);
}

/** Work tokens per date over every agent, rows without an hour included. */
export function dailyWork(rows) {
  const days = new Map();
  for (const row of rows) {
    if (!row.date) continue;
    days.set(row.date, (days.get(row.date) || 0) + workTokens(row));
  }
  return days;
}

export function inRange(rows, range) {
  if (!range) return rows;
  return rows.filter((row) => row.date >= range[0] && row.date <= range[1]);
}

/** What one row would cost by API, in USD, at prices per million tokens; null without a price.
 *  OpenCode reports reasoning apart from output; Codex and Claude include it. Totals a source
 *  cannot split have no price. */
export function apiCost(row, prices) {
  const price = prices?.[row.model];
  if (!price || Number(row.unknown_tokens) > 0) return null;
  const n = (field) => Number(row[field]) || 0;
  const output = n('output_tokens') + (row.source === 'opencode' ? n('reasoning_tokens') : 0);
  return (n('input_tokens') * price.input + output * price.output
    + n('cache_read_tokens') * price.cacheRead + n('cache_write_tokens') * price.cacheWrite) / 1e6;
}

/** Groups by `keyFn`, sorted by work tokens, then key. */
export function rankBy(rows, keyFn) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    const g = groups.get(key) || { key, user: row.user, project: row.project, work: 0, cacheRead: 0 };
    g.work += workTokens(row);
    if (row.inferred) g.inferredWork = (g.inferredWork ?? 0) + workTokens(row);
    g.cacheRead += Number(row.cache_read_tokens) || 0;
    if (Number.isFinite(row.apiUsd)) g.apiUsd = (g.apiUsd ?? 0) + row.apiUsd;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.work - a.work || String(a.key).localeCompare(String(b.key)));
}

/** The last `days` dates up to `today`, both inclusive. */
export function lastDaysRange(today, days) {
  return [new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10), today];
}

/**
 * Change of work tokens against the equally long stretch just before: 0.5 is 50 % more.
 * null when the history does not cover that stretch or nothing was used in it.
 */
export function periodChange(rows, range, firstDate) {
  if (!range || !firstDate) return null;
  const days = (Date.parse(range[1]) - Date.parse(range[0])) / 86_400_000 + 1;
  const before = lastDaysRange(lastDaysRange(range[0], 2)[0], days);
  if (firstDate > before[0]) return null;
  const sum = (r) => inRange(rows, r).reduce((total, row) => total + workTokens(row), 0);
  const previous = sum(before);
  return previous ? sum(range) / previous - 1 : null;
}

/** The projects that get a colour of their own: the largest over all history, so it never moves. */
export function topProjects(rows, count = 6) {
  return rankBy(rows.filter((row) => row.user), (row) => JSON.stringify([row.user, row.project]))
    .slice(0, count).map((group) => group.key);
}

/** `Web App › Atlas`; just the project when the repo has its name. */
export function projectName(row) {
  return row.repo && row.repo !== row.project ? `${row.project} › ${row.repo}` : row.project;
}

/** Agents, top 8 projects and models, and token totals per agent for the range. */
export function breakdown(rows, range) {
  const selected = inRange(rows, range);
  const totals = Object.fromEntries(RANGE_AGENTS.map((agent) => [agent, Object.fromEntries(RANGE_FIELDS.map((f) => [f, 0]))]));
  for (const row of selected) {
    if (!totals[row.agent]) continue;
    for (const field of RANGE_FIELDS) totals[row.agent][field] += Number(row[field]) || 0;
  }
  return {
    agents: rankBy(selected, (row) => row.agent),
    projects: rankBy(selected, projectName).slice(0, 8),
    models: rankBy(selected, (row) => `${row.agent} · ${row.model}`).slice(0, 8),
    totals,
  };
}
