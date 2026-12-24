// Native client usage snapshots. These are comparisons, never ledger rows.
// Codex receives only account-wide aggregates; OpenCode exposes local stats.
import { spawn, spawnSync } from 'node:child_process';

const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const amount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value ? value : null;

/** Drop account identifiers, thread details and everything except supported aggregates. */
export function normalizeCodexActivity(payload, now = new Date()) {
  if (!payload || typeof payload !== 'object' || !payload.summary || typeof payload.summary !== 'object') return null;
  const fields = ['lifetimeTokens', 'peakDailyTokens', 'longestRunningTurnSec', 'currentStreakDays', 'longestStreakDays'];
  const summary = Object.fromEntries(fields.flatMap((key) => count(payload.summary[key]) === null ? [] : [[key, payload.summary[key]]]));
  const byDay = new Map();
  if (Array.isArray(payload.dailyUsageBuckets)) for (const bucket of payload.dailyUsageBuckets) {
    const day = date(bucket?.startDate);
    const tokens = count(bucket?.tokens);
    if (day && tokens !== null) byDay.set(day, tokens);
  }
  const daily = [...byDay].sort(([a], [b]) => a.localeCompare(b)).slice(-400)
    .map(([day, tokens]) => ({ date: day, tokens }));
  if (!Object.keys(summary).length && !daily.length) return null;
  return { measuredAt: now.toISOString(), source: 'account/usage/read', summary, daily };
}

/** Non-interactive equivalent of Codex account /usage. No transcript or credentials are retained. */
export function queryCodexActivity({ spawnImpl = spawn, timeoutMs = 12_000, now = new Date(),
  platform = process.platform, comspec = process.env.ComSpec || 'cmd.exe' } = {}) {
  return new Promise((resolve) => {
    let child, timer, buffer = '', settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child?.kill(); } catch { /* already exited */ }
      resolve(value);
    };
    timer = setTimeout(() => finish(null), timeoutMs);
    try {
      const windows = platform === 'win32';
      // A fixed cmd invocation supports both codex.exe and the npm codex.cmd shim.
      child = spawnImpl(windows ? comspec : 'codex',
        windows ? ['/d', '/s', '/c', '"codex" app-server'] : ['app-server'], {
          windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
          ...(windows ? { windowsVerbatimArguments: true } : {}),
        });
      child.on('error', () => finish(null));
      child.stdin.on('error', () => finish(null));
      child.on('exit', () => finish(null));
      child.stdout.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.length > 2_000_000) return finish(null);
        let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, index);
          buffer = buffer.slice(index + 1);
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message.id === 1) {
            if (message.error) return finish(null);
            child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'initialized' })}\n`);
            child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'account/usage/read', params: {} })}\n`);
          } else if (message.id === 2) {
            return finish(message.error ? null : normalizeCodexActivity(message.result, now));
          }
        }
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
        params: { clientInfo: { name: 'workspaces-dashboard', version: '1' }, capabilities: { experimentalApi: true } } })}\n`);
    } catch { finish(null); }
  });
}

/** OpenCode's own reported 30-day local totals. Not account quota or an invoice. */
export function normalizeOpenCodeStats(payload, now = new Date()) {
  if (!payload || typeof payload !== 'object') return null;
  const from = amount(payload.range?.from), to = amount(payload.range?.to);
  if (from === null || to === null || from > to || !Number.isFinite(new Date(from).getTime()) || !Number.isFinite(new Date(to).getTime())) return null;
  const tokens = payload.tokens ?? {};
  const snapshot = {
    measuredAt: now.toISOString(), source: 'opencode stats --days 30 --cost --models --json',
    from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    sessions: count(payload.sessions), steps: count(payload.steps), reportedCost: amount(payload.cost),
    tokens: { input: count(tokens.input), output: count(tokens.output), reasoning: count(tokens.reasoning),
      cacheRead: count(tokens.cache?.read), cacheWrite: count(tokens.cache?.write) },
  };
  return snapshot;
}

export function readOpenCodeStats({ run = spawnSync, platform = process.platform, now = new Date() } = {}) {
  const args = ['stats', '--days', '30', '--cost', '--models', '--json'];
  const windows = platform === 'win32';
  try {
    const result = run(windows ? (process.env.ComSpec || 'cmd.exe') : 'opencode',
      windows ? ['/d', '/s', '/c', `"opencode" ${args.join(' ')}`] : args,
      { encoding: 'utf8', timeout: 15_000, windowsHide: true, ...(windows ? { windowsVerbatimArguments: true } : {}) });
    if (result.status !== 0 || !result.stdout) return null;
    return normalizeOpenCodeStats(JSON.parse(result.stdout), now);
  } catch { return null; }
}

/** Keep prior snapshots only with their original time and an explicit cached marker. */
export function nativeSnapshots({ codex = null, opencode = null, previous = {} } = {}) {
  const choose = (current, old) => current ? { ...current, freshness: 'live' }
    : old ? { ...old, freshness: 'cached' } : null;
  return { codex: choose(codex, previous?.codex), opencode: choose(opencode, previous?.opencode) };
}
