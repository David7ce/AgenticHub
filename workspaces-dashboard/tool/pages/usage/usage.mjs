// usage.mjs — the AI Usage page (dist/ai-usage.html).

import { HIDDEN_AGENTS } from '../../core/local.mjs';
import { subscriptionHistory } from '../../usage/ledger.mjs';
import { FILTER_ASSETS, readPageAsset, renderDocument } from '../shared/document.mjs';
import { buildCostsView } from './view.mjs';

export function renderCostsPage(ledger, now = new Date(), { catalog = [], rows = subscriptionHistory(ledger) } = {}) {
  return renderDocument(readPageAsset('usage/usage.html'), 'ia', {
    page: [...FILTER_ASSETS, 'usage/usage.css', 'usage/rules.js', 'usage/copy.js', 'usage/chart.js', 'usage/usage.js'],
    data: {
      CATALOG: catalog,
      LEDGER: { generatedAt: ledger.generatedAt, rows },
      VIEW: { ...buildCostsView(ledger, now), hiddenAgents: [...HIDDEN_AGENTS] },
    },
  });
}
