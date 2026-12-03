// build.mjs — inventory data and publication of the offline pages.
//
// Data is embedded; ordered classic scripts and styles are linked local assets.
// The working notes stay Markdown: this build reads them to summarise Inicio and
// to render the read-only Roadmap page from ROADMAP.md.

import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildCostsView } from '../usage/view.mjs';
import { subscriptionHistory } from '../usage/ledger.mjs';
import { buildCatalog, makeIdentify, repoIdentity } from '../core/identity.mjs';
import { PROJECTS, USERS, HIDDEN_AGENTS } from '../core/local.mjs';
import { DIST_DIR } from '../core/paths.mjs';
import { CLAUDE_LIVE_PATH, claudeLiveScript, readClaudeUsage } from '../usage/subscription.mjs';
import { visibleRows } from '../usage/rules.mjs';
import { OWNER_ICONS, PROJECT_ICONS } from './repos/icons.mjs';
import { INDEX_ROOT_HTML, renderHomePage, summarizeHome } from './home/home.mjs';
import { readNotes } from './notes.mjs';
import { renderRoadmapPage } from './roadmap/roadmap.mjs';
import { FILTER_ASSETS, readPageAsset, renderDocument, writeSharedAssets } from './shared/document.mjs';

export { SHARED_ASSETS, writeSharedAssets } from './shared/document.mjs';
export { INDEX_ROOT_HTML } from './home/home.mjs';
export { renderRoadmapPage } from './roadmap/roadmap.mjs';

// Classic scripts load in this order, sharing the page data and helpers.
export const CLIENT_SCRIPTS = ['i18n.js', 'common.js', 'repos.js', 'main.js'];
export const REPOS_JSON = join(DIST_DIR, 'repos.json');
export const INDEX_HTML = join(DIST_DIR, 'index.html');
export const COSTS_HTML = join(DIST_DIR, 'ai-usage.html');
export const ROADMAP_HTML = join(DIST_DIR, 'roadmap.html');

/** The only pages `dist/` may hold; anything else `.html` there is retired. */
const PAGE_HTML = new Set(['index.html', 'ai-usage.html', 'roadmap.html']);

/**
 * @param rows  repos.json rows
 * @param days  author's commits per day, `days[i]` for `rows[i]`
 * @param meta  { root, generatedAt, author, toolDir }
 * @param activity  `{ accounts: [{ name, days }], ai: [{ provider, days }] }` for the year summary
 */
export function renderPage(rows, days, meta, activity = null, catalog = []) {
  const data = {
    ...meta,
    activity,
    toolDir: String(meta.toolDir).replace(/\\/g, '/'),
    ownerIcons: OWNER_ICONS,
    projectIcons: PROJECT_ICONS,
    repos: rows.map((row, i) => ({ ...row, days: days[i] ?? {} })),
  };
  return renderDocument(readPageAsset('repos/repos.html'), 'repos', {
    page: [...FILTER_ASSETS, 'repos/repos.css', ...CLIENT_SCRIPTS.map((name) => `repos/${name}`)],
    data: { CATALOG: catalog, DATA: data },
  });
}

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

/** Write the offline inventory, token report, roadmap and the Inicio page after rendering all outputs. */
export function writeSite(rows, days, meta, ledger = null, activity = null) {
  const data = ledger ?? { schemaVersion: 2, generatedAt: null, sources: {}, rows: [] };
  const identify = makeIdentify(rows, meta.root, USERS, PROJECTS);
  const history = subscriptionHistory(data);
  const usageRows = visibleRows(history, HIDDEN_AGENTS, data.limits?.subscription?.openAiViaChatGpt === true)
    .map((row) => ({ ...row, ...identify(row.project) }));
  const catalog = buildCatalog([...rows.map(repoIdentity), ...usageRows]);
  const html = renderPage(rows, days, meta, activity, catalog);
  const costsHtml = renderCostsPage(data, new Date(), { catalog, rows: usageRows });
  const notes = readNotes();
  const homeHtml = renderHomePage(summarizeHome({
    rows,
    usageRows,
    catalog,
    limits: data.limits ?? null,
    view: buildCostsView(data),
    notes,
    generatedAt: meta.generatedAt,
    // `2026-11-24 14:24 UTC` -> ISO, so the page can tell when it is stale.
    generatedAtIso: String(meta.generatedAt ?? '').replace(' UTC', ':00Z').replace(' ', 'T'),
  }));
  const roadmapHtml = renderRoadmapPage({ notes, rows, root: meta.root, generatedAt: meta.generatedAt });
  mkdirSync(DIST_DIR, { recursive: true });
  writeSharedAssets(DIST_DIR);
  // Don't overwrite a newer reading produced by an active Claude status line.
  try { writeFileSync(CLAUDE_LIVE_PATH, claudeLiveScript(readClaudeUsage()), { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  // Already-open pages can pick up freshly rebuilt quota readings without reloading.
  const quotaPath = join(DIST_DIR, 'shared', 'account-usage-live.js');
  const quotaTemp = `${quotaPath}.${process.pid}.tmp`;
  const quota = {
    generatedAt: data.limits?.measuredAt ?? null,
    native: data.limits?.native ?? null,
    rows: buildCostsView(data).room.filter((r) => r.agent !== 'claude'
      && ['measured', 'manual'].includes(r.source) && ['week', 'month'].includes(r.label)),
  };
  try {
    writeFileSync(quotaTemp, `window.acceptAccountUsage?.(${JSON.stringify(quota).replace(/</g, '\\u003c')});\n`);
    renameSync(quotaTemp, quotaPath);
  } finally { rmSync(quotaTemp, { force: true }); }
  writeFileSync(REPOS_JSON, `${JSON.stringify(rows, null, 2)}\n`);
  writeFileSync(INDEX_HTML, html);
  writeFileSync(COSTS_HTML, costsHtml);
  writeFileSync(ROADMAP_HTML, roadmapHtml);
  writeFileSync(INDEX_ROOT_HTML, homeHtml);
  // A page retired from the build must not survive in an older dist/ clone.
  for (const entry of readdirSync(DIST_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html') && !PAGE_HTML.has(entry.name)) {
      rmSync(join(DIST_DIR, entry.name));
    }
  }
}
