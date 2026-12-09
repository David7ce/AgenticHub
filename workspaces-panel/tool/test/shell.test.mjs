// The shared Workspaces shell: copy parity and storage that may throw.
//
//   node --test workspaces-panel/tool/test/

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { renderPage } from '../pages/repos/repos.mjs';
import { renderCostsPage } from '../pages/usage/usage.mjs';
import { renderHomePage, summarizeHome } from '../pages/home/home.mjs';
import { renderRoadmapPage } from '../pages/roadmap/roadmap.mjs';
import { renderTeamPage } from '../pages/team/team.mjs';
import { SHARED_ASSETS, readShared, sharedAssets, sharedTags, writeSharedAssets } from '../pages/shared/document.mjs';

const shellSource = readFileSync(new URL('../pages/shared/shell.js', import.meta.url), 'utf8');

function loadShell(localStorage, navigator) {
  const context = navigator ? { localStorage, navigator } : { localStorage };
  vm.runInNewContext(`${shellSource}\nthis.SHELL_COPY = SHELL_COPY;`, context);
  return context;
}

test('shell_copy_parity', () => {
  const c = loadShell({ getItem: () => null, setItem: () => {} });
  assert.deepEqual(Object.keys(c.SHELL_COPY.es).sort(), Object.keys(c.SHELL_COPY.en).sort());
});

test('shell_defaults_to_spanish_and_reads_stored_language', () => {
  assert.equal(loadShell({ getItem: () => null, setItem: () => {} }).shellLang(), 'es');
  assert.equal(loadShell({ getItem: (k) => (k === 'lang' ? 'en' : null), setItem: () => {} }).shellLang(), 'en');
  assert.equal(loadShell({ getItem: () => 'fr', setItem: () => {} }).shellLang(), 'es');
});

test('shell_follows_the_browser_language_when_nothing_is_stored', () => {
  const empty = { getItem: () => null, setItem: () => {} };
  assert.equal(loadShell(empty, { language: 'en-GB' }).shellLang(), 'en');
  assert.equal(loadShell(empty, { language: 'de' }).shellLang(), 'en');
  assert.equal(loadShell(empty, { language: 'es-ES' }).shellLang(), 'es');
  assert.equal(loadShell({ getItem: () => 'es', setItem: () => {} }, { language: 'en-US' }).shellLang(), 'es');
});

test('shell_survives_throwing_storage', () => {
  const boom = () => { throw new Error('denied'); };
  const c = loadShell({ getItem: boom, setItem: boom });
  assert.equal(c.shellLang(), 'es');
  assert.doesNotThrow(() => c.writeStored('lang', 'en'));
  assert.equal(c.readStored('lang'), null);
});

const placeholders = ['<!--SHARED_CSS-->', '<!--SHARED_JS-->', '<!--SHELL-->'];

test('renderPage: shared shell with the Repos tab current', () => {
  const html = renderPage([], [], { root: 'D:\W', generatedAt: 'now', author: 'a@b', toolDir: 'D:\t' }, null);
  for (const p of placeholders) assert.ok(!html.includes(p), `${p} replaced`);
  assert.match(html, /<a id="tabRepos" href="index\.html" aria-current="page">/);
  assert.match(html, /<a id="tabIa" href="ai-usage\.html">/);
  assert.match(html, /<a id="tabRoadmap" href="roadmap\.html"[^>]*>/);
  for (const asset of ['tokens.css', 'base.css', 'shell.css', 'calendar.css']) {
    assert.match(html, new RegExp(`<link rel="stylesheet" href="shared/${asset.replace('.', '\\.')}\\?v=[0-9a-f]{10}">`));
  }
  for (const asset of ['shell.js', 'format.js', 'calendar.js']) {
    assert.match(html, new RegExp(`<script src="shared/${asset.replace('.', '\\.')}\\?v=[0-9a-f]{10}"></script>`));
  }
  assert.ok(!html.includes('/* tokens.css'), 'the palette is not inlined any more');
  assert.match(html, /<details class="card cal" id="calendar" open>\s*<summary><span data-cal="title">/);
  assert.ok(!html.includes('<!--CALENDAR-->'));
  assert.ok(!html.includes('<!--SHARED_CSS-->') && !html.includes('shared/style.css'));
});

