// build.mjs — inventory data and publication of the four offline pages.
//
// Data is embedded; ordered classic scripts and styles are linked local assets.

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildCostsView } from '../usage/view.mjs';
import { subscriptionHistory } from '../usage/ledger.mjs';
import { summarizeUsage } from '../usage/report.mjs';
import { buildCatalog, makeIdentify, repoIdentity } from '../core/identity.mjs';
import { USERS } from '../core/local.mjs';
import { DIST_DIR } from '../core/paths.mjs';
import { CLAUDE_LIVE_PATH, claudeLiveScript, readClaudeUsage } from '../usage/subscription.mjs';
import { OWNER_ICONS, PROJECT_ICONS } from './repos/icons.mjs';
import { INDEX_ROOT_HTML, renderHomePage, summarizeHome } from './home/home.mjs';
import { NOTES_HTML, readNotes, renderNotesPage } from './notes/notes.mjs';
import { FILTER_ASSETS, readPageAsset, renderDocument, writeSharedAssets } from './shared/document.mjs';

export { SHARED_ASSETS, writeSharedAssets } from './shared/document.mjs';
export { NOTES_HTML } from './notes/notes.mjs';
export { INDEX_ROOT_HTML } from './home/home.mjs';

// Classic scripts load in this order, sharing the page data and helpers.
export const CLIENT_SCRIPTS = ['i18n.js', 'common.js', 'repos.js', 'main.js'];
export const REPOS_JSON = join(DIST_DIR, 'repos.json');
export const INDEX_HTML = join(DIST_DIR, 'index.html');
export const COSTS_HTML = join(DIST_DIR, 'ai-usage.html');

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
    page: [...FILTER_ASSETS, 'usage/usage.css', 'usage/rules.js', 'usage/usage.js'],
    data: {
      CATALOG: catalog,
      LEDGER: { generatedAt: ledger.generatedAt, rows },
      VIEW: buildCostsView(ledger, now),
    },
  });
}

/** Write the offline inventory, token report, notes and the Inicio page after rendering all outputs. */
export function writeSite(rows, days, meta, ledger = null, activity = null) {
  const data = ledger ?? { schemaVersion: 2, generatedAt: null, sources: {}, rows: [] };
  const identify = makeIdentify(rows, meta.root, USERS);
  const usageRows = subscriptionHistory(data).map((row) => ({ ...row, ...identify(row.project) }));
  const catalog = buildCatalog([...rows.map(repoIdentity), ...usageRows]);
  const html = renderPage(rows, days, meta, activity, catalog);
  const costsHtml = renderCostsPage(data, new Date(), { catalog, rows: usageRows });
  const notes = readNotes();
  const notesHtml = renderNotesPage({ notes, generatedAt: meta.generatedAt });
  const homeHtml = renderHomePage(summarizeHome({
    rows,
    usageRows,
    catalog,
    usageSummary: summarizeUsage(data),
    limits: data.limits ?? null,
    view: buildCostsView(data),
    notes,
    generatedAt: meta.generatedAt,
    // `2026-11-24 14:24 UTC` -> ISO, so the page can tell when it is stale.
    generatedAtIso: String(meta.generatedAt ?? '').replace(' UTC', ':00Z').replace(' ', 'T'),
  }));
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
  writeFileSync(NOTES_HTML, notesHtml);
  writeFileSync(INDEX_ROOT_HTML, homeHtml);
}
