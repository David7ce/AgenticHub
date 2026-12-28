// build.mjs — renders every page and publishes dist/.
//
// Each page lives in its own folder (home, repos, usage, roadmap) with its
// template, styles, scripts and render function; this module only gathers the
// shared data, calls each page and writes the results.

import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { readCalendar, renderCalendarPage } from './agenda/agenda.mjs';
import { buildCostsView } from './usage/view.mjs';
import { subscriptionHistory } from '../usage/ledger.mjs';
import { buildCatalog, makeIdentify, repoIdentity } from '../core/identity.mjs';
import { PROJECTS, USERS, HIDDEN_AGENTS } from '../core/local.mjs';
import { DIST_DIR } from '../core/paths.mjs';
import { CLAUDE_LIVE_PATH, claudeLiveScript, readClaudeUsage } from '../usage/subscription.mjs';
import { visibleRows } from '../usage/rules.mjs';
import { INDEX_ROOT_HTML, renderHomePage, summarizeHome } from './home/home.mjs';
import { renderPage } from './repos/repos.mjs';
import { renderRoadmapPage } from './roadmap/roadmap.mjs';
import { readPinList } from '../repos/projects.mjs';
import { readNotes } from './shared/notes.mjs';
import { writeSharedAssets } from './shared/document.mjs';
import { renderCostsPage } from './usage/usage.mjs';

export const CALENDAR_HTML = join(DIST_DIR, 'calendar.html');
export const REPOS_JSON = join(DIST_DIR, 'repos.json');
export const INDEX_HTML = join(DIST_DIR, 'index.html');
export const COSTS_HTML = join(DIST_DIR, 'ai-usage.html');
export const ROADMAP_HTML = join(DIST_DIR, 'roadmap.html');

/** The only pages `dist/` may hold; anything else `.html` there is retired. */
const PAGE_HTML = new Set(['index.html', 'ai-usage.html', 'roadmap.html', 'calendar.html']);

/** Write the offline inventory, token report, roadmap and the Inicio page after rendering all outputs. */
export function writeSite(rows, days, meta, ledger = null, activity = null, remoteRows = []) {
  const data = ledger ?? { schemaVersion: 2, generatedAt: null, sources: {}, rows: [] };
  const identify = makeIdentify(rows, meta.root, USERS, PROJECTS);
  const history = subscriptionHistory(data);
  const usageRows = visibleRows(history, HIDDEN_AGENTS, data.limits?.subscription?.openAiViaChatGpt === true)
    .map((row) => ({ ...row, ...identify(row.project) }));
  const catalog = buildCatalog([...rows.map(repoIdentity), ...usageRows]);
  // Only the table lists what is not cloned here: repos.json, Inicio and the usage stay local.
  const listed = [...rows, ...remoteRows];
  const offered = buildCatalog([...rows, ...remoteRows.filter((r) => !r.fork && !r.hidden)].map(repoIdentity)
    .concat(usageRows));
  const html = renderPage(listed, [...days, ...remoteRows.map((r) => r.days ?? {})], { ...meta, pinList: readPinList() }, activity, offered);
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
  const calendarHtml = renderCalendarPage({ ics: readCalendar(), generatedAt: meta.generatedAt });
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
  writeFileSync(CALENDAR_HTML, calendarHtml);
  writeFileSync(INDEX_ROOT_HTML, homeHtml);
  // A page retired from the build must not survive in an older dist/ clone.
  for (const entry of readdirSync(DIST_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html') && !PAGE_HTML.has(entry.name)) {
      rmSync(join(DIST_DIR, entry.name));
    }
  }
}
