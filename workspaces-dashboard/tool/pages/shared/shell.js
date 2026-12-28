// shell.js — the Workspaces header shared by Inicio, Repos and IA: tabs, language, theme.
// Every page keeps language and theme under the same storage keys, so the choice
// carries across tabs. Storage may be unavailable on file:// — never fatal.

const SHELL_COPY = {
  es: {
    settings: 'Ajustes', langLabel: 'Idioma', calLabel: 'Calendario', themeLabel: 'Tema', gregorian: 'Gregoriano', islamic: 'Islámico', hebrew: 'Hebreo', persian: 'Persa',
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, inicio', tabRepos: 'Repositorios', tabIa: 'Uso de IA', tabRoadmap: 'Roadmap', tabCalendar: 'Calendario', skip: 'Saltar al contenido',
    tabRoadmapTitle: 'Abre la vista del roadmap generada desde ROADMAP.md',
    toLight: 'Cambiar a tema claro', toDark: 'Cambiar a tema oscuro', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Inicio', pageRepos: 'Workspaces Dashboard · Repositorios', pageIa: 'Workspaces Dashboard · Uso de IA',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendario',
  },
  en: {
    settings: 'Settings', langLabel: 'Language', calLabel: 'Calendar', themeLabel: 'Theme', gregorian: 'Gregorian', islamic: 'Islamic', hebrew: 'Hebrew', persian: 'Persian',
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, home', tabRepos: 'Repositories', tabIa: 'AI Usage', tabRoadmap: 'Roadmap', tabCalendar: 'Calendar', skip: 'Skip to content',
    tabRoadmapTitle: 'Opens the roadmap view generated from ROADMAP.md',
    toLight: 'Switch to light theme', toDark: 'Switch to dark theme', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Home', pageRepos: 'Workspaces Dashboard · Repositories', pageIa: 'Workspaces Dashboard · AI Usage',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendar',
  },
  pt: {
    settings: 'Definições', langLabel: 'Idioma', calLabel: 'Calendário', themeLabel: 'Tema', gregorian: 'Gregoriano', islamic: 'Islâmico', hebrew: 'Hebraico', persian: 'Persa',
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, início', tabRepos: 'Repositórios', tabIa: 'Uso de IA', tabRoadmap: 'Roadmap', tabCalendar: 'Calendário', skip: 'Saltar para o conteúdo',
    tabRoadmapTitle: 'Abre a vista do roadmap gerada a partir de ROADMAP.md',
    toLight: 'Mudar para o tema claro', toDark: 'Mudar para o tema escuro', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Início', pageRepos: 'Workspaces Dashboard · Repositórios', pageIa: 'Workspaces Dashboard · Uso de IA',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendário',
  },
  fr: {
    settings: 'Réglages', langLabel: 'Langue', calLabel: 'Calendrier', themeLabel: 'Thème', gregorian: 'Grégorien', islamic: 'Islamique', hebrew: 'Hébraïque', persian: 'Persan',
    title: 'Workspaces Dashboard', homeLabel: 'Workspaces Dashboard, accueil', tabRepos: 'Dépôts', tabIa: 'Usage de l’IA', tabRoadmap: 'Roadmap', tabCalendar: 'Calendrier', skip: 'Aller au contenu',
    tabRoadmapTitle: 'Ouvre la vue de la roadmap générée à partir de ROADMAP.md',
    toLight: 'Passer au thème clair', toDark: 'Passer au thème sombre', iconLight: '☀', iconDark: '☽',
    pageHome: 'Workspaces Dashboard · Accueil', pageRepos: 'Workspaces Dashboard · Dépôts', pageIa: 'Workspaces Dashboard · Usage de l’IA',
    pageRoadmap: 'Workspaces Dashboard · Roadmap', pageCalendar: 'Workspaces Dashboard · Calendrier',
  },
};

function readStored(key) { try { return localStorage.getItem(key); } catch { return null; } }
function writeStored(key, value) { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } }

// The language chosen on this page load; storage alone is not enough because it
// can be blocked, and every part of the page (calendar included) asks shellLang().
let chosenLang = null;

const LANGS = ['es', 'en', 'pt', 'fr'];

/** The current language: this page's choice, else the stored one, else the browser's (English for one not offered; Spanish if unknown). */
function browserLang() {
  try {
    const tag = String(navigator.language || '').toLowerCase().split('-')[0];
    if (!tag) return 'es';
    return LANGS.includes(tag) ? tag : 'en';
  } catch { return 'es'; }
}

function shellLang() {
  if (chosenLang) return chosenLang;
  const saved = readStored('lang');
  return LANGS.includes(saved) ? saved : browserLang();
}

let chosenSystem = null;

/** The calendar system chosen in the menu (systems.js): Gregorian unless another one is. */
function shellSystem() {
  const saved = chosenSystem ?? readStored('calendarSystem');
  return typeof SYSTEMS !== 'undefined' && SYSTEMS[saved] ? saved : 'gregorian';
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
  const calEl = byId('calSystem');
  const menu = byId('settings');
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
    for (const [id, key] of [['langLabel', 'langLabel'], ['calLabel', 'calLabel'], ['themeLabel', 'themeLabel']]) {
      if (byId(id)) byId(id).textContent = copy[key];
    }
    if (byId('settingsBtn')) {
      byId('settingsBtn').title = copy.settings;
      byId('settingsBtn').setAttribute('aria-label', copy.settings);
    }
    if (calEl) {
      calEl.replaceChildren(...Object.keys(SYSTEMS).map((key) => Object.assign(document.createElement('option'), { value: key, textContent: copy[key] })));
      calEl.value = shellSystem();
    }
    if (stamp) byId('shellStamp').textContent = stamp();
  }

  themeBtn.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    writeStored('theme', next);
    paint();
  });
  if (calEl) {
    calEl.addEventListener('change', () => {
      chosenSystem = calEl.value;
      writeStored('calendarSystem', chosenSystem);
      if (onLang) onLang(lang); // pages redraw the same way as for a language change
      paint();
    });
  }
  // The menu closes on Escape and on a click elsewhere.
  if (menu) {
    document.addEventListener('click', (event) => { if (!menu.contains(event.target)) menu.open = false; });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') menu.open = false; });
  }
  if (langEl) {
    langEl.addEventListener('change', () => {
      lang = LANGS.includes(langEl.value) ? langEl.value : 'es';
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
