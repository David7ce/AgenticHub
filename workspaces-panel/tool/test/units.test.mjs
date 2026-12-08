// Pure-logic tests: paths, remotes, arguments, local files, stars and the page.
//
//   node --test workspaces-panel/tool/test/

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { commandRefresh, parseArgs } from '../cli.mjs';
import { ACCOUNTS, buildAccounts, classifyCommit } from '../core/accounts.mjs';
import { AUTHOR, readExclusions, readLocalJson } from '../core/local.mjs';
import { resolveRoot, toLocalPath, toWindowsPath } from '../core/paths.mjs';
import { mapPool } from '../core/pool.mjs';
import { resolveRemote, sanitizeRemote } from '../repos/remote.mjs';
import { filterExcludedRepos } from '../repos/scan.mjs';
import { folderLabels } from '../core/labels.mjs';
import { applyStars, fetchStars, repoKeyFromWebUrl } from '../repos/stars.mjs';
import { CLIENT_SCRIPTS, renderPage } from '../pages/repos/repos.mjs';

const clientFile = (name) => readFileSync(new URL(`../pages/repos/${name}`, import.meta.url), 'utf8');

/** The page's pure helpers, run in a sandbox with no DOM. */
function loadClient() {
  const context = { URL, Intl, localStorage: { getItem: () => null, setItem: () => {} } };
  const shell = readFileSync(new URL('../pages/shared/shell.js', import.meta.url), 'utf8');
  vm.runInNewContext(`${shell}\n${clientFile('i18n.js')}\n${clientFile('common.js')}\nlang = 'en';\nthis.I18N = I18N;`, context);
  return context;
}

test('paths: WSL and drive-letter spellings agree, and round-trip', () => {
  assert.equal(toWindowsPath('/mnt/d/Workspaces/x'), 'D:\\Workspaces\\x');
  assert.equal(toWindowsPath('D:/Workspaces/x'), 'D:\\Workspaces\\x');
  assert.equal(toWindowsPath('/mnt/c/Users/user'), 'C:\\Users\\user');
  assert.equal(toWindowsPath('d:\\Workspaces\\x'), 'D:\\Workspaces\\x');
  const stored = 'D:\\Workspaces\\someone\\Owner-Org\\rss-reader';
  const local = toLocalPath(stored);
  assert.equal(local, process.platform === 'win32' ? stored : '/mnt/d/Workspaces/someone/Owner-Org/rss-reader');
  assert.equal(toWindowsPath(local), stored);
});

test('resolveRoot expands ~ instead of treating it as a folder name', () => {
  assert.equal(resolveRoot('~/Workspaces'), resolve(homedir(), 'Workspaces'));
});

test('exclusions match only the exact root-relative clone', () => {
  const root = resolve('workspace');
  const fork = resolve(root, 'Git-forks', 'opensidian');
  const other = resolve(root, 'other', 'opensidian');
  assert.deepEqual(filterExcludedRepos([fork, other], root, ['git-forks\\opensidian'], true), [other]);
  assert.deepEqual(filterExcludedRepos([fork, other], root, ['Git-forks/other'], true), [fork, other]);
});

