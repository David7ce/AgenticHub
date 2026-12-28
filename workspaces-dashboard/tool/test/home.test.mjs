// The Inicio page: the numbers it summarises and the page it renders.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';

import { renderHomePage, summarizeHome } from '../pages/home/home.mjs';
import { readNotes } from '../pages/shared/notes.mjs';

const note = (id, markdown) => ({ id, markdown });
const ROADMAP = `# ROADMAP

## Small Apps

### Music App
- **Dueño:** instalar.
- **Siguiente:** nada.

### RSS Reader
- **Dueño:** probar.

## Big apps

### Fitness App
Texto.
`;

test('summary_counts_repos', () => {
  const rows = [
    { remote: 'git@x', dirty: 2, ahead: 0 },
    { remote: 'git@y', dirty: 0, ahead: 3 },
    { remote: '', dirty: 0, ahead: 0 },
  ];
  assert.deepEqual(summarizeHome({ rows }).repos, { total: 3, dirty: 1, ahead: 1, noRemote: 1 });
});

test('summary_roadmap_counts_projects_and_owner_items', () => {
  const s = summarizeHome({ notes: [note('roadmap', ROADMAP)] });
  assert.deepEqual(s.roadmap, { open: 3, owner: 2, blocked: 0, projects: [
    { name: 'Music App', priority: null, owner: true, slug: 'music-app' },
    { name: 'RSS Reader', priority: null, owner: true, slug: 'rss-reader' },
    { name: 'Fitness App', priority: null, owner: false, slug: 'fitness-app' }] });
});

test('each subscription carries its quota reading and its tokens per project', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const base = { source: 'claude-code', agent: 'claude', model: 'claude-sonnet-5-5', user: 'Ana' };
  const rows = [
    { ...base, date: '2026-11-26', project: 'Web App', input_tokens: 100, output_tokens: 50, cache_write_tokens: 10 },
    { ...base, date: '2026-11-21', project: 'Web App', input_tokens: 1 },
    { ...base, date: '2026-11-20', project: 'Web App', input_tokens: 1000 },
    { ...base, date: '2026-11-27', project: 'Eduka', input_tokens: 3 },
    { date: '2026-11-27', agent: 'opencode', source: 'opencode', model: 'free-model (opencode)', input_tokens: 5 },
    { date: '2026-11-27', agent: 'codex', source: 'codex', model: 'gpt (openai)', input_tokens: 7 },
  ];
  const limits = {
    codex: { plan: 'plus', measuredAt: '2026-11-27T00:00:00Z', windows: [{ label: 'weekly', usedPercent: 29, windowMins: 10080 }] },
    claude: { plan: 'pro', window5h: { tokens: 10, quota: 10 }, week: { tokens: 160, quota: 160 }, reference: { week: 800 } },
    goPlan: 'go',
    subscription: { goModels: [], goManual: null },
  };
  const { usage } = summarizeHome({ usageRows: rows, limits, now });
  // The glance keeps the subscriptions the owner watches: Codex is left out.
  assert.deepEqual(usage.map((i) => [i.agent, i.plan, i.period]), [['claude', 'pro', 'week'], ['opencode', 'go', 'month'], ['zen', null, 'week']]);
  const [claude, go, zen] = usage;
  assert.equal(zen.agent, 'zen');
  assert.equal(claude.window, null);
  assert.deepEqual(claude.estimate, { pct: 0.2, kind: 'reference' });
  assert.deepEqual(claude.by, [{ user: 'Ana', project: 'Web App', week: 161, total: 1161 }, { user: 'Ana', project: 'Eduka', week: 3, total: 3 }]);
  assert.deepEqual([go.window, go.estimate, go.by], [null, null, []], 'a plan without use still has its row');
});

test('empty_ledger_and_null_limits_do_not_throw', () => {
  const s = summarizeHome({});
  assert.deepEqual(s.repos, { total: 0, dirty: 0, ahead: 0, noRemote: 0 });
  assert.deepEqual(s.roadmap, { open: 0, owner: 0, blocked: 0, projects: [] });
  assert.deepEqual(s.usage, []);
  const html = renderHomePage(s);
  assert.ok(!html.includes('NaN') && !html.includes('undefined'));
});

