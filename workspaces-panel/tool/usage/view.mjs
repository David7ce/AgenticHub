// view.mjs — what the AI usage page needs beyond the rows: quota room and freshness.
import { joinExcluded, subscriptionHistory } from './ledger.mjs';
import { roomRows } from './limits.mjs';
import { workTokens } from './rules.mjs';
import { estimateGoLocal } from './subscription.mjs';

const STALE_MS = 6 * 3_600_000;

const AGENTS = ['claude', 'codex', 'opencode'];

/** What the page needs from the server side: room left per plan window and data freshness. */
export function buildCostsView(ledger, now = new Date()) {
  const generated = Date.parse(ledger?.generatedAt ?? '');
  const room = roomRows(ledger?.limits, now);
  const goModels = ledger?.limits?.subscription?.goModels ?? [];
  const codexRows = (ledger?.rows ?? []).filter((r) => r.agent === 'codex' && r.source === 'codex');
  const codexDays = codexRows.map((r) => r.date).filter(Boolean).sort();
  const codexModels = new Map();
  for (const row of codexRows) codexModels.set(row.model, (codexModels.get(row.model) ?? 0) + workTokens(row));
  return {
    now: now.toISOString(),
    dataAt: ledger?.generatedAt ?? null,
    limitsAt: ledger?.limits?.measuredAt ?? null,
    stale: !Number.isFinite(generated) || now.getTime() - generated > STALE_MS,
    noLimits: !ledger?.limits,
    limitsError: ledger?.limits?.error ?? null,
    goModels,
    goLocal: estimateGoLocal(subscriptionHistory(joinExcluded(ledger)), goModels, now),
    openAiViaChatGpt: ledger?.limits?.subscription?.openAiViaChatGpt === true,
    codexAccount: ledger?.limits?.subscription?.codexAccount ?? null,
    codexLocal: codexDays.length ? {
      tokens: codexRows.reduce((sum, row) => sum + workTokens(row), 0),
      first: codexDays[0], last: codexDays.at(-1), sessions: ledger?.sources?.codex?.records ?? null,
      models: [...codexModels].sort((a, b) => b[1] - a[1]),
    } : null,
    hasSubscriptions: Boolean(ledger?.limits?.subscription),
    detectedPlans: {
      codex: ledger?.limits?.codex?.plan ?? null,
    },
    configuredPlans: {
      opencode: ledger?.limits?.goPlan ?? null,
      claude: ledger?.limits?.claude?.plan ?? null,
    },
    room,
    agents: AGENTS,
  };
}