test('local files: absent or empty -> fallback; broken or wrong shape -> error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'projects-local-'));
  try {
    assert.deepEqual(readLocalJson('missing.json', {}, dir), {});
    writeFileSync(join(dir, 'empty.json'), '\n');
    assert.deepEqual(readLocalJson('empty.json', [], dir), []);
    writeFileSync(join(dir, 'broken.json'), '{ nope');
    assert.throws(() => readLocalJson('broken.json', {}, dir), /not valid JSON/);
    writeFileSync(join(dir, 'exclusions.json'), '{"a": 1}');
    assert.throws(() => readExclusions(dir), /must be a JSON array/);
    writeFileSync(join(dir, 'exclusions.json'), '[1]');
    assert.throws(() => readExclusions(dir), /path strings/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mapPool keeps input order, bounds concurrency and can stop early', async () => {
  let inFlight = 0;
  let peak = 0;
  const out = await mapPool([30, 10, 20, 0], 2, async (ms) => {
    peak = Math.max(peak, ++inFlight);
    await new Promise((done) => setTimeout(done, ms));
    inFlight -= 1;
    return ms * 2;
  });
  assert.deepEqual(out, [60, 20, 40, 0]);
  assert.equal(peak, 2);
  let seen = 0;
  await mapPool([1, 2, 3, 4], 1, async () => { seen += 1; }, { stop: () => seen >= 2 });
  assert.equal(seen, 2);
});

test('sanitizeRemote strips credentials but keeps the SSH user', () => {
  assert.equal(sanitizeRemote('https://user:ghp_secret@github.com/o/r.git'), 'https://github.com/o/r.git');
  assert.equal(sanitizeRemote('git@github.com:o/r.git'), 'git@github.com:o/r.git');
});

test('resolveRemote covers the clone URL spellings git produces', () => {
  const cases = [
    ['git@github.com:Owner/repo.git', 'https://github.com/Owner/repo', 'GitHub'],
    ['ssh://git@github.com/owner/repo.git', 'https://github.com/owner/repo', 'GitHub'],
    ['ssh://git@gitlab.com:2222/owner/repo.git', 'https://gitlab.com/owner/repo', 'GitLab'],
    ['https://user:token@github.com/owner/repo.git', 'https://github.com/owner/repo', 'GitHub'],
    ['https://github.com/owner/repo/', 'https://github.com/owner/repo', 'GitHub'],
    ['git://host.example/o/r', 'https://host.example/o/r', 'host.example'],
  ];
  for (const [input, webUrl, remoteHost] of cases) assert.deepEqual(resolveRemote(input, {}), { webUrl, remoteHost }, input);
  assert.deepEqual(resolveRemote('nonsense', {}), { webUrl: null, remoteHost: null });
  assert.deepEqual(resolveRemote('', {}), { webUrl: null, remoteHost: null });
});

test('resolveRemote maps an SSH identity alias to the real forge', () => {
  assert.equal(resolveRemote('git@github-alt.com:o/r.git', {}).webUrl, 'https://github.com/o/r');
  assert.equal(resolveRemote('git@github-alt.com:o/r.git', { 'github-alt.com': 'git.corp.example' }).webUrl,
    'https://git.corp.example/o/r');
});

test('parseArgs: build is the default; names belong to sync only', () => {
  assert.equal(parseArgs([]).command, 'build');
  assert.equal(parseArgs(['--jobs', '4', 'build']).command, 'build');
  assert.equal(parseArgs(['build', '--depth', '3']).depth, 3);
  assert.deepEqual(parseArgs(['sync', 'winutil', 'opensidian']).names, ['winutil', 'opensidian']);
  assert.equal(parseArgs(['sync']).jobsSet, false);
  assert.equal(parseArgs(['sync', '--jobs', '6']).jobsSet, true);
  const stars = parseArgs(['stars', '--refresh', '--max-age', '3']);
  assert.deepEqual([stars.command, stars.refresh, stars.maxAge], ['stars', true, 3]);
  assert.deepEqual([parseArgs(['costs']).command, parseArgs(['costs', '--write']).write], ['costs', true]);
  assert.throws(() => parseArgs(['build', '--write']), /only valid with costs/);
});

test('parseArgs: refresh is a command and takes no repo names', () => {
  assert.equal(parseArgs(['refresh']).command, 'refresh');
  assert.throws(() => parseArgs(['refresh', 'x']), /does not take repo names/);
  assert.equal(parseArgs(['refresh']).tidy, true);
  assert.equal(parseArgs(['refresh', '--no-tidy']).tidy, false);
});

test('refresh_runs_build_when_costs_fails', async () => {
  const calls = [];
  const failing = {
    costs: () => { calls.push('costs'); throw new Error('boom'); },
    build: async () => { calls.push('build'); return 0; },
  };
  assert.equal(await commandRefresh({}, failing), 1);
  assert.deepEqual(calls, ['costs', 'build']);

  let seen = null;
  const ok = { costs: (options) => { seen = options; return 0; }, build: async () => 0 };
  assert.equal(await commandRefresh({ root: 'R' }, ok), 0);
  assert.deepEqual([seen.write, seen.root], [true, 'R']);
  assert.equal(await commandRefresh({}, { costs: () => 0, build: async () => 1 }), 1);
});

test('refresh tidies the queue first; --no-tidy skips it and a tidy failure is not fatal', async () => {
  const calls = [];
  const steps = {
    tidy: () => { calls.push('tidy'); return 0; },
    costs: () => { calls.push('costs'); return 0; },
    build: async () => { calls.push('build'); return 0; },
  };
  assert.equal(await commandRefresh({}, steps), 0);
  assert.deepEqual(calls, ['tidy', 'costs', 'build']);

  calls.length = 0;
  assert.equal(await commandRefresh({ tidy: false }, steps), 0);
  assert.deepEqual(calls, ['costs', 'build']);

  calls.length = 0;
  const locked = { ...steps, tidy: () => { calls.push('tidy'); throw new Error('database is locked'); } };
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(await commandRefresh({}, locked), 0);
  } finally {
    console.error = error;
  }
  assert.deepEqual(calls, ['tidy', 'costs', 'build']);
});

