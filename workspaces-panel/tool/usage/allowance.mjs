// What each subscription says is left: Codex plan windows (asked to the account) and an
// estimate of the OpenCode Go allowance. Run as a script, prints both as JSON; limits.mjs
// spawns it so that collecting limits stays synchronous.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECTS_DIR } from '../core/paths.mjs';

// On Windows the child is a shell wrapper whose own children survive child.kill().
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else child.kill();
}

/** Where the last Codex reading is kept (git-ignored). */
export const CODEX_CACHE = join(PROJECTS_DIR, 'logs', 'codex-limits.json');

export function windowLabel(mins) {
  if (!Number.isFinite(mins) || mins <= 0) return 'window';
  if (mins === 10080) return 'weekly';
  if (mins % 1440 === 0) return `${mins / 1440}d`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins}min`;
}

const windowOf = (slot, w) => (w && Number.isFinite(w.usedPercent)
  ? {
    slot,
    label: windowLabel(w.windowDurationMins),
    usedPercent: w.usedPercent,
    windowMins: w.windowDurationMins ?? null,
    resetsAt: Number.isFinite(w.resetsAt) ? new Date(w.resetsAt * 1000).toISOString() : null,
  }
  : null);

/** The `result` of account/rateLimits/read -> what the hub keeps (no account id, no credits detail). */
export function summarizeLimits(result) {
  const snap = result?.rateLimits ?? null;
  if (!snap) return null;
  const windows = [windowOf('primary', snap.primary), windowOf('secondary', snap.secondary)].filter(Boolean);
  return {
    plan: snap.planType ?? null,
    windows,
    reached: snap.rateLimitReachedType ?? null,
    ordinaryUsageAllowed: result.ordinaryUsageAllowed ?? null,
    credits: snap.credits ? { has: !!snap.credits.hasCredits, unlimited: !!snap.credits.unlimited } : null,
  };
}

export function readLimitsCache(path) {
  try {
    const cache = JSON.parse(readFileSync(path, 'utf8'));
    return cache && Array.isArray(cache.windows) && cache.measuredAt ? cache : null;
  } catch {
    return null;
  }
}

export function writeLimitsCache(path, summary, now = new Date()) {
  mkdirSync(dirname(path), { recursive: true });
  const cache = { measuredAt: now.toISOString(), ...summary };
  writeFileSync(path, `${JSON.stringify(cache, null, 2)}\n`);
  return cache;
}

/**
 * Asks a live `codex app-server`. Resolves { ok:true, summary } or { ok:false, error }; never throws and
 * always kills the server it started.
 */
export function queryCodexLimits({ command = 'codex', timeoutMs = 30_000, spawnImpl = spawn } = {}) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let timer;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (child && child.exitCode == null && child.signalCode == null) {
          if (child.pid != null) killTree(child);
          else child.kill?.(); // injectable in-memory fixture
        }
      } catch { /* already gone */ }
      resolve(value);
    };
    timer = setTimeout(() => finish({ ok: false, error: `no answer from codex app-server in ${timeoutMs} ms` }), timeoutMs);
    try {
      child = spawnImpl(command, ['app-server'], { shell: process.platform === 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (error) {
      return finish({ ok: false, error: error.message });
    }
    child.on('error', (error) => finish({ ok: false, error: error.message }));
    child.on('exit', () => finish({ ok: false, error: 'codex app-server exited before answering' }));
    const waiting = new Map();
    let id = 0;
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        try {
          const msg = JSON.parse(line);
          if (msg.id != null && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
        } catch { /* a banner line */ }
      }
    });
    const rpc = (method, params) => new Promise((ok) => {
      const n = ++id;
      waiting.set(n, ok);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    });
    (async () => {
      const init = await rpc('initialize', { clientInfo: { name: 'workspaces-panel', version: '1' }, capabilities: {} });
      if (init.error) return finish({ ok: false, error: init.error.message });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'initialized' })}\n`);
      const reply = await rpc('account/rateLimits/read', { excludeResetCreditDetails: true });
      if (reply.error) return finish({ ok: false, error: reply.error.message });
      const summary = summarizeLimits(reply.result);
      return finish(summary ? { ok: true, summary } : { ok: false, error: 'the answer had no rate limits' });
    })().catch((error) => finish({ ok: false, error: error.message }));
  });
}

// OpenCode Go is flat-rate: its own stats report cost 0 for `opencode-go/*`
// models, so the only local way to see how much of the monthly allowance is
// spent is to price the tokens against the published table. Prices are per 1M
// tokens, off-peak for DeepSeek, and the limit is that model's monthly
// allowance on the Go plan. Update from https://opencode.ai/docs/go/.
const GO_PRICES = {
  'deepseek-v4.1-flash': { input: 0.15, output: 0.6, cache: 0.003, limit: 100 },
  'mimo-v2.6-flash': { input: 0.14, output: 0.28, cache: 0.0028, limit: 60 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cache: 0.01, limit: 15 },
  'gpt-6-luna': { input: 0.1, output: 0.5, cache: 0.01, limit: 15 },
  'gemini-4-argon': { input: 2.0, output: 10.0, cache: 0.1, limit: 30 },
  'iceman-contributor-free': { input: 0, output: 0, cache: 0, limit: null },
};

// OpenCode runs natively on Windows since 2026-11-09. The old `wsl.exe -e
// opencode` reach-in outlived the migration and reported 'unavailable' while
// the CLI itself worked; cmd resolves the opencode.cmd shim.
export function opencodeStatsCommand({
  bin = process.env.OPENCODE_BIN || 'opencode',
  days = 30,
  platform = process.platform,
  comspec = process.env.ComSpec || 'cmd.exe',
} = {}) {
  const args = ['stats', '--days', String(days), '--cost', '--models', '--json'];
  if (platform === 'win32') {
    return { command: comspec, args: ['/d', '/s', '/c', `"${bin}" ${args.join(' ')}`] };
  }
  return { command: bin, args };
}

function opencodeStats(days) {
  const { command, args } = opencodeStatsCommand({ days });
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    ...(process.platform === 'win32' ? { windowsVerbatimArguments: true } : {}),
  });
  if (result.status !== 0 || !result.stdout) return null;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return null;
  }
}

export function estimateGo(entry) {
  const price = GO_PRICES[entry.model?.id];
  if (!price) return null;
  const tokens = entry.tokens ?? {};
  const million = 1_000_000;
  const cost =
    ((tokens.input ?? 0) / million) * price.input +
    ((tokens.output ?? 0) / million) * price.output +
    ((tokens.cache?.read ?? 0) / million) * price.cache;
  return { cost, limit: price.limit, pct: cost / price.limit };
}

// A live Codex reading, cached; if the account does not answer, the last cached one.
export async function codexUsage({ path = CODEX_CACHE, query = queryCodexLimits, now = new Date() } = {}) {
  const result = await query();
  if (result.ok) return { source: 'live', summary: writeLimitsCache(path, result.summary, now), error: null };
  const cached = readLimitsCache(path);
  return { source: cached ? 'cache' : null, summary: cached, error: result.error };
}

export async function readAllowance({ days = 30, stats = opencodeStats, codex = codexUsage } = {}) {
  const models = (stats(days)?.models ?? [])
    .filter((entry) => entry.model?.providerID === 'opencode-go')
    .map((entry) => ({ model: entry.model.id, ...(estimateGo(entry) ?? {}) }));
  return { opencode: { models }, codex: await codex() };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${JSON.stringify(await readAllowance())}\n`);
}
