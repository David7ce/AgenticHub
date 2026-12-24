// home.mjs — workspaces-dashboard/index.html: the glance page, the "Inicio" tab of the panel.
//
// Built together with the other pages from data the build already has (repo rows,
// the token ledger, the working notes), so it never needs its own refresh. It sits
// at the root of workspaces-dashboard/, so its links reach the other pages through `dist/`.
// Folders and published projects are not here on purpose: Repos lists them.

import { join } from 'node:path';

import { buildCostsView } from '../usage/view.mjs';
import { repoIdentity } from '../../core/identity.mjs';
import { PROJECTS_DIR } from '../../core/paths.mjs';
import { billingOf, quotaEstimate, quotaPeriod, quotaWindow, workTokens } from '../../usage/rules.mjs';
import { WORKING_DIR } from '../shared/notes.mjs';
import { parseRoadmapPage } from '../roadmap/roadmap.mjs';
import { FILTER_ASSETS, readPageAsset, renderDocument, vscodeHref } from '../shared/document.mjs';

export const INDEX_ROOT_HTML = join(PROJECTS_DIR, 'index.html');

const DAY_MS = 86400_000;

/** Opens the notes folder (three `.md` files) in VS Code from the offline page. */
export function notesEditorHref(dir = WORKING_DIR) {
  return vscodeHref(dir);
}

/**
 * One row per current subscription: its quota reading or estimate, and its work tokens per
 * project (last seven days and in total) so the page can recount them for the filters.
 */
function subscriptions(rows, limits, now, view) {
  // Readings need the full plan shape; a partial `limits` still leaves the tokens.
  if (!view) try { view = buildCostsView({ rows, limits }, now); } catch { /* no readings */ }
  const since = new Date(now.getTime() - 6 * DAY_MS).toISOString().slice(0, 10);
  const groups = new Map();
  for (const row of rows) {
    if (!row.date) continue;
    const agent = billingOf(row, view?.openAiViaChatGpt);
    const { user = '', project = '' } = row;
    const key = JSON.stringify([agent, user, project]);
    const group = groups.get(key) ?? { agent, user, project, week: 0, total: 0 };
    group.total += workTokens(row);
    if (row.date >= since) group.week += workTokens(row);
    groups.set(key, group);
  }
  const configuredGo = view?.configuredPlans?.opencode ?? limits?.goPlan ?? null;
  // The glance shows the subscriptions the owner watches; Codex is not one of them.
  const plans = {
    claude: view?.configuredPlans?.claude ?? limits?.claude?.plan ?? null,
    opencode: configuredGo === 'zen' ? null : configuredGo,
    zen: null,
  };
  return Object.entries(plans).map(([agent, plan]) => {
    const by = [...groups.values()].filter((g) => g.agent === agent).map(({ agent: _, ...group }) => group);
    const period = quotaPeriod(agent);
    return { agent, plan, period, by, window: quotaWindow(view?.room, agent, period), estimate: quotaEstimate(view, agent, period, plan) };
  }).filter((item) => item.plan || item.by.some((group) => group.week > 0));
}

/**
 * The numbers of the glance, from what the build holds.
 * Every field degrades to 0 / null / [] when its source is empty.
 */
export function summarizeHome({ rows = [], usageRows = [], limits = null, view = null, catalog = [], notes = [], generatedAt = null, generatedAtIso = null, now = new Date() } = {}) {
  const repos = {
    total: rows.length,
    dirty: rows.filter((r) => r.dirty).length,
    ahead: rows.filter((r) => Number(r.ahead) > 0).length,
    noRemote: rows.filter((r) => !r.remote).length,
  };

  // What the filters recount in the page. Reference clones are nobody's work.
  const repoRows = rows.filter((r) => r.project !== 'Git Clone').map((r) => ({
    ...repoIdentity(r), dirty: r.dirty > 0, ahead: Number(r.ahead) > 0, noRemote: !r.remote,
  }));

  const usage = subscriptions(usageRows, limits, now, view);

  const roadmapText = notes.find((n) => n.id === 'roadmap')?.markdown ?? '';
  const model = parseRoadmapPage(roadmapText);
  const ordered = model.groups.filter((group) => !group.archived).flatMap((group) => group.projects);
  const roadmap = {
    open: model.stats.projects,
    owner: model.stats.owner,
    blocked: model.stats.blocked,
    projects: ordered.map((project) => ({
      name: project.name, priority: project.priority, owner: project.owner, slug: project.id,
    })),
  };

  return { repos, repoRows, usage, roadmap, catalog, generatedAt, generatedAtIso };
}

/** The page, ready to write at workspaces-dashboard/index.html. */
export function renderHomePage(summary) {
  return renderDocument(readPageAsset('home/home.html'), 'home', {
    base: 'dist/', stamp: summary.generatedAt ?? '', page: [...FILTER_ASSETS, 'home/home.css', 'usage/rules.js', 'home/home.js'],
    data: { CATALOG: summary.catalog, HOME: { ...summary, catalog: undefined } },
    slots: { '<!--NOTES_EDITOR-->': notesEditorHref() },
  });
}
