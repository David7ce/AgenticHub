// filter-state.mjs — the user and project filters: pure logic, served to the browser as
// `filter-state.js`. A state is `{ users, repos }`; null means all, [] means none.
// `users` holds names and `repos` holds filterKey() values.

export const ALL_FILTER = { users: null, repos: null };

export function filterKey({ user, project, repo }, depth = 3) {
  return [user, project, repo].slice(0, depth).map(encodeURIComponent).join('/');
}

export function filterUsers(catalog) {
  return [...new Set(catalog.map((entry) => entry.user))];
}

/** What the project list offers: only the projects of the chosen users. */
export function allowedEntries(catalog, state) {
  return state.users ? catalog.filter((entry) => state.users.includes(entry.user)) : catalog;
}

const coversAll = (entries, keys) => entries.length > 0 && entries.every((entry) => keys.includes(filterKey(entry)));

/** Change the users: a removed user takes their projects along, an added one brings theirs. */
export function setFilterUsers(catalog, state, users) {
  const everyone = filterUsers(catalog);
  const chosen = everyone.filter((user) => users.includes(user));
  const next = { users: chosen.length === everyone.length ? null : chosen, repos: state.repos };
  if (!state.repos) return next;
  const before = new Set(allowedEntries(catalog, state).map((entry) => entry.user));
  const allowed = allowedEntries(catalog, next);
  const keys = allowed
    .filter((entry) => state.repos.includes(filterKey(entry)) || !before.has(entry.user))
    .map((entry) => filterKey(entry));
  const emptied = !keys.length && state.repos.length > 0;
  next.repos = emptied || coversAll(allowed, keys) ? null : keys;
  return next;
}

export function setFilterRepos(catalog, state, keys) {
  const allowed = allowedEntries(catalog, state);
  const chosen = allowed.map((entry) => filterKey(entry)).filter((key) => keys.includes(key));
  return { users: state.users, repos: coversAll(allowed, chosen) ? null : [...new Set(chosen)] };
}

export function isFiltered(state) {
  return Boolean(state.users || state.repos);
}

/** Unassigned items show only without a filter. Reference clones follow the user alone. */
export function matchesFilter(state, item) {
  if (!isFiltered(state)) return true;
  if (!item.user || (state.users && !state.users.includes(item.user))) return false;
  if (!state.repos) return true;
  if (item.project === 'Git Clone') return state.repos.length > 0;
  return state.repos.includes(filterKey(item));
}

/** `f=…` for the URL fragment. A fully selected project takes one short key. */
export function encodeFilter(catalog, state) {
  if (!isFiltered(state)) return 'f=*';
  const parts = [];
  if (state.users) parts.push(`u:${state.users.map(encodeURIComponent).join(',')}`);
  if (state.repos) {
    const groups = new Map();
    for (const entry of allowedEntries(catalog, state)) {
      const key = filterKey(entry, 2);
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const keys = [...groups].flatMap(([key, entries]) => (coversAll(entries, state.repos)
      ? [key] : entries.map((entry) => filterKey(entry)).filter((k) => state.repos.includes(k))));
    parts.push(`p:${keys.join(',')}`);
  }
  return `f=${parts.join(';')}`;
}

/** The state in a fragment, or null when it carries none. Unknown names are ignored. */
export function decodeFilter(catalog, fragment) {
  const text = String(fragment ?? '').replace(/^#/, '').split('&').find((part) => part.startsWith('f='))?.slice(2);
  if (text === undefined) return null;
  if (text === '*') return { ...ALL_FILTER };
  const lists = {};
  for (const part of text.split(';')) {
    const [, name, list] = /^([up]):(.*)$/.exec(part) ?? [];
    if (name) lists[name] = list ? list.split(',') : [];
  }
  let state = { ...ALL_FILTER };
  if (lists.u) {
    const users = filterUsers(catalog).filter((user) => lists.u.includes(encodeURIComponent(user)));
    if (users.length || !lists.u.length) state = setFilterUsers(catalog, state, users);
  }
  if (lists.p) {
    const keys = catalog.map((entry) => filterKey(entry))
      .filter((key) => lists.p.includes(key) || lists.p.includes(key.split('/').slice(0, 2).join('/')));
    if (keys.length || !lists.p.length) {
      const next = setFilterRepos(catalog, state, keys);
      if (next.repos === null || next.repos.length || !lists.p.length) state = next;
    }
  }
  return state;
}
