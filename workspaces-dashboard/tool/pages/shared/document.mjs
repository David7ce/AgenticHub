// document.mjs — the Workspaces shell and the assets every page reuses.
//
// The shell markup, the palette, the page frame, the calendar and the shared
// helpers are one source; the build writes them once under `dist/shared/` and the
// pages link them, so they are not repeated in three files. A content hash in the
// query string keeps a rebuild from being served from a stale cache.
//
// Two groups: what every page needs (tokens, base, shell, numbers), and what only
// a page with a calendar needs (calendar.css/js). The calendar is added when the
// template has the `<!--CALENDAR-->` placeholder.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const SHARED_DIR = new URL('./', import.meta.url);
export const readShared = (name) => readFileSync(new URL(name, SHARED_DIR), 'utf8');

/** Written to `dist/shared/` and linked from every page. */
export const SHARED_STYLES = ['tokens.css', 'base.css', 'shell.css'];
export const SHARED_SCRIPTS = ['systems.js', 'shell.js', 'format.js'];
/** Only for pages that render the year calendar. */
export const CALENDAR_STYLES = ['calendar.css'];
export const CALENDAR_SCRIPTS = ['calendar.js'];
/** The Users and Projects filters; filter-state.js is generated from its module. */
export const FILTER_ASSETS = ['filter.css', 'filter-state.js', 'filter.js'];
// systems.js is generated from its module, like filter-state.js, so it is listed with PAGE_ASSETS.
export const SHARED_ASSETS = [...SHARED_STYLES, ...SHARED_SCRIPTS.filter((name) => name !== 'systems.js'), ...CALENDAR_STYLES, ...CALENDAR_SCRIPTS,
  'filter.css', 'filter.js'];
export const ASSETS_DIRNAME = 'shared';

/**
 * Assets that belong to one page (its own CSS/JS), still served from dist/shared/ as
 * hashed files instead of being inlined. They live next to the page sources.
 */
export const PAGE_ASSETS = [
  'agenda/agenda.css', 'agenda/expand.js', 'agenda/holidays.js', 'agenda/sky.js', 'agenda/places.js', 'agenda/icons.js', 'agenda/copy.js', 'agenda/agenda.js',
  'home/home.css', 'home/home.js',
  'repos/repos.css', 'repos/i18n.js', 'repos/common.js', 'repos/repos.js', 'repos/main.js',
  'roadmap/roadmap.css', 'roadmap/roadmap.js',
  'usage/usage.css', 'usage/rules.js', 'usage/copy.js', 'usage/chart.js', 'usage/usage.js',
  'filter-state.js', 'systems.js',
  ...readdirSync(new URL('../agenda/flags/', import.meta.url)).filter((name) => name.endsWith('.svg')).map((name) => `agenda/flags/${name}`),
];
const PAGE_URL = new URL('../', import.meta.url);
export const readPageAsset = (name) => readFileSync(new URL(name, PAGE_URL), 'utf8');

/** A dependency-free module as a classic script: pages opened from disk cannot import. */
export function toClassicScript(source) {
  if (/^import /m.test(source)) throw new Error('A page module cannot import other modules');
  return source.replace(/^export /gm, '');
}

const GENERATED_NOTE = (from) => `// Generated from ${from} by the build; do not edit.\n`;

/** Modules served to the browser: the build and the pages run the same source. */
const AGENDA_MODULES = ['expand', 'holidays', 'sky'];
const GENERATED = {
  ...Object.fromEntries(AGENDA_MODULES.map((name) => [`agenda/${name}.js`,
    () => GENERATED_NOTE(`agenda/${name}.mjs`) + toClassicScript(readPageAsset(`agenda/${name}.mjs`))])),
  'systems.js': () => GENERATED_NOTE('shared/systems.mjs') + toClassicScript(readPageAsset('shared/systems.mjs')),
  'filter-state.js': () => GENERATED_NOTE('shared/filter-state.mjs') + toClassicScript(readPageAsset('shared/filter-state.mjs')),
  'usage/rules.js': () => GENERATED_NOTE('usage/rules.mjs') + toClassicScript(readPageAsset('../usage/rules.mjs')),
};

function assetSource(name) {
  if (GENERATED[name]) return GENERATED[name]();
  return PAGE_ASSETS.includes(name) ? readPageAsset(name) : readShared(name);
}

/** Every shared and page asset, as `{ name, content, hash }`. */
export const sharedAssets = () => [...SHARED_ASSETS, ...PAGE_ASSETS].map((name) => {
  const content = assetSource(name);
  return { name, content, hash: createHash('sha256').update(content).digest('hex').slice(0, 10) };
});

/** Write `dist/shared/` (or another build directory). */
export function writeSharedAssets(distDir) {
  const dir = join(distDir, ASSETS_DIRNAME);
  mkdirSync(dir, { recursive: true });
  const assets = sharedAssets();
  // Leftovers of earlier builds go; the `*-live.js` readings are written by others.
  const expected = new Set(assets.map((asset) => asset.name));
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith('-live.js')) continue;
    const path = join(entry.parentPath, entry.name);
    if (!expected.has(relative(dir, path).split(sep).join('/'))) rmSync(path);
  }
  for (const asset of assets) {
    const target = join(dir, asset.name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, asset.content);
  }
  // A retired asset leaves its folder empty; drop empty folders bottom-up.
  const folders = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort((a, b) => b.length - a.length);
  for (const folder of folders) {
    try { rmdirSync(folder); } catch { /* not empty or already gone */ }
  }
  return dir;
}