test('parseArgs: typos and removed commands are errors, not a silent build', () => {
  assert.throws(() => parseArgs(['nope']), /unknown command: nope/);
  for (const removed of ['list', 'open', 'heatmap']) assert.throws(() => parseArgs([removed]), /unknown command/);
  assert.throws(() => parseArgs(['build', 'winutil']), /does not take repo names/);
  assert.throws(() => parseArgs(['sync', '--jobs', '0']), /positive integer/);
  assert.throws(() => parseArgs(['build', '--depth']), /needs a value/);
});

test('stars: GitHub keys only, null when there is no data', () => {
  assert.equal(repoKeyFromWebUrl('https://github.com/owner/repo.git'), 'owner/repo');
  assert.equal(repoKeyFromWebUrl('https://github.com/owner/repo/'), 'owner/repo');
  assert.equal(repoKeyFromWebUrl('https://gitlab.com/owner/repo'), null);
  assert.equal(repoKeyFromWebUrl('https://github.com/owner'), null);
  assert.equal(repoKeyFromWebUrl(null), null);
  const rows = [{ webUrl: 'https://github.com/a/b' }, { webUrl: 'https://gitlab.com/a/b' }, { webUrl: null }];
  applyStars(rows, { 'a/b': { stars: 12, at: '2026-11-19T00:00:00Z' } });
  assert.deepEqual(rows.map((r) => r.stars), [12, null, null]);
});

test('stars: invalid GitHub counts preserve the previous value while zero is valid', async () => {
  const rows = [{ webUrl: 'https://github.com/a/old' }, { webUrl: 'https://github.com/a/empty' }];
  const old = { stars: 17, at: '2020-01-01T00:00:00Z' };
  const request = async (url) => ({ ok: true, status: 200,
    json: async () => url.endsWith('/old') ? {} : { stargazers_count: 0 } });
  const result = await fetchStars({ rows, entries: { 'a/old': old }, request });
  assert.deepEqual(result.entries['a/old'], old);
  assert.equal(result.entries['a/empty'].stars, 0);
  assert.equal(result.fetched, 1);
  assert.equal(result.failed, 1);
});

test('stars: a 404 preserves a known count and caches unknown repositories as unavailable', async () => {
  const rows = [{ webUrl: 'https://github.com/a/known' }, { webUrl: 'https://github.com/a/unknown' }];
  const old = { stars: 17, at: '2020-01-01T00:00:00Z' };
  const result = await fetchStars({ rows, entries: { 'a/known': old },
    request: async () => ({ status: 404 }) });
  assert.deepEqual(result.entries['a/known'], old);
  assert.equal(result.entries['a/unknown'].stars, null);
  assert.equal(result.failed, 2);
});

test('client: formatStars, escaping and VS Code links', () => {
  const c = loadClient();
  assert.deepEqual([0, 999, 1000, 1500, 22761, 120000, null].map(c.formatStars), ['0', '999', '1k', '1.5k', '22.8k', '120k', null]);
  assert.equal(c.esc('<a href="x">\'</a>'), '&lt;a href=&quot;x&quot;&gt;&#39;&lt;/a&gt;');
  assert.equal(c.vscodeUrl('D:\\Work spaces\\a#b'), 'vscode://file/D:/Work%20spaces/a%23b/?windowId=_blank');
  assert.equal(c.codeNewWindowCommand('D:\\x "y"'), 'code -n "D:\\x y"');
});

test('client: both languages define the same keys and placeholders resolve', () => {
  const c = loadClient();
  assert.deepEqual(Object.keys(c.I18N.es).sort(), Object.keys(c.I18N.en).sort());
  assert.equal(c.t('showing', { shown: 1, total: 2 }), 'Showing 1 of 2');
  const html = clientFile('repos.html');
  for (const key of html.matchAll(/data-i18n(?:-title|-placeholder|-aria)?="(\w+)"/g)) {
    assert.ok(key[1] in c.I18N.en, `index.html uses unknown key ${key[1]}`);
  }
});

