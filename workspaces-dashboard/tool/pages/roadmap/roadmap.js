// roadmap.js — filters and copy for the generated Roadmap page. The page body is
// rendered at build time from working/ROADMAP.md; this script never edits or
// re-parses it. It only hides cards that do not match, and switches labels.

const ROADMAP_COPY = {
  es: {
    kicker: 'Markdown como fuente única', updatedLabel: 'Actualizado', builtLabel: 'Vista generada',
    sourceNote: 'Edita working/ROADMAP.md: agentes y dueño leen y escriben ese Markdown. Esta página se regenera con refresh y no se edita.',
    refreshHint: 'regenera esta vista; el Markdown no cambia.',
    edit: 'Editar en VS Code', openRepo: 'VS Code', openGitHub: 'GitHub',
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
    edit: 'Edit in VS Code', openRepo: 'VS Code', openGitHub: 'GitHub',
    statProjects: 'Open projects', statOwner: 'Waiting on the owner', statBlocked: 'Blocked', statNext: 'With a next step',
    badgeOwner: 'Owner', badgeBlocked: 'Blocked', searchLabel: 'Search the roadmap', searchPlaceholder: 'Search project, state or text…',
    onlyOwner: 'Owner only', clear: 'Clear', all: 'All', noPriority: 'No priority', legend: 'Legend and roots',
    noResults: 'No project matches the filter.', noProjects: 'There are no open projects in ROADMAP.md.',
    showing: 'Showing {shown} of {total}', generated: 'Generated',
  },
  pt: {
    kicker: 'Markdown como fonte única', updatedLabel: 'Atualizado', builtLabel: 'Vista gerada',
    sourceNote: 'Edita working/ROADMAP.md: os agentes e o dono leem e escrevem esse Markdown. Esta página é regenerada com refresh e não se edita.',
    refreshHint: 'regenera esta vista; o Markdown não muda.',
    edit: 'Editar no VS Code', openRepo: 'VS Code', openGitHub: 'GitHub',
    statProjects: 'Projetos abertos', statOwner: 'À espera do dono', statBlocked: 'Bloqueados', statNext: 'Com próximo passo',
    badgeOwner: 'Dono', badgeBlocked: 'Bloqueado', searchLabel: 'Procurar no roadmap', searchPlaceholder: 'Procurar projeto, estado ou texto…',
    onlyOwner: 'Só dono', clear: 'Limpar', all: 'Todas', noPriority: 'Sem prioridade', legend: 'Legenda e raízes',
    noResults: 'Nenhum projeto corresponde ao filtro.', noProjects: 'Não há projetos abertos em ROADMAP.md.',
    showing: 'A mostrar {shown} de {total}', generated: 'Gerado',
  },
  fr: {
    kicker: 'Le Markdown comme source unique', updatedLabel: 'Mis à jour', builtLabel: 'Vue générée',
    sourceNote: 'Modifiez working/ROADMAP.md : les agents et le propriétaire lisent et écrivent ce Markdown. Cette page est régénérée par refresh et ne se modifie pas.',
    refreshHint: 'régénère cette vue ; le Markdown ne change pas.',
    edit: 'Modifier dans VS Code', openRepo: 'VS Code', openGitHub: 'GitHub',
    statProjects: 'Projets ouverts', statOwner: 'En attente du propriétaire', statBlocked: 'Bloqués', statNext: 'Avec une prochaine étape',
    badgeOwner: 'Propriétaire', badgeBlocked: 'Bloqué', searchLabel: 'Rechercher dans la roadmap', searchPlaceholder: 'Rechercher un projet, un état ou un texte…',
    onlyOwner: 'Propriétaire seul', clear: 'Effacer', all: 'Toutes', noPriority: 'Sans priorité', legend: 'Légende et racines',
    noResults: 'Aucun projet ne correspond au filtre.', noProjects: 'Aucun projet ouvert dans ROADMAP.md.',
    showing: '{shown} sur {total}', generated: 'Généré',
  },
};

/**
 * After an editor link is followed, open `fallback` if nothing took it: when the
 * page still has the focus after `delay` ms, no application answered the
 * vscode:// link (VS Code missing, or a host that drops custom schemes). A web
 * page cannot start a desktop program itself, so the fallback is the file: the
 * browser shows it, or hands it to the system's default application.
 */
function armFallback(fallback, { win = window, doc = document, delay = 1500 } = {}) {
  let answered = false;
  const answer = () => { answered = true; };
  win.addEventListener('blur', answer, { once: true });
  doc.addEventListener('visibilitychange', answer, { once: true });
  win.setTimeout(() => {
    win.removeEventListener('blur', answer);
    doc.removeEventListener('visibilitychange', answer);
    if (!answered && !doc.hidden) win.open(fallback, '_blank', 'noopener');
  }, delay);
}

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

  // Edit in VS Code. In a normal tab the vscode:// link fires from a hidden
  // frame, so the page only loses focus if an application really opens. Inside
  // a host that embeds the page (VS Code's preview), the link keeps its native
  // target="_blank" so the host hands it to the system. Either way the Markdown
  // opens if nothing answered.
  document.querySelectorAll('a[data-fallback]').forEach((link) => link.addEventListener('click', (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (window.top === window) {
      event.preventDefault();
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.src = link.href;
      document.body.append(frame);
      setTimeout(() => frame.remove(), 3000);
    }
    armFallback(link.dataset.fallback);
  }));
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
    stamp: () => `${copy().generated}: ${localTime(ROADMAP_META.generatedAt)}`,
    onLang: () => { paintCopy(); apply(); },
  });
  paintCopy();
  setPriority('all');
  apply();
})();
