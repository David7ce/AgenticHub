// shell.js — the Workspaces header shared by Inicio, Repos and IA: tabs, language, theme.
// Every page keeps language and theme under the same storage keys, so the choice
// carries across tabs. Storage may be unavailable on file:// — never fatal.

const SHELL_COPY = {
  es: {
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, inicio', tabRepos: 'Repositorios', tabIa: 'Uso de IA', tabRoadmap: 'Roadmap', tabCalendar: 'Calendario', skip: 'Saltar al contenido',
    tabRoadmapTitle: 'Abre la vista del roadmap generada desde ROADMAP.md',
    toLight: 'Cambiar a tema claro', toDark: 'Cambiar a tema oscuro', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Inicio', pageRepos: 'Workspaces Dashboard · Repositorios', pageIa: 'Workspaces Dashboard · Uso de IA',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendario',
  },
  en: {
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, home', tabRepos: 'Repositories', tabIa: 'AI Usage', tabRoadmap: 'Roadmap', tabCalendar: 'Calendar', skip: 'Skip to content',
    tabRoadmapTitle: 'Opens the roadmap view generated from ROADMAP.md',
    toLight: 'Switch to light theme', toDark: 'Switch to dark theme', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Home', pageRepos: 'Workspaces Dashboard · Repositories', pageIa: 'Workspaces Dashboard · AI Usage',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendar',
  },
};

function readStored(key) { try { return localStorage.getItem(key); } catch { return null; } }
function writeStored(key, value) { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } }

// The language chosen on this page load; storage alone is not enough because it
// can be blocked, and every part of the page (calendar included) asks shellLang().
let chosenLang = null;

/** The current language: this page's choice, else the stored one, else the browser's (Spanish or English; Spanish if unknown). */
function browserLang() {
  try {
    const tag = String(navigator.language || '').toLowerCase();
    return tag && !tag.startsWith('es') ? 'en' : 'es';
  } catch { return 'es'; }
}

function shellLang() {
  if (chosenLang) return chosenLang;
  const saved = readStored('lang');
  return saved === 'en' || saved === 'es' ? saved : browserLang();
}

function rememberLang(lang) {
  chosenLang = lang;
  writeStored('lang', lang);
}

/** A fragment carries focus between offline pages without relying on cross-file storage. */
function initTabFocus(links, location = globalThis.location, history = globalThis.history) {
  if (!location) return;
  const marker = '#ws-tab-focus';
  const current = links.find((link) => link.getAttribute('aria-current') === 'page');
  for (const link of links) {
    link.addEventListener('click', (event) => {
      if (link === current || event.defaultPrevented || event.button !== 0
          || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = new URL(link.href, location.href);
      const filter = target.hash.slice(1);
      target.hash = filter ? `${marker}&${filter}` : marker;
      event.preventDefault();
      location.assign(target.href);
    });
  }
  if (current && (location.hash === marker || location.hash.startsWith(`${marker}&`))) {
    current.focus({ preventScroll: true });
    try {
      const clean = new URL(location.href);
      clean.hash = location.hash.slice(marker.length + 1);
      history.replaceState(history.state, '', clean.href);
    } catch { /* navigation focus still works if history is restricted */ }
  }
}

/** Put the filter (`f=…`) on the links to the other panel pages; raw note files stay plain. */
function setFilterLinks(fragment) {
  for (const link of document.querySelectorAll('.tabs a, #brandHome, a.tile, a.more')) {
    const href = link.getAttribute('href');
    if (/\.md$/i.test(href.split('#')[0])) continue;
    const own = href.split('#')[1] ?? '';
    if (!own || own.startsWith('f=')) link.setAttribute('href', `${href.split('#')[0]}#${fragment}`);
  }
}

/**
 * Wire the header. `stamp()` returns the line under the title and is optional
 * (Inicio ships it already rendered); `onLang(lang)` re-renders the page after a
 * language change. Roadmap is a generated page; its Markdown source stays the
 * file agents and the owner edit.
 */
function initShell({ tab, stamp, onLang }) {
  const root = document.documentElement;
  const byId = (id) => document.getElementById(id);
  const themeBtn = byId('themeBtn');
  const langEl = byId('lang');
  let lang = shellLang();

  const savedTheme = readStored('theme');
  if (savedTheme === 'light' || savedTheme === 'dark') root.setAttribute('data-theme', savedTheme);
  const effectiveTheme = () => root.getAttribute('data-theme')
    || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function paint() {
    const copy = SHELL_COPY[lang];
    // A page without the selector has Spanish content: the document stays Spanish.
    root.lang = langEl ? lang : 'es';
    document.title = tab === 'ia' ? copy.pageIa : tab === 'home' ? copy.pageHome : tab === 'roadmap' ? copy.pageRoadmap : tab === 'calendar' ? copy.pageCalendar : copy.pageRepos;
    byId('brandText').textContent = copy.title;
    byId('brandHome').setAttribute('aria-label', copy.homeLabel);
    byId('skipLink').textContent = copy.skip;
    byId('tabCalendar').textContent = copy.tabCalendar;
    byId('tabRepos').textContent = copy.tabRepos;
    byId('tabIa').textContent = copy.tabIa;
    byId('tabRoadmap').textContent = copy.tabRoadmap;
    byId('tabRoadmap').title = copy.tabRoadmapTitle;
    // Icon only: the action is in the tooltip and the accessible name.
    const dark = effectiveTheme() === 'dark';
    themeBtn.textContent = dark ? copy.iconLight : copy.iconDark;
    themeBtn.title = dark ? copy.toLight : copy.toDark;
    themeBtn.setAttribute('aria-label', themeBtn.title);
    if (langEl) langEl.value = lang;
    if (stamp) byId('shellStamp').textContent = stamp();
  }

  themeBtn.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    writeStored('theme', next);
    paint();
  });
  if (langEl) {
    langEl.addEventListener('change', () => {
      lang = langEl.value === 'en' ? 'en' : 'es';
      rememberLang(lang);
      if (onLang) onLang(lang);
      paint();
    });
  }
  paint();
  // Pages without filters (Inicio) still pass them on.
  const filter = (globalThis.location?.hash ?? '').slice(1).split('&').find((part) => part.startsWith('f='));
  if (filter) setFilterLinks(filter);
  initTabFocus(['tabCalendar', 'tabRepos', 'tabRoadmap', 'tabIa'].map(byId).filter(Boolean));
  return { paint };
}

/** A stored UTC stamp in the reader's own time zone, which the browser knows. */
function localTime(stamp, timeZone) {
  const at = new Date(String(stamp ?? '').replace(' UTC', 'Z').replace(' ', 'T'));
  if (Number.isNaN(at.getTime())) return stamp || '—';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(at);
}
