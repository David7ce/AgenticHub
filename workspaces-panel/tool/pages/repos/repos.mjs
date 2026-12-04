// repos.mjs — the Repositories page (dist/index.html).

import { FILTER_ASSETS, readPageAsset, renderDocument } from '../shared/document.mjs';
import { OWNER_ICONS, PROJECT_ICONS } from './icons.mjs';

// Classic scripts load in this order, sharing the page data and helpers.
export const CLIENT_SCRIPTS = ['i18n.js', 'common.js', 'repos.js', 'main.js'];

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