test('renderCostsPage: shared shell with the IA tab current', () => {
  const html = renderCostsPage({ schemaVersion: 2, rows: [] });
  for (const p of placeholders) assert.ok(!html.includes(p), `${p} replaced`);
  assert.match(html, /<a id="tabIa" href="ai-usage\.html" aria-current="page">/);
  assert.match(html, /<a id="tabRepos" href="index\.html">/);
  const order = ['filters', 'room', 'usageCalendar', 'dailyCard', 'spenders', 'agentDetails'].map((id) => html.indexOf(`id="${id}"`));
  assert.ok(order[0] > 0);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'history, filters, total, quota, chart, breakdown, then the detail');
  assert.match(html, /<details class="card cal" id="usageCalendar" open>/, 'the calendar starts open');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
});

test('the calendar is only served to pages that show it', () => {
  const home = renderHomePage(summarizeHome({}));
  assert.ok(!home.includes('calendar.css') && !home.includes('calendar.js'), 'Inicio has no calendar');
  assert.match(home, /shared\/base\.css\?v=[0-9a-f]{10}/);
  assert.match(home, /shared\/format\.js\?v=[0-9a-f]{10}/);
  const repos = renderPage([], [], { root: 'D:\W', generatedAt: 'now', author: 'a@b', toolDir: 'D:\t' }, null);
  assert.match(repos, /shared\/calendar\.js\?v=[0-9a-f]{10}/);
});

test('the annual heatmap offers day, week and month only', () => {
  for (const name of ['repos', 'ia']) {
    const html = pages()[name];
    assert.ok(!html.includes('data-cal="weekStart"') && !html.includes('data-cal="calendar"'));
    assert.ok(!html.includes('data-cal="view"'));
    assert.match(html, /<option value="day"><\/option><option value="week"><\/option><option value="month"><\/option>/);
  }
});

