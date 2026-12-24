// Display names only: repository identifiers and disk paths remain stable.
const WORDS = {
  ai: 'AI', api: 'API', cli: 'CLI', css: 'CSS', cv: 'CV', daw: 'DAW', gpt: 'GPT', html: 'HTML',
  http: 'HTTP', iptv: 'IPTV', it: 'IT', js: 'JS', json: 'JSON', mcp: 'MCP',
  ocr: 'OCR', os: 'OS', pkg: 'PKG', pkm: 'PKM', pwa: 'PWA', rss: 'RSS',
  saas: 'SaaS', sql: 'SQL', ssh: 'SSH', tui: 'TUI', tv: 'TV', ui: 'UI', xyz: 'XYZ',
  arksys: 'ArkSys', pkgbuilds: 'Pkgbuilds', mediahub: 'MediaHub',
  wikiterra: 'WikiTerra', compuwiki: 'CompuWiki', agentichub: 'AgenticHub',
  charstudio: 'CharStudio', recipesage: 'RecipeSage', recipebox: 'RecipeBox',
  github: 'GitHub', readme: 'README', audio2score: 'Audio2Score', jsgraph: 'JSGraph',
};

export function displayLabel(value) {
  return String(value ?? '').split('/').map((part) => {
    if (/^workspaces?[-_ ](panel|dashboard)$/i.test(part.trim())) return 'Workspaces Dashboard';
    const text = part.replace(/^\.github$/i, 'GitHub').replace(/\.github\.io$/i, ' GitHub.io');
    return text.split(/[-_\s]+/).filter(Boolean).map((word) => WORDS[word.toLowerCase()]
      ?? word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  }).filter(Boolean).join(' / ');
}

export function withDisplayLabels(row) {
  return { ...row, displayName: row.displayName || displayLabel(row.name), project: displayLabel(row.project) };
}

/**
 * Whose a top-level folder is: `Name-user` says it itself; any other folder is looked up
 * in local/users.json (folder -> user, `*` for the rest). '' when nothing says.
 */
export function userOf(folder, users = {}) {
  if (/[-_]user$/i.test(folder)) return folder.replace(/[-_]user$/i, '');
  return (Object.hasOwn(users, folder) ? users[folder] : users['*']) ?? '';
}

/** `users.json` over the default that every other folder is the configured account's. */
export const usersWithDefault = (users, account) => (account ? { '*': account, ...users } : users);

/** Owners keep their account spelling; projects use human-readable labels. */
export function folderLabels(parts, users = {}, projects = {}) {
  const first = parts[0] ?? '';
  const owner = userOf(first, users);
  // An explicit folder -> project mapping wins; the longest prefix decides.
  const path = parts.join('/').toLowerCase();
  const prefix = Object.keys(projects)
    .filter((key) => key && (path === key || path.startsWith(`${key}/`)))
    .sort((a, b) => b.length - a.length)[0];
  if (prefix) return { owner: owner || first, project: projects[prefix] };
  const folders = parts.length >= 3 ? parts.slice(1, -1) : [];
  if (folders.length > 1 && /-code$/i.test(folders[0])) folders.shift();
  const project = displayLabel(folders.map((folder) => /^website-/i.test(folder) ? 'Website' : folder).join('/'));
  // A folder assigned to a user is, in turn, the project of what hangs directly from it.
  const own = owner && !/[-_]user$/i.test(first) ? displayLabel(first) : '';
  return { owner: owner || first, project: project || own };
}
