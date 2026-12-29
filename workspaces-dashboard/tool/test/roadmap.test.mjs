// The Roadmap tab: it renders working/ROADMAP.md but never becomes a second
// place to edit. The Markdown stays the source; these tests watch the parser,
// the project anchors and the links back to the note and the repository.
//
//   node --test workspaces-dashboard/tool/test/

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { readNotes } from '../pages/shared/notes.mjs';
import { inline, matchRepo, parseRoadmapPage, renderRoadmapPage } from '../pages/roadmap/roadmap.mjs';

const ROADMAP = `# ROADMAP

Actualizado: 2026-12-03. Única lista de trabajo abierto; notas en [HANDOFF](HANDOFF.md).

P0: fecha o ingresos; P2: mejora.

## Prioritario

### Frozen App (\`code\\games\\Frozen\`)

- **Congelada** desde el cierre hasta el **1 ene 2027**.

## Mejoras (P2)

### Canarias Price Tracker (\`code\\web-app\\canarias\`)

- **Prioridad:** P2 — manual, sin tarea en segundo plano.
- **Estado (3 dic):** 89/89 pruebas con \`CPT_DATA_DIR\`.
- **Dueño:** revisar [panel](HANDOFF.md).
- **Bloqueado (dueño):** Worten responde 403.
`;

const rows = [{
  name: 'canarias', displayName: 'Canarias Price Tracker', webUrl: 'https://github.com/David7ce/canarias',
  local: 'D:\\W\\David7ce-user\\David7ce-code\\web-app\\canarias',
}];

test('roadmap_parser_keeps_groups_projects_priority_and_owner_state', () => {
  const model = parseRoadmapPage(ROADMAP);
  assert.equal(model.updated, '2026-12-03');
  assert.deepEqual(model.groups.map((group) => group.title), ['Prioritario', 'Mejoras (P2)']);
  assert.equal(model.stats.projects, 2);
  assert.deepEqual(model.stats.byPriority, { P0: 0, P1: 0, P2: 1, P3: 0, none: 1 });
  assert.equal(model.stats.owner, 1);
  assert.equal(model.stats.blocked, 1);
  assert.equal(model.stats.next, 0);

  const [frozen, canarias] = model.projects;
  assert.equal(frozen.priority, null);
  assert.equal(frozen.owner, false);
  assert.equal(canarias.priority, 'P2');
  assert.equal(canarias.summary, 'manual, sin tarea en segundo plano.');
  assert.equal(canarias.owner, true);
  assert.equal(canarias.blocked, true);
  assert.ok(canarias.items.every((item) => !item.priority), 'the priority line is the subtitle, not a fact row');
  assert.match(canarias.search, /cpt_data_dir/);
});

