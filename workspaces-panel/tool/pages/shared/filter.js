// filter.js — the Users and Projects dropdowns, the same on every page. The logic is in
// filter-state.js; this draws it, keeps it in the URL and tells the page when it changes.

const FILTER_COPY = {
  es: {
    users: 'Usuarios', projects: 'Proyectos', all: 'Todos', none: 'Ninguno', noneShort: 'ninguno', allShort: 'todos',
    search: 'Buscar', clear: 'Limpiar filtros', remove: 'Quitar el filtro {name}', expand: 'Ver los repositorios de {name}',
    empty: 'Nada coincide con la búsqueda.', noUsers: 'Elige antes algún usuario.', label: 'Filtros', and: 'y {n} más',
  },
  en: {
    users: 'Users', projects: 'Projects', all: 'All', none: 'None', noneShort: 'none', allShort: 'all',
    search: 'Search', clear: 'Clear filters', remove: 'Remove the {name} filter', expand: 'Show the repositories of {name}',
    empty: 'Nothing matches the search.', noUsers: 'Choose a user first.', label: 'Filters', and: 'and {n} more',
  },
};

function createFilter({ root, catalog, onChange }) {
  const text = (key, vars = {}) => (FILTER_COPY[shellLang()] ?? FILTER_COPY.es)[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  const make = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (name in node && name !== 'list') node[name] = value;
      else node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  };
  const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  let state = decodeFilter(catalog, location.hash) ?? decodeFilter(catalog, readStored('panel.filter')) ?? { ...ALL_FILTER };
  const expanded = new Set();

  function publish() {
    const fragment = encodeFilter(catalog, state);
    writeStored('panel.filter', fragment);
    setFilterLinks(fragment);
    try { history.replaceState(history.state, '', `#${fragment}`); } catch { /* the links still carry it */ }
  }
  function change(next) {
    state = next;
    publish();
    paint();
    onChange();
  }

  /** One dropdown: a button, and a panel with search, All / None and a list. */
  function dropdown(name, drawList, setAll, setNone) {
    const id = `filter-${name}`;
    const label = make('span', { className: 'filter-label' });
    const value = make('span', { className: 'filter-value' });
    const button = make('button', { type: 'button', className: 'filter-button', 'aria-expanded': 'false', 'aria-controls': id }, label, value);
    const search = make('input', { type: 'search', className: 'filter-search', autocomplete: 'off', oninput: () => draw() });
    const allBtn = make('button', { type: 'button', onclick: setAll });
    const noneBtn = make('button', { type: 'button', onclick: setNone });
    const list = make('ul', { className: 'filter-list' });
    const panel = make('div', { id, className: 'filter-panel', hidden: true }, search,
      make('div', { className: 'filter-bulk' }, allBtn, noneBtn), list);
    const box = make('div', { className: 'filter-box' }, button, panel);
    function draw() {
      // Redrawn on every change: the focused row is found again by its key.
      const active = document.activeElement;
      const focused = list.contains(active) ? [active.dataset.key, active.dataset.part] : null;
      const top = list.scrollTop;
      list.replaceChildren(...drawList(fold(search.value.trim())));
      list.scrollTop = top;
      if (focused) [...list.querySelectorAll('[data-key]')].find((n) => n.dataset.key === focused[0] && n.dataset.part === focused[1])?.focus();
    }
    const close = (refocus) => {
      if (panel.hidden) return;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (refocus) button.focus();
    };
    button.addEventListener('click', () => {
      if (!panel.hidden) { close(); return; }
      search.value = '';
      draw();
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      search.focus();
    });
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); close(true); }
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !panel.hidden) {
        const stops = [search, ...list.querySelectorAll('input')];
        const at = stops.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
        event.preventDefault();
        stops[(at + stops.length) % stops.length].focus();
      }
    });
    document.addEventListener('click', (event) => { if (!event.composedPath().includes(box)) close(); });
    box.addEventListener('focusout', (event) => { if (event.relatedTarget && !box.contains(event.relatedTarget)) close(); });
    return {
      box,
      paint(summary) {
        label.textContent = text(name);
        value.textContent = summary;
        search.placeholder = text('search');
        search.setAttribute('aria-label', `${text('search')}: ${text(name)}`);
        allBtn.textContent = text('all');
        noneBtn.textContent = text('none');
        list.setAttribute('aria-label', text(name));
        if (!panel.hidden) draw();
      },
    };
  }

  function check(key, label, count, { checked, partial = false, onToggle }) {
    const input = make('input', { type: 'checkbox', checked, indeterminate: partial, 'data-key': key, 'data-part': 'check',
      onchange: () => onToggle(input.checked) });
    return make('label', { className: 'filter-check' }, input, make('span', {}, label),
      ...(count === null ? [] : [make('small', {}, String(count))]));
  }
  const message = (key) => make('li', { className: 'filter-empty' }, text(key));
  const chosenUsers = () => state.users ?? filterUsers(catalog);
  const chosenRepos = () => state.repos ?? allowedEntries(catalog, state).map((entry) => filterKey(entry));
  const grouped = () => {
    const projects = new Map();
    for (const entry of allowedEntries(catalog, state)) {
      const key = filterKey(entry, 2);
      if (!projects.has(key)) projects.set(key, { key, user: entry.user, name: entry.project, entries: [] });
      projects.get(key).entries.push(entry);
    }
    return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name) || a.user.localeCompare(b.user));
  };
  const toggled = (keys, some, on) => (on ? [...keys, ...some] : keys.filter((key) => !some.includes(key)));

  const users = dropdown('users', (query) => {
    const found = filterUsers(catalog).filter((user) => fold(user).includes(query));
    if (!found.length) return [message('empty')];
    return found.map((user) => make('li', {}, check(user, user, new Set(catalog.filter((e) => e.user === user).map((e) => e.project)).size, {
      checked: chosenUsers().includes(user),
      onToggle: (on) => change(setFilterUsers(catalog, state, toggled(chosenUsers(), [user], on))),
    })));
  }, () => change(setFilterUsers(catalog, state, filterUsers(catalog))), () => change({ users: [], repos: null }));

  const projects = dropdown('projects', (query) => {
    const groups = grouped();
    if (!groups.length) return [message('noUsers')];
    const several = chosenUsers().length > 1;
    const out = [];
    for (const group of groups) {
      const whole = fold(group.name).includes(query);
      const entries = whole ? group.entries : group.entries.filter((entry) => fold(entry.repo).includes(query));
      if (!entries.length) continue;
      const keys = group.entries.map((entry) => filterKey(entry));
      const on = keys.filter((key) => chosenRepos().includes(key)).length;
      const single = group.entries.length === 1 && group.entries[0].repo === group.name;
      const open = !single && (expanded.has(group.key) || (query && !whole));
      const head = make('div', { className: 'filter-row' });
      if (!single) {
        head.append(make('button', { type: 'button', className: 'filter-expand', 'data-key': group.key, 'data-part': 'expand',
          'aria-expanded': String(Boolean(open)), 'aria-label': text('expand', { name: group.name }),
          onclick: () => { if (!expanded.delete(group.key)) expanded.add(group.key); paint(); } }, open ? '▾' : '▸'));
      } else head.append(make('span', { className: 'filter-expand' }));
      head.append(check(group.key, several ? `${group.name} · ${group.user}` : group.name, single ? null : keys.length, {
        checked: on === keys.length, partial: on > 0 && on < keys.length,
        onToggle: (value) => change(setFilterRepos(catalog, state, toggled(chosenRepos(), keys, value))),
      }));
      const item = make('li', {}, head);
      if (open) {
        item.append(make('ul', {}, ...entries.map((entry) => make('li', {}, check(filterKey(entry), entry.repo, null, {
          checked: chosenRepos().includes(filterKey(entry)),
          onToggle: (value) => change(setFilterRepos(catalog, state, toggled(chosenRepos(), [filterKey(entry)], value))),
        })))));
      }
      out.push(item);
    }
    return out.length ? out : [message('empty')];
  }, () => change({ ...state, repos: null }), () => change({ ...state, repos: [] }));

  const chips = make('div', { className: 'filter-chips' });
  root.classList.add('filters');
  root.setAttribute('role', 'group');
  root.replaceChildren(users.box, projects.box, chips);

  const MAX_CHIPS = 6;
  function paintChips() {
    const list = [];
    for (const user of state.users ?? []) list.push([user, () => setFilterUsers(catalog, state, state.users.filter((u) => u !== user))]);
    if (state.repos) {
      for (const group of grouped()) {
        const keys = group.entries.map((entry) => filterKey(entry));
        const on = group.entries.filter((entry) => state.repos.includes(filterKey(entry)));
        const drop = (some) => () => {
          const left = state.repos.filter((key) => !some.includes(key));
          return left.length ? setFilterRepos(catalog, state, left) : { ...state, repos: null };
        };
        if (on.length === keys.length) list.push([group.name, drop(keys)]);
        else for (const entry of on) list.push([entry.repo, drop([filterKey(entry)])]);
      }
    }
    // Removing the last user chip means everyone again, not nobody.
    const apply = (next) => change(next.users && !next.users.length ? { ...next, users: null } : next);
    const nodes = list.slice(0, MAX_CHIPS).map(([name, next]) => make('button', {
      type: 'button', className: 'filter-chip', 'aria-label': text('remove', { name }), title: text('remove', { name }), onclick: () => apply(next()),
    }, `${name} ×`));
    if (list.length > MAX_CHIPS) nodes.push(make('span', { className: 'filter-more' }, text('and', { n: list.length - MAX_CHIPS })));
    if (isFiltered(state)) {
      nodes.push(make('button', { type: 'button', className: 'filter-clear', onclick: () => {
        change({ ...ALL_FILTER });
        root.querySelector('.filter-button').focus();
      } }, text('clear')));
    }
    chips.replaceChildren(...nodes);
  }
  function paint() {
    const some = (chosen, total) => (chosen === null ? text('allShort') : chosen.length ? `${chosen.length}/${total}` : text('noneShort'));
    root.setAttribute('aria-label', text('label'));
    users.paint(some(state.users, filterUsers(catalog).length));
    const groups = grouped();
    const touched = state.repos && groups.filter((g) => g.entries.some((entry) => state.repos.includes(filterKey(entry))));
    projects.paint(some(touched, groups.length));
    paintChips();
  }

  addEventListener('hashchange', () => {
    const next = decodeFilter(catalog, location.hash);
    if (!next || encodeFilter(catalog, next) === encodeFilter(catalog, state)) return;
    state = next;
    writeStored('panel.filter', encodeFilter(catalog, state));
    setFilterLinks(encodeFilter(catalog, state));
    paint();
    onChange();
  });
  // The URL stays as it arrived: the shell still has to read its focus mark.
  if (isFiltered(state)) setFilterLinks(encodeFilter(catalog, state));
  paint();
  return { paint, active: () => isFiltered(state), matches: (item) => matchesFilter(state, item) };
}