test('client: year summary names accounts, groups AI per account and drops empty years', () => {
  const c = loadClient();
  const activity = {
    accounts: [
      {
        name: 'David7ce',
        days: { '2026-01-02': 3, '2025-12-31': 9 },
        ai: [
          { provider: 'OpenCode', days: { '2026-01-02': 1 } },
          { provider: 'Claude', days: { '2026-01-02': 2 } },
        ],
      },
      {
        name: 'Second-Account',
        days: { '2026-01-03': 2 },
        ai: [{ provider: 'Claude', days: { '2026-01-03': 1 } }],
      },
    ],
    ai: [
      { provider: 'Copilot', days: { '2026-01-03': 1 } },
      { provider: 'Claude', days: { '2026-01-02': 4, '2024-01-01': 7 } },
    ],
  };
  assert.equal(
    c.formatYearActivity(activity, 2026),
    '3 commits by David7ce (2 by Claude, 1 by OpenCode), 2 commits by Second-Account (1 by Claude) in 2026',
  );
  // Older data without per-account ai still shows the global provider list, now without the word AI.
  const legacy = {
    accounts: activity.accounts.map(({ name, days }) => ({ name, days })),
    ai: activity.ai,
  };
  assert.equal(
    c.formatYearActivity(legacy, 2026),
    '3 commits by David7ce, 2 commits by Second-Account (4 by Claude, 1 by Copilot) in 2026',
  );
  // A new account in the data appears without a code change.
  const withThird = {
    ...activity,
    accounts: [...activity.accounts, { name: 'Other', days: { '2026-01-04': 1 } }],
  };
  assert.match(c.formatYearActivity(withThird, 2026), /1 commit by Other in 2026$/);
  // Accounts with no commits in the year vanish; AI still names its provider.
  assert.equal(c.formatYearActivity(activity, 2024), '7 by Claude in 2024');
  assert.equal(c.formatYearActivity(null, 2025, { total: 1, author: 'David7ce' }), '1 commit by David7ce in 2025');
  assert.ok(!c.formatYearActivity(activity, 2026).includes('@'), 'no address ever reaches the page');
});

