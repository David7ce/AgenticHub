// prices.mjs — public API prices from models.dev, only for the models the ledger names.
// They feed an estimate of what the same tokens would cost by API, never a bill.

const PRICES_URL = 'https://models.dev/api.json';
const rate = (n) => (Number.isFinite(n) && n >= 0 ? n : null);

/** `name (provider)` names its provider; Claude Code names none. Zen is `opencode` there. */
function reference({ agent, model }) {
  const match = /^(.+) \(([^()]+)\)$/.exec(model ?? '');
  if (match) return [match[2], match[1]];
  return agent === 'claude' ? ['anthropic', model] : null;
}

/** USD per million tokens by ledger model name. Base tier: a bucket does not keep context sizes. */
export function modelPrices(payload, rows) {
  return Object.fromEntries(rows.flatMap((row) => {
    const [provider, id] = reference(row) ?? [];
    const cost = payload?.[provider]?.models?.[id]?.cost;
    const input = rate(cost?.input);
    const output = rate(cost?.output);
    if (input === null || output === null) return [];
    return [[row.model, { input, output, cacheRead: rate(cost.cache_read) ?? input, cacheWrite: rate(cost.cache_write) ?? input }]];
  }));
}

/** One download of the whole catalog; nothing about this machine is sent. null when it fails. */
export async function readModelPrices(rows, request = fetch) {
  try {
    const res = await request(PRICES_URL, { credentials: 'omit', signal: AbortSignal.timeout(15000) });
    return res.ok ? { measuredAt: new Date().toISOString(), models: modelPrices(await res.json(), rows) } : null;
  } catch { return null; }
}