test('the shared assets are written once, with a hash that follows their content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'projects-shared-'));
  try {
    // A retired asset and its folder must not survive a rebuild.
    mkdirSync(join(dir, 'shared', 'notes'), { recursive: true });
    writeFileSync(join(dir, 'shared', 'notes', 'old.css'), 'x');
    writeSharedAssets(dir);
    assert.ok(!existsSync(join(dir, 'shared', 'notes')), 'the retired folder is gone');
    for (const name of SHARED_ASSETS) {
      const written = readFileSync(join(dir, 'shared', name), 'utf8');
      assert.equal(written, readShared(name), `${name} byte for byte`);
    }
    const tags = sharedTags();
    assert.match(tags.css, /href="shared\/tokens\.css\?v=[0-9a-f]{10}"/);
    assert.match(tags.js, /src="shared\/shell\.js\?v=[0-9a-f]{10}"/);
    const changed = sharedTags({ assets: sharedAssets().map((a) => ({ ...a, hash: `${a.hash.slice(0, 9)}f` })) });
    assert.notEqual(changed.css, tags.css, 'a different hash changes the URL');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('compact header: no language label, icon-only theme button', () => {
  const c = loadShell({ getItem: () => null, setItem: () => {} });
  for (const lang of ['es', 'en']) {
    assert.ok(!('language' in c.SHELL_COPY[lang]), 'no "Idioma/Language" label');
    assert.equal(c.SHELL_COPY[lang].iconLight, '☀');
    assert.equal(c.SHELL_COPY[lang].iconDark, '☽');
  }
  const html = renderPage([], [], { root: 'D:\W', generatedAt: 'now', author: 'a@b', toolDir: 'D:\t' }, null);
  assert.ok(!html.includes('id="shellLanguage"'));
});

test('language_change_sticks_when_storage_is_blocked', () => {
  const boom = () => { throw new Error('denied'); };
  const c = loadShell({ getItem: boom, setItem: boom });
  c.rememberLang('en');
  assert.equal(c.shellLang(), 'en', 'the calendar reads shellLang(): it must follow the switch');
  c.rememberLang('es');
  assert.equal(c.shellLang(), 'es');
});

// --- Inicio tab, path base, skip link --------------------------------------
import { applyShell } from '../pages/shared/document.mjs';

const META = { root: 'D:\W', generatedAt: 'now', author: 'a@b', toolDir: 'D:\t' };
const pages = () => ({
  repos: renderPage([], [], META, null),
  ia: renderCostsPage({ schemaVersion: 2, rows: [] }),
  roadmap: renderRoadmapPage({}),
  team: renderTeamPage({ days: 30, roles: { available: false, lead: { model: 'opus', fallback: 'sonnet', effort: 'medium' }, helpers: [], workers: [] }, runs: {}, queue: { counts: { queued: 0, running: 0, review: 0, done: 0, blocked: 0, cancelled: 0 }, total: 0, waitingOwner: 0, escalated: 0, rows: [] }, tasksError: null }),
});

test('brand_links_home_with_an_icon_on_all_pages', () => {
  for (const [name, html] of Object.entries(pages())) {
    assert.match(html, /<a id="brandHome" class="brand" href="\.\.\/index\.html"[^>]*><svg class="brand-icon"[^>]*aria-hidden="true"/, name);
    assert.ok(!html.includes('id="tabHome"'), 'Home is the brand, not a tab');
  }
});

test('home_page_tabs_use_dist_prefix', () => {
  const html = applyShell('<!--SHELL-->', 'home', { base: 'dist/' });
  assert.match(html, /<a id="brandHome" class="brand" href="index\.html" aria-current="page"/);
  assert.match(html, /<a id="tabRepos" href="dist\/index\.html">/);
  assert.match(html, /<a id="tabIa" href="dist\/ai-usage\.html">/);
  assert.match(html, /<a id="tabRoadmap" href="dist\/roadmap\.html"[^>]*>/);
  assert.match(html, /<a id="tabTeam" href="dist\/team\.html">/);
});

test('exactly_one_aria_current_per_page', () => {
  for (const [name, html] of Object.entries(pages())) {
    const tabs = html.slice(html.indexOf('id="shellTabs"'), html.indexOf('</nav>', html.indexOf('id="shellTabs"')));
    assert.equal((tabs.match(/aria-current="page"/g) || []).length, 1, name);
  }
});

test('navigation transfers focus to the current tab without affecting modified clicks or section links', () => {
  const c = loadShell({});
  c.URL = URL;
  const handlers = new Map();
  const focuses = [];
  const tab = (id, href, current) => ({
    href, addEventListener: (_, fn) => handlers.set(id, fn),
    getAttribute: (name) => name === 'aria-current' && current ? 'page' : null,
    focus: ({ preventScroll }) => focuses.push([id, preventScroll]),
  });
  const root = 'file:///D:/Workspaces/AgenticHub/workspaces-panel/dist/';
  const urls = [];
  const go = { href: `${root}index.html`, hash: '', assign: (href) => urls.push(href) };
  const projects = tab('projects', `${root}index.html`, true);
  const usage = tab('ia', `${root}ai-usage.html`, false);
  c.initTabFocus([projects, usage], go, {});
  const click = { button: 0, preventDefault() { this.defaultPrevented = true; } };
  handlers.get('ia')({ ...click, ctrlKey: true });
  assert.equal(urls.length, 0);
  handlers.get('ia')(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(urls[0], `${root}ai-usage.html#ws-tab-focus`);
  const arrives = { href: urls[0], hash: '#ws-tab-focus' };
  const history = { replaceState: (_, __, href) => urls.push(href) };
  c.initTabFocus([tab('ia', `${root}ai-usage.html`, true)], arrives, history);
  assert.deepEqual(focuses, [['ia', true]]);
  assert.equal(urls.at(-1), `${root}ai-usage.html`);
  // The filter in the fragment survives the focus mark, both ways.
  const filtered = tab('ia', `${root}ai-usage.html#f=u:Ana`, false);
  c.initTabFocus([projects, filtered], go, {});
  handlers.get('ia')({ ...click, defaultPrevented: false });
  assert.equal(urls.at(-1), `${root}ai-usage.html#ws-tab-focus&f=u:Ana`);
  c.initTabFocus([tab('ia', urls.at(-1), true)], { href: urls.at(-1), hash: '#ws-tab-focus&f=u:Ana' }, history);
  assert.equal(focuses.length, 2);
  assert.equal(urls.at(-1), `${root}ai-usage.html#f=u:Ana`);
});

test('skip_link_targets_content_anchor', () => {
  for (const [name, html] of Object.entries(pages())) {
    assert.match(html, /<a class="skip" href="#content" id="skipLink">/, name);
    assert.match(html, /<span id="content" tabindex="-1"><\/span>/, name);
  }
});

test('shell_copy_names_the_four_tabs_and_the_skip_link', () => {
  const c = loadShell({ getItem: () => null, setItem: () => {} });
  assert.deepEqual([c.SHELL_COPY.en.tabRepos, c.SHELL_COPY.en.tabIa, c.SHELL_COPY.en.tabRoadmap, c.SHELL_COPY.en.tabTeam], ['Repositories', 'AI Usage', 'Roadmap', 'Team']);
  assert.deepEqual([c.SHELL_COPY.es.tabRepos, c.SHELL_COPY.es.tabIa, c.SHELL_COPY.es.tabRoadmap, c.SHELL_COPY.es.tabTeam], ['Repositorios', 'Uso de IA', 'Roadmap', 'Equipo']);
  assert.ok(c.SHELL_COPY.es.homeLabel && c.SHELL_COPY.en.homeLabel);
  assert.equal(c.SHELL_COPY.es.skip, 'Saltar al contenido');
  assert.equal(c.SHELL_COPY.en.skip, 'Skip to content');
  assert.ok(c.SHELL_COPY.es.pageHome && c.SHELL_COPY.en.pageHome);
});

test('shared_assets_follow_the_base_prefix', () => {
  const html = applyShell('<!--SHARED_CSS-->', 'home', { base: 'dist/' });
  assert.match(html, /href="dist\/shared\/tokens\.css\?v=[0-9a-f]{10}"/);
  assert.match(applyShell('<!--SHARED_CSS-->', 'ia'), /href="shared\/tokens\.css\?v=/);
});

test('every_page_carries_the_same_icon', () => {
  const all = { ...pages(), home: applyShell('<!--SHARED_CSS-->', 'home', { base: 'dist/' }) };
  for (const [name, html] of Object.entries(all)) {
    assert.equal((html.match(/<link rel="icon"/g) || []).length, 1, name);
  }
});

test('header follows the stored language', () => {
  const nodes = {};
  const element = () => ({ textContent: '', title: '', value: '', addEventListener() {}, setAttribute() {}, getAttribute: () => null });
  for (const id of ['shellTitle', 'brandText', 'brandHome', 'skipLink', 'tabRepos', 'tabIa', 'tabRoadmap', 'tabTeam', 'themeBtn', 'shellStamp', 'lang']) nodes[id] = element();
  const root = { lang: '', getAttribute: () => null, setAttribute() {} };
  const context = {
    localStorage: { getItem: (k) => (k === 'lang' ? 'en' : null), setItem() {} },
    document: { documentElement: root, title: '', getElementById: (id) => nodes[id] ?? null },
    matchMedia: () => ({ matches: false }),
  };
  vm.runInNewContext(`${shellSource}\nthis.initShell = initShell;`, context);
  context.initShell({ tab: 'repos' });
  assert.equal(nodes.tabRoadmap.textContent, 'Roadmap');
  assert.equal(nodes.tabTeam.textContent, 'Team');
  assert.equal(nodes.tabRepos.textContent, 'Repositories', 'tabs follow the stored English');
  assert.equal(root.lang, 'en');
});
