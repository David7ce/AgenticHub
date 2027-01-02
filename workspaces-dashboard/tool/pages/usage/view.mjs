// view.mjs — what the AI usage page needs beyond the rows: quota room and freshness.
import { joinExcluded, subscriptionHistory } from '../../usage/ledger.mjs';
import { roomRows } from '../../usage/limits.mjs';
import { estimateGoLocal } from '../../usage/subscription.mjs';

/** What the page needs from the server side: room left per plan window and data freshness. */
export function buildCostsView(ledger, now = new Date()) {
  const room = roomRows(ledger?.limits, now);
  const goModels = ledger?.limits?.subscription?.goModels ?? [];
  return {
    dataAt: ledger?.generatedAt ?? null,
    limitsAt: ledger?.limits?.measuredAt ?? null,
    noLimits: !ledger?.limits,
    limitsError: ledger?.limits?.error ?? null,
    goModels,
    apiPrices: ledger?.limits?.subscription?.apiPrices ?? null,
    goLocal: estimateGoLocal(subscriptionHistory(joinExcluded(ledger)), goModels, now),
    openAiViaChatGpt: ledger?.limits?.subscription?.openAiViaChatGpt === true,
    codexAccount: ledger?.limits?.subscription?.codexAccount ?? null,
    native: {
      codex: ledger?.limits?.native?.codex ?? null,
      opencode: ledger?.limits?.native?.opencode ?? null,
      claude: ledger?.limits?.subscription?.claude ?? null,
    },
    detectedPlans: {
      codex: ledger?.limits?.codex?.plan ?? null,
    },
    configuredPlans: {
      opencode: ledger?.limits?.goPlan ?? null,
      claude: ledger?.limits?.claude?.plan ?? null,
    },
    room,
  };
}