test('inline_markdown_is_safe_and_relative_notes_links_keep_working_from_dist', () => {
  assert.equal(inline('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(inline('**bold** and `code`'), '<strong>bold</strong> and <code>code</code>');
  assert.match(inline('[HANDOFF](HANDOFF.md)'), /href="\.\.\/working\/HANDOFF\.md"/);
  assert.match(inline('[repo](https://github.com/x)'), /href="https:\/\/github\.com\/x" target="_blank" rel="noopener"/);
  assert.match(inline('[bad](javascript:alert(1))'), /href="#"/);
});

test('a_project_path_matches_its_repo_by_the_last_two_segments', () => {
  const project = parseRoadmapPage(ROADMAP).projects.find((item) => item.id === 'canarias-price-tracker');
  assert.ok(project);
  assert.equal(matchRepo(project, rows, 'D:\\W')?.name, 'canarias');
  assert.equal(matchRepo(project, [], 'D:\\W'), null);
  assert.equal(matchRepo({ name: 'Canarias Price Tracker', path: null }, rows, 'D:\\W')?.name, 'canarias');
});

test('the_rendered_page_links_the_markdown_editor_and_every_project_anchor', () => {
  const html = renderRoadmapPage({ notes: [{ id: 'roadmap', markdown: ROADMAP }], rows, root: 'D:\\W', generatedAt: '2026-12-03 04:30 UTC' });
  for (const marker of ['<!--RM_', '<!--SHELL-->', '<!--PAGE_DATA-->', '<!--SHARED_CSS-->', '<!--SHARED_JS-->']) {
    assert.ok(!html.includes(marker), marker);
  }
  assert.match(html, /<a id="tabRoadmap" href="roadmap\.html" aria-current="page">/);
  // Two actions: the board, and the note in VS Code (falling back to the file itself).
  assert.match(html, /href="vscode:\/\/david7ce\.roadmap-board">Kanban</);
  assert.match(html, /<a class="rm-button" href="vscode:\/\/file\/[^"]*ROADMAP\.md" target="_blank" rel="noopener" data-fallback="\.\.\/working\/ROADMAP\.md" data-k="edit">/);
  assert.equal((html.match(/class="rm-button/g) ?? []).length, 2);
  assert.ok(!/data-k="openRaw"|data-k="openFolder"/.test(html));
  assert.match(html, /id="canarias-price-tracker"/);
  assert.match(html, /data-priority="P2"/);
  assert.match(html, /data-owner="true"/);
  assert.match(html, /data-blocked="true"/);
  assert.match(html, /href="vscode:\/\/file\/[^"]*canarias" target="_blank"/);
  assert.match(html, /href="https:\/\/github\.com\/David7ce\/canarias"/);
  assert.match(html, /data-k-placeholder="searchPlaceholder"/);
  assert.match(html, /const ROADMAP_META = \{/);
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
});

test('empty_roadmap_still_renders_without_inventing_projects', () => {
  const html = renderRoadmapPage({ notes: [], rows: [], root: 'D:\\W' });
  assert.match(html, /No hay proyectos abiertos en ROADMAP\.md/);
  assert.ok(!html.includes('undefined') && !html.includes('NaN'));
});

// The owner's notes live in a private nested repo: a public clone has none.
const REAL_ROADMAP = new URL('../../working/ROADMAP.md', import.meta.url);
const noPrivateNotes = !existsSync(REAL_ROADMAP) && 'no private notes in this clone';

test('the_real_roadmap_renders_its_open_projects', { skip: noPrivateNotes }, () => {
  const notes = readNotes();
  const model = parseRoadmapPage(notes.find((note) => note.id === 'roadmap').markdown);
  const html = renderRoadmapPage({ notes, rows: [], root: 'D:\\Workspaces', generatedAt: 'now' });
  assert.ok(model.stats.projects > 0, 'the parser finds open projects');
  assert.ok(html.includes(model.projects[0].name), 'the first open project reaches the page');
  assert.ok(!/undefined|<script>alert/.test(html));
});

// The fallback opens the Markdown only when no application took the vscode:// link.
function fallbackRun({ blur = false, hidden = false } = {}) {
  const source = readFileSync(new URL('../pages/roadmap/roadmap.js', import.meta.url), 'utf8');
  const fn = source.slice(source.indexOf('function armFallback'), source.indexOf('\n(() => {'));
  const listeners = {};
  const opened = [];
  let timer;
  const win = {
    addEventListener: (type, cb) => { listeners[type] = cb; },
    removeEventListener: (type) => { delete listeners[type]; },
    setTimeout: (cb) => { timer = cb; },
    open: (url) => opened.push(url),
  };
  const doc = { hidden, addEventListener: (type, cb) => { listeners[type] = cb; }, removeEventListener: (type) => { delete listeners[type]; } };
  const context = { win, doc };
  vm.runInNewContext(`${fn}\narmFallback('../working/ROADMAP.md', { win, doc });`, context);
  if (blur) listeners.blur();
  timer();
  return opened;
}

test('edit in VS Code falls back to the Markdown only when nothing answers', () => {
  assert.deepEqual(fallbackRun(), ['../working/ROADMAP.md']);
  assert.deepEqual(fallbackRun({ blur: true }), []);
  assert.deepEqual(fallbackRun({ hidden: true }), []);
});

test('a project without its own priority line takes the one in its group heading', () => {
  const model = parseRoadmapPage('# ROADMAP\n\n## Mejoras (P2)\n\n### Uno\n\n- **Estado:** algo.\n\n### Dos\n\n- **Prioridad:** P1. Propia.\n');
  const [uno, dos] = model.groups.flatMap((group) => group.projects);
  assert.equal(uno.priority, 'P2');
  assert.equal(dos.priority, 'P1');
});

test('a heading with an aside after the path keeps the name and the path apart', () => {
  const model = parseRoadmapPage('# ROADMAP\n\n## Mejoras (P2)\n\n### Eduka Music (`Eduka\app`; la web queda congelada)\n\n- **Estado:** algo.\n');
  const [project] = model.projects;
  assert.equal(project.name, 'Eduka Music');
  assert.equal(project.path, 'Eduka\app');
  assert.equal(project.aside, 'la web queda congelada');
});

test('archived_projects_stay_on_the_page_but_are_not_open_work', () => {
  const markdown = '# ROADMAP\n\n## Activo\n\n### Uno\n\n- **Estado:** algo.\n\n## Archivado\n\n### Viejo\n\n- **Dueño:** nada.\n';
  const model = parseRoadmapPage(markdown);
  assert.deepEqual(model.projects.map((project) => project.name), ['Uno']);
  assert.equal(model.stats.owner, 0);
  const html = renderRoadmapPage({ notes: [{ id: 'roadmap', markdown }], rows: [], root: 'D:\\W' });
  assert.match(html, /<details class="rm-group rm-archive"[\s\S]*Viejo/);
  assert.doesNotMatch(html, /id="viejo" data-project/);
});