test('accounts: authorship comes from the commit, never from the folder', () => {
  // Fixtures, not this machine's config: the owner and a second identity.
  const accounts = buildAccounts(
    { name: 'Owner', emails: ['owner@example.com'], githubUser: 'Owner' },
    [{ name: 'Second-Account', emails: ['second@example.com'] }],
  );
  const owner = accounts[0];
  assert.ok(owner.emails.includes('Owner@users.noreply.github.com'), 'the GitHub noreply alias counts as the owner');
  for (const email of owner.emails) {
    const hit = classifyCommit({ name: 'Owner', email }, accounts);
    assert.deepEqual([hit.account, hit.owner], ['Owner', true], email);
  }
  const other = classifyCommit({ name: 'Second-Account', email: 'second@example.com' }, accounts);
  assert.deepEqual([other.account, other.owner], ['Second-Account', false]);
  assert.throws(() => buildAccounts({ name: 'Owner', emails: [] }, [{ name: 'Broken' }]), /emails/);
  // The live list always starts with the configured owner.
  assert.ok(ACCOUNTS.length >= 1 && ACCOUNTS[0].emails.length >= 1);
  // Claude Sonnet and Claude Opus are one provider; a co-author trailer is enough.
  assert.deepEqual(classifyCommit({ name: 'Owner', email: owner.emails[0], trailers: 'Claude Opus 5.5 <noreply@anthropic.com>\u001fClaude Sonnet 5 <noreply@anthropic.com>' }, accounts).ai, ['Claude']);
  assert.deepEqual(classifyCommit({ name: 'OpenCode', email: owner.emails[0] }, accounts).ai, ['OpenCode']);
  // Automation that is not AI stays out, and a stranger is never attributed.
  assert.deepEqual(classifyCommit({ name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com', trailers: 'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>' }).ai, []);
  assert.deepEqual(classifyCommit({ name: 'stranger', email: 'stranger@example.org' }), { owner: false, account: null, ai: [] });
});

test('author: the page shows a name, never an address', () => {
  assert.ok(!AUTHOR.includes('@'), AUTHOR);
  assert.ok(!AUTHOR.includes(','), AUTHOR);
});

test('renderPage: links ordered scripts and embeds data safely', () => {
  const row = { owner: 'O', project: '', name: '</script>', local: 'D:\\x', webUrl: null, working: false };
  const html = renderPage(
    [row],
    [{ '2026-11-19': 2 }],
    { root: 'D:\\W', generatedAt: 'now', author: 'a@b', toolDir: 'D:\\t' },
  );
  // Shared scripts, page scripts and the inline data block.
  assert.equal((html.match(/<\/script>/g) || []).length, 10, 'three shared scripts, two filter scripts, four page scripts and the data block');
  assert.ok(html.includes('\\u003c/script>'), 'the data escapes <');
  assert.ok(!html.includes('/*STYLES*/') && !html.includes('/*SCRIPT*/'));
  for (const name of CLIENT_SCRIPTS) assert.ok(html.includes(`shared/repos/${name}?v=`), `${name} linked`);
  const positions = CLIENT_SCRIPTS.map((name) => html.indexOf(`shared/repos/${name}?v=`));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.ok(html.indexOf('const DATA =') < positions[0], 'data loads before page scripts');
  assert.ok(!html.includes('usagePreview'), 'AI usage is not embedded in the repositories page');
  assert.ok(!html.includes('client/usage.js'), 'no unused AI usage client script');
  assert.match(html, /href="ai-usage\.html"/);
  assert.match(html, /"toolDir":"D:\/t"/);
  assert.ok(!html.includes('"usageSummary"'));
  assert.match(html, /"days":\{"2026-11-19":2\}/);
});

test('folder labels: friendly project names preserve owners and physical paths', () => {
  assert.deepEqual(folderLabels(['Pkg-lab', 'GymLab-Cloud']), { owner: 'Pkg-lab', project: '' });
  assert.deepEqual(folderLabels(['David7ce-user', 'Pkg-lab', 'GymLab-Cloud']), { owner: 'David7ce', project: 'PKG Lab' });
  assert.deepEqual(
    folderLabels(['David7ce-user', 'David7ce-code', 'web-app', 'charstudio']),
    { owner: 'David7ce', project: 'Web App' },
  );
  assert.deepEqual(folderLabels(['Curiosity432-user', 'curiosity432-blog']), { owner: 'Curiosity432', project: '' });
  assert.deepEqual(folderLabels(['AgenticHub', 'workspaces-panel', 'working']), { owner: 'AgenticHub', project: 'Workspaces Panel' });
  assert.deepEqual(folderLabels(['MediaHub-Org', 'rss-reader']), { owner: 'MediaHub-Org', project: '' });
  assert.deepEqual(folderLabels(['solo']), { owner: 'solo', project: '' });
  for (const [folder, label] of Object.entries({ 'cli-app': 'CLI App', 'desktop-app': 'Desktop App', 'web-app': 'Web App', 'website-example': 'Website' })) {
    const parts = ['Example-user', 'Example-code', folder, 'repo'];
    assert.deepEqual(folderLabels(parts), { owner: 'Example', project: label });
    assert.equal(parts[1], 'Example-code', 'input path is not mutated');
  }
  for (const [folder, label] of Object.entries({ 'Obsidian-pkm-vault': 'Obsidian PKM Vault', 'Pkg-lab': 'PKG Lab', 'Calendar-xyz': 'Calendar XYZ', wikiterra: 'WikiTerra', Compuwiki: 'CompuWiki' })) {
    assert.equal(folderLabels(['Owner-user', folder, 'repo']).project, label);
  }
  assert.equal(folderLabels(['Owner-user', 'Unknown-folder', 'repo']).project, 'Unknown Folder');
});


test('git badges use letters with counts and keep full translated tooltips', () => {
  const c = loadClient();
  vm.runInNewContext(clientFile('repos.js'), c);
  const row = { dirty: 9, changes: { modified: 2, untracked: 3, added: 1, deleted: 1, renamed: 1, conflicted: 1 } };
  const parts = c.gitChangeParts(row);
  assert.deepEqual(Array.from(parts, (part) => part[0]), ['C 1', 'M 2', 'A 1', 'D 1', 'R 1', 'U 3']);
  assert.equal(parts.find((part) => part[2] === 'untracked')[1], '3 untracked files (new, not added)');
  assert.equal(c.gitChangeParts({ dirty: 0 }).length, 0);
  assert.equal(c.gitChangeParts({ dirty: 2 })[0][0], '2 changed');
});
