// roadmap.js — filters and copy for the generated Roadmap page. The page body is
// rendered at build time from working/ROADMAP.md; this script never edits or
// re-parses it. It only hides cards that do not match, and switches labels.

const ROADMAP_COPY = {
  es: {
    kicker: 'Markdown como fuente única', updatedLabel: 'Actualizado', builtLabel: 'Vista generada',
    sourceNote: 'Edita working/ROADMAP.md: agentes y dueño leen y escriben ese Markdown. Esta página se regenera con refresh y no se edita.',
    refreshHint: 'regenera esta vista; el Markdown no cambia.',
    edit: 'Editar en VS Code', openRaw: 'Ver Markdown', openFolder: 'Abrir carpeta', openRepo: 'VS Code', openGitHub: 'GitHub',
    statProjects: 'Proyectos abiertos', statOwner: 'Esperan al dueño', statBlocked: 'Bloqueados', statNext: 'Con siguiente paso',
    badgeOwner: 'Dueño', badgeBlocked: 'Bloqueado', searchLabel: 'Buscar en el roadmap', searchPlaceholder: 'Buscar proyecto, estado o texto…',
    onlyOwner: 'Solo dueño', clear: 'Limpiar', all: 'Todas', noPriority: 'Sin prioridad', legend: 'Leyenda y raíces',
    noResults: 'Ningún proyecto coincide con el filtro.', noProjects: 'No hay proyectos abiertos en ROADMAP.md.',
    showing: 'Mostrando {shown} de {total}', generated: 'Generado',
  },
  en: {
    kicker: 'Markdown is the single source', updatedLabel: 'Updated', builtLabel: 'Generated view',
    sourceNote: 'Edit working/ROADMAP.md: agents and the owner read and write that Markdown. This page is rebuilt by refresh and is never edited.',
    refreshHint: 'rebuilds this view; the Markdown is untouched.',
    edit: 'Edit in VS Code', openRaw: 'View Markdown', openFolder: 'Open folder', openRepo: 'VS Code', openGitHub: 'GitHub',
    statProjects: 'Open projects', statOwner: 'Waiting on the owner', statBlocked: 'Blocked', statNext: 'With a next step',
    badgeOwner: 'Owner', badgeBlocked: 'Blocked', searchLabel: 'Search the roadmap', searchPlaceholder: 'Search project, state or text…',
    onlyOwner: 'Owner only', clear: 'Clear', all: 'All', noPriority: 'No priority', legend: 'Legend and roots',
    noResults: 'No project matches the filter.', noProjects: 'There are no open projects in ROADMAP.md.',
    showing: 'Showing {shown} of {total}', generated: 'Generated',
  },
};

(() => {
  const $ = (id) => document.getElementById(id);
  const copy = () => ROADMAP_COPY[shellLang()];
  const fold = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const search = $('rmSearch');
  const owner = $('rmOwner');
  const showing = $('rmShowing');
  const empty = $('rmEmpty');
  const groups = [...document.querySelectorAll('.rm-group')].filter((group) => group.querySelector('[data-project]'));
  const projects = [...document.querySelectorAll('[data-project]')];
  const navLinks = [...document.querySelectorAll('.rm-nav a')];
  let priority = 'all';

  function paintCopy() {
    const t = copy();
    document.querySelectorAll('[data-k]').forEach((el) => {
      const text = t[el.dataset.k];
      if (text) el.textContent = text;
    });
    document.querySelectorAll('[data-k-placeholder]').forEach((el) => {
      const text = t[el.dataset.kPlaceholder];
      if (text) el.placeholder = text;
    });
  }

  function apply() {
    const t = copy();
    const query = fold(search.value);
    const ownerOnly = owner.checked;
    let visible = 0;
    for (const project of projects) {
      const matchQuery = !query || project.dataset.search.includes(query);
      const matchPriority = priority === 'all' || project.dataset.priority === priority;
      const matchOwner = !ownerOnly || project.dataset.owner === 'true';
      const show = matchQuery && matchPriority && matchOwner;
      project.hidden = !show;
      if (show) visible += 1;
    }
    groups.forEach((group) => {
      const count = [...group.querySelectorAll('[data-project]')].filter((project) => !project.hidden).length;
      const badge = group.querySelector('[data-group-count]');
      if (badge) badge.textContent = String(count);
      group.hidden = count === 0;
      const link = navLinks.find((item) => item.getAttribute('href') === `#${group.id}`);
      if (link) {
        link.hidden = count === 0;
        const navCount = link.querySelector('[data-nav-count]');
        if (navCount) navCount.textContent = String(count);
      }
    });
    showing.textContent = t.showing.replace('{shown}', String(visible)).replace('{total}', String(ROADMAP_META.total));
    empty.hidden = visible > 0 || ROADMAP_META.total === 0;
    if (ROADMAP_META.total === 0) empty.textContent = t.noProjects;
  }

  function setPriority(value) {
    priority = value;
    document.querySelectorAll('.rm-chip').forEach((chip) => {
      chip.setAttribute('aria-pressed', String(chip.dataset.priority === value));
    });
    apply();
  }

  function clearFilters() {
    search.value = '';
    owner.checked = false;
    setPriority('all');
  }

  document.querySelectorAll('.rm-chip').forEach((chip) => chip.addEventListener('click', () => setPriority(chip.dataset.priority)));
  search.addEventListener('input', apply);
  owner.addEventListener('change', apply);
  $('rmClear').addEventListener('click', clearFilters);
  document.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '') || event.target?.isContentEditable;
    if (event.key === '/' && !typing) {
      event.preventDefault();
      search.focus();
    } else if (event.key === 'Escape' && !typing) {
      clearFilters();
    } else if (event.key === 'Escape') {
      clearFilters();
      search.blur();
    }
  });

  initShell({
    tab: 'roadmap',
    stamp: () => `${copy().generated}: ${ROADMAP_META.generatedAt || '—'}`,
    onLang: () => { paintCopy(); apply(); },
  });
  paintCopy();
  setPriority('all');
  apply();
})();
