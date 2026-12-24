// filter-state.mjs — the User and Projects filters: pure logic, served to the browser as
// `filter-state.js`. A state is `{ users, project }`: no users means everyone, and
// `project` is a filterKey() value or ''. Projects can only be chosen once a user is.

export function noFilter() {
  return { users: [], project: '' };
}

export function filterKey({ user, project }) {
  return [user, project].map(encodeURIComponent).join('/');
}

export function filterUsers(catalog) {
  return [...new Set(catalog.map((entry) => entry.user))];
}

/** What the project list offers: the projects of the chosen users. */
export function filterProjects(catalog, state) {
  return catalog.filter((entry) => state.users.includes(entry.user));
}

/** Press or release a user. A project whose user is no longer chosen goes with them. */
export function toggleFilterUser(catalog, state, user) {
  const wanted = state.users.includes(user) ? state.users.filter((name) => name !== user) : [...state.users, user];
  return withProject(catalog, { users: filterUsers(catalog).filter((name) => wanted.includes(name)), project: '' }, state.project);
}

export function withProject(catalog, state, project) {
  const offered = filterProjects(catalog, state).some((entry) => filterKey(entry) === project);
  return { users: state.users, project: offered ? project : '' };
}

export function isFiltered(state) {
  return state.users.length > 0;
}

/** Items of no user show only without a filter. `byUser` ignores the project: the clones
 *  view of Repositories, whose rows belong to no project of the list. */
export function matchesFilter(state, item, { byUser = false } = {}) {
  if (!isFiltered(state)) return true;
  if (!state.users.includes(item.user)) return false;
  return byUser || !state.project || filterKey(item) === state.project;
}

/** `f=…` for the URL fragment; `f=*` says "everything" on purpose. */
export function encodeFilter(state) {
  if (!isFiltered(state)) return 'f=*';
  return `f=u:${state.users.map(encodeURIComponent).join(',')}${state.project ? `;p:${state.project}` : ''}`;
}

/** The state in a fragment, or null when it carries none. Unknown names are ignored. */
export function decodeFilter(catalog, fragment) {
  const text = String(fragment ?? '').replace(/^#/, '').split('&').find((part) => part.startsWith('f='))?.slice(2);
  if (text === undefined) return null;
  const value = (name) => text.split(';').find((part) => part.startsWith(`${name}:`))?.slice(2) ?? '';
  const names = value('u').split(',');
  const users = filterUsers(catalog).filter((user) => names.includes(encodeURIComponent(user)));
  return withProject(catalog, { users, project: '' }, value('p'));
}