const FAVICON = '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 100 100%27%3E%3Crect width=%27100%27 height=%27100%27 rx=%2722%27 fill=%27%232563eb%27/%3E%3Cpath d=%27M26 62 42 38l14 18 8-11 10 17%27 fill=%27none%27 stroke=%27%23fff%27 stroke-width=%277%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E">';

/** `<link>` and `<script>` tags for the shared assets, hashed for cache busting. */
export function sharedTags({ calendar = true, assets = sharedAssets(), base = '', page = [] } = {}) {
  const styles = [...(calendar ? [...SHARED_STYLES, ...CALENDAR_STYLES] : SHARED_STYLES), ...page.filter((n) => n.endsWith('.css'))];
  const scripts = [...(calendar ? [...SHARED_SCRIPTS, ...CALENDAR_SCRIPTS] : SHARED_SCRIPTS), ...page.filter((n) => n.endsWith('.js'))];
  const url = (name) => {
    const asset = assets.find((a) => a.name === name);
    return `${base}${ASSETS_DIRNAME}/${name}?v=${asset?.hash ?? '0'}`;
  };
  return {
    css: [FAVICON, ...styles.map((name) => `<link rel="stylesheet" href="${url(name)}">`)].join('\n'),
    js: scripts.map((name) => `<script src="${url(name)}"></script>`).join('\n'),
  };
}

/**
 * Fill the shell placeholders of a page template: `<!--SHARED_CSS-->`,
 * `<!--SHARED_JS-->`, `<!--SHELL-->` and `<!--CALENDAR-->`.
 *
 * `tab` marks the current tab ('home' | 'repos' | 'ia' | 'roadmap' | 'calendar'). Options:
 *   page     this page's own assets (PAGE_ASSETS names), linked after the shared ones;
 *   base     path from the page to dist/ ('' inside dist/, 'dist/' from the root);
 *   stamp    text under the title, when the page ships it rendered (Inicio).
 *
 * Roadmap is a generated page, like Repos and IA, but its Markdown source stays
 * `working/ROADMAP.md`: the page is rebuilt from it and is never the file to edit.
 */
export function applyShell(html, tab, { stamp = '', base = '', page = [] } = {}) {
  const header = readShared('shell.html')
    .replaceAll('{{BASE}}', base)
    // The calendar system, on the tabs that draw a calendar.
    .replace('<!--CALSYS-->', ['calendar', 'repos', 'ia'].includes(tab)
      ? '<label class="shell-row"><span id="calLabel">Calendario</span><select id="calSystem" class="shell-tool"></select></label>' : '')
    .replace('{{HOME_HREF}}', base ? 'index.html' : '../index.html')
    .replace('{{ROADMAP_HREF}}', `${base}roadmap.html`)
    .replace('{{HOME_CURRENT}}', tab === 'home' ? ' aria-current="page"' : '')
    .replace('{{CALENDAR_CURRENT}}', tab === 'calendar' ? ' aria-current="page"' : '')
    .replace('{{REPOS_CURRENT}}', tab === 'repos' ? ' aria-current="page"' : '')
    .replace('{{IA_CURRENT}}', tab === 'ia' ? ' aria-current="page"' : '')
    .replace('{{ROADMAP_CURRENT}}', tab === 'roadmap' ? ' aria-current="page"' : '')
    .replace('{{STAMP}}', () => String(stamp).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  // The page asks for the calendar by carrying its placeholder.
  const tags = sharedTags({ calendar: html.includes('<!--CALENDAR-->'), base, page });
  return html
    .replace('<!--SHARED_CSS-->', () => tags.css)
    .replace('<!--SHARED_JS-->', () => tags.js)
    .replace('<!--CALENDAR-->', () => readShared('calendar.html').trimEnd())
    .replace('<!--SHELL-->', () => header.trimEnd());
}

/** One assembly path for all offline pages: shell, data, assets and content slots. */
export function renderDocument(template, tab, { data = {}, slots = {}, ...options } = {}) {
  // Títulos de pestaña del navegador: cortos, para que quepan muchas
  const titles = { home: 'Workspaces', repos: 'Repos', ia: 'Uso IA', roadmap: 'Road', calendar: 'Cal' };
  const script = Object.entries(data).map(([name, value]) => {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`Invalid page data name: ${name}`);
    return `const ${name} = ${JSON.stringify(value).replace(/</g, '\\u003c')};`;
  }).join('\n');
  // Validate data and ordered classic scripts together, including lexical collisions.
  const sources = (options.page ?? []).filter((name) => name.endsWith('.js'))
    .map(assetSource);
  try { new Function([script, ...sources].join('\n')); }
  catch (error) { throw new Error(`${tab} page script does not parse: ${error.message}`); }
  let html = template.replace('<!--PAGE_DATA-->', () => script ? `<script>\n${script}\n</script>` : '')
    .replace('{{PAGE_TITLE}}', () => titles[tab]);
  for (const [marker, content] of Object.entries(slots)) html = html.replace(marker, () => content);
  return applyShell(html, tab, options);
}

/** `vscode://file/…` for a file or folder; VS Code registers that scheme. */
export function vscodeHref(path) {
  return `vscode://file/${encodeURI(String(path).replace(/\\/g, '/'))}`;
}
