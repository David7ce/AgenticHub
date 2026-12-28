// filter.js — the User buttons and the Projects list, the same on every page. The logic is
// in filter-state.js; this draws it, keeps it in the URL and tells the page when it changes.

const FILTER_COPY = {
  es: { users: 'Usuario:', projects: 'Proyectos:', all: 'Todos', clear: 'Limpiar', label: 'Filtros' },
  en: { users: 'User:', projects: 'Projects:', all: 'All', clear: 'Clear', label: 'Filters' },
  pt: { users: 'Utilizador:', projects: 'Projetos:', all: 'Todos', clear: 'Limpar', label: 'Filtros' },
  fr: { users: 'Utilisateur :', projects: 'Projets :', all: 'Tous', clear: 'Effacer', label: 'Filtres' },
};

function createFilter({ root, catalog, onChange }) {
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  let state = decodeFilter(catalog, location.hash) ?? decodeFilter(catalog, readStored('panel.filter')) ?? noFilter();

  const usersLabel = make('span', { className: 'filter-label', id: 'filterUsers' });
  const users = make('span', { className: 'filter-users' });
  users.setAttribute('role', 'group');
  users.setAttribute('aria-labelledby', 'filterUsers');
  const buttons = filterUsers(catalog).map((user) => {
    const button = make('button', { type: 'button', className: 'filter-user', textContent: user });
    button.addEventListener('click', () => change(toggleFilterUser(catalog, state, user)));
    users.append(button);
    return [user, button];
  });
  const projectText = make('span', { className: 'filter-label' });
  const select = make('select', { className: 'filter-select' });
  const project = make('label', { className: 'filter-project' });
  project.append(projectText, select);
  select.addEventListener('change', () => change(withProject(catalog, state, select.value)));
  const clear = make('button', { type: 'button', className: 'filter-clear' });
  clear.addEventListener('click', () => {
    change(noFilter());
    buttons[0]?.[1].focus();
  });
  root.classList.add('filters');
  root.setAttribute('role', 'group');
  root.replaceChildren(usersLabel, users, project, clear);

  function paint() {
    const t = FILTER_COPY[shellLang()];
    root.setAttribute('aria-label', t.label);
    usersLabel.textContent = t.users;
    projectText.textContent = t.projects;
    clear.textContent = t.clear;
    for (const [user, button] of buttons) button.setAttribute('aria-pressed', String(state.users.includes(user)));
    project.hidden = !isFiltered(state);
    clear.hidden = !isFiltered(state);
    const option = (entry) => make('option', { value: filterKey(entry), textContent: entry.project });
    const offered = filterProjects(catalog, state);
    const lists = state.users.length < 2 ? offered.map(option) : state.users.map((user) => {
      const group = make('optgroup', { label: user });
      group.append(...offered.filter((entry) => entry.user === user).map(option));
      return group;
    });
    select.replaceChildren(make('option', { value: '', textContent: t.all }), ...lists);
    select.value = state.project;
  }

  function apply(next) {
    state = next;
    const fragment = encodeFilter(state);
    writeStored('panel.filter', fragment);
    setFilterLinks(fragment);
    paint();
    onChange();
  }
  function change(next) {
    try { history.replaceState(history.state, '', `#${encodeFilter(next)}`); } catch { /* the links still carry it */ }
    apply(next);
  }
  addEventListener('hashchange', () => {
    const next = decodeFilter(catalog, location.hash);
    if (next && encodeFilter(next) !== encodeFilter(state)) apply(next);
  });
  // The URL stays as it arrived: the shell still has to read its focus mark.
  if (isFiltered(state)) setFilterLinks(encodeFilter(state));
  paint();
  return {
    paint,
    active: () => isFiltered(state),
    fragment: () => encodeFilter(state),
    matches: (item, options) => matchesFilter(state, item, options),
    /** Show one project of one user (a click on it in a table). */
    choose: (item) => change(withProject(catalog, { users: [item.user], project: '' }, filterKey(item))),
  };
}