test('repo_rows_carry_identity_and_leave_out_reference_clones', () => {
  const s = summarizeHome({ rows: [
    { owner: 'Ana', project: 'Web App', name: 'atlas', displayName: 'Atlas', dirty: 2, ahead: 0, remote: '' },
    { owner: 'Ana', project: 'Git Clone', name: 'x', dirty: 1, ahead: 1, remote: 'r' },
  ] });
  assert.deepEqual(s.repoRows, [{ user: 'Ana', project: 'Web App', repo: 'Atlas', dirty: true, ahead: false, noRemote: true }]);
});

test('missing_roadmap_note_counts_zero', () => {
  const s = summarizeHome({ notes: [note('roadmap', '_No se encontró `ROADMAP.md`._')] });
  assert.deepEqual(s.roadmap, { open: 0, owner: 0, blocked: 0, projects: [] });
});

test('home_links_the_roadmap_page_and_keeps_the_markdown_notes_one_click_away', () => {
  const html = renderHomePage(summarizeHome({}));
  for (const file of ['ROADMAP.md', 'HANDOFF.md', 'JOURNAL.md']) {
    assert.ok(html.includes(`href="working/${file}"`), file);
  }
  assert.ok(html.includes('href="dist/roadmap.html"'), 'the rendered Roadmap page');
  assert.ok(!html.includes('notes.html'));
  assert.match(html, /id="notesEditor" href="vscode:\/\/file\/[^"]+"/, 'VS Code shortcut to the notes folder');
});

// The owner's notes live in a private nested repo: a public clone has none.
const REAL_ROADMAP = new URL('../../working/ROADMAP.md', import.meta.url);
const noPrivateNotes = !existsSync(REAL_ROADMAP) && 'no private notes in this clone';

test('the real roadmap still yields projects for Inicio', { skip: noPrivateNotes }, () => {
  const summary = summarizeHome({ notes: readNotes() });
  assert.ok(summary.roadmap.open > 0, 'the parser finds open projects');
  for (const project of summary.roadmap.projects) {
    assert.ok(project.name && !/undefined/.test(project.name), project.name);
  }
});

test('home_has_no_folders_or_published_sections', () => {
  const html = renderHomePage(summarizeHome({}));
  assert.ok(!html.includes('file:///D:/Workspaces/'));
  assert.ok(!/Carpetas|Publicado|Git-clones|\bWorks\b/.test(html));
});

test('home has one place for AI usage: no weekly section', () => {
  const html = renderHomePage(summarizeHome({}));
  assert.ok(!/weekly/i.test(html));
  assert.equal((html.match(/id="meters"/g) ?? []).length, 1);
});

test('home_links_cards_to_pages_through_dist', () => {
  const html = renderHomePage(summarizeHome({}));
  for (const href of ['dist/index.html', 'dist/ai-usage.html', 'dist/roadmap.html', 'working/ROADMAP.md']) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
  assert.match(html, /<a id="brandHome" class="brand" href="index\.html" aria-current="page"/);
  assert.match(html, /href="dist\/shared\/home\/home\.css\?v=[0-9a-f]{10}"/);
  assert.match(html, /src="dist\/shared\/home\/home\.js\?v=[0-9a-f]{10}"/);
});

test('home_data_block_parses_and_escapes_script_end', () => {
  const html = renderHomePage({ ...summarizeHome({}), generatedAt: '</script>x' });
  const data = html.match(/<script>\s*(const CATALOG = [\s\S]*?);\s*<\/script>/)[1];
  assert.doesNotThrow(() => new Function(`${data}; return HOME;`)());
  assert.ok(!html.includes('</script>x'));
});

test('home_script_parses_and_has_matching_copy_keys', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../pages/home/home.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(source));
  const html = readFileSync(new URL('../pages/home/home.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-k="(\w+)"/g)].map((m) => m[1]);
  for (const lang of ['es', 'en', 'pt', 'fr']) {
    const block = source.slice(source.indexOf(`  ${lang}: {`), source.indexOf('  },', source.indexOf(`  ${lang}: {`)));
    for (const key of keys) assert.ok(new RegExp(`\\b${key}:`).test(block), `${lang} copy has ${key}`);
  }
});
