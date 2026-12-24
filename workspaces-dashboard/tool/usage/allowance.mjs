// Estimate of the OpenCode Go allowance left. Run as a script, prints it as JSON;
// limits.mjs spawns it so that collecting limits stays synchronous.
//
// The result may also carry `codex: { source, summary }` with the plan windows of a
// Codex account; limits.mjs and the panel still understand it. Nothing reads it now
// (the reader is at tag `antes-de-quitar-codex`).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

export function readAllowance({ days = 30, stats = opencodeStats } = {}) {
  const models = (stats(days)?.models ?? [])
    .filter((entry) => entry.model?.providerID === 'opencode-go')
    .map((entry) => ({ model: entry.model.id, ...(estimateGo(entry) ?? {}) }));
  return { opencode: { models } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(`${JSON.stringify(readAllowance())}\n`);
}
