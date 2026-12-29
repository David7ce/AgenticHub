// roadmap.mjs — read `working/ROADMAP.md` and render the Roadmap tab.
//
// The Markdown file is still the only editable copy: agents read and diff it,
// the owner edits it in VS Code, and this module runs at build time to produce
// `dist/roadmap.html`. Nothing here writes the roadmap; there is no second
// ledger to keep in sync. The page only adds navigation, a priority filter and
// links to the note, the repository and the editor.

import { join } from 'node:path';

import { readPageAsset, renderDocument, vscodeHref } from '../shared/document.mjs';
import { WORKING_DIR } from '../shared/notes.mjs';

const escapeHtml = (text) => String(text ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Accent-insensitive comparison used for slugs, search and project names. */
export const fold = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function slugify(text) {
  return fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
}

const plain = (text) => String(text ?? '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[`*]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

function rewriteHref(href) {
  if (/^(?:javascript|data|vbscript):/i.test(href)) return '#';
  if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(href)) return href;
  return `../working/${href.replace(/^\.\//, '')}`;
}

/** Inline Markdown subset used by the notes: code, links, bold and italics. */
export function inline(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const target = rewriteHref(href);
    const external = /^https?:/i.test(href);
    return `<a href="${target}"${external ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  return html;
}

/** Paragraphs and simple lists, for the roadmap introduction. */
function renderBlocks(markdown) {
  const out = [];
  let paragraph = [];
  let list = [];
  const flushParagraph = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) out.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of String(markdown ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flushList(); flushParagraph(); continue; }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) { flushParagraph(); list.push(bullet[1]); continue; }
    flushList();
    paragraph.push(line);
  }
  flushList();
  flushParagraph();
  return out.join('\n');
}

const OWNER = /due[nñ]o/i;
const BLOCKED = /^bloque/i;
const NEXT = /^siguiente/i;

function parseBody(lines) {
  const items = [];
  const notes = [];
  let current = null;
  let note = [];
  const flushNote = () => {
    const text = note.join(' ').trim();
    if (text) notes.push(text);
    note = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { current = null; flushNote(); continue; }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      current = { text: bullet[1].trim() };
      items.push(current);
      flushNote();
      continue;
    }
    if (current) current.text += ` ${line}`;
    else note.push(line);
  }
  flushNote();

  const parsed = items.map(({ text }) => {
    const match = /^\*\*(.+?):\*\*\s*([\s\S]*)$/.exec(text);
    const label = match ? match[1].trim() : null;
    const value = (match ? match[2] : text).trim();
    const key = label ? fold(label.split('(')[0].replace(/:$/, '').trim()) : '';
    return {
      label,
      value,
      key,
      className: key ? slugify(key) : 'note',
      owner: label ? OWNER.test(label) : false,
      blocked: key ? BLOCKED.test(key) : false,
      next: key ? NEXT.test(key) : false,
      priority: key === 'prioridad',
    };
  });
  return { items: parsed, notes };
}

const DEADLINE = /\b(?:antes del?|hasta(?: el)?|vence(?: el)?|cierre(?: el)?|fecha(?: límite)?)\s*:?\s+(\d{4}-\d{2}-\d{2})\b/i;

function titleParts(raw) {
  // `Name (`path`)` or `Name (`path`; aside)`: the aside is context, not part of the name.
  const [, name, path, aside] = /^(.*?)\s*(?:\(`([^`]+)`(?:\s*[;,]\s*([^)]*))?\))?\s*$/.exec(raw) ?? [];
  return { name: plain(name ?? raw), path: path ?? null, aside: aside ? plain(aside) : '' };
}

/** Split the roadmap into its introduction, sections and project cards. */
export function parseRoadmapPage(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const groups = [];
  const intro = [];
  let group = null;
  let project = null;
  const updated = /Actualizado:\s*(\d{4}-\d{2}-\d{2})/i.exec(markdown ?? '')?.[1] ?? null;

  for (const line of lines) {
    const second = /^##\s+(.+)$/.exec(line);
    if (second) {
      project = null;
      group = { title: second[1].trim(), lines: [], projects: [] };
      groups.push(group);
      continue;
    }
    const third = /^###\s+(.+)$/.exec(line);
    if (third) {
      project = { title: third[1].trim(), lines: [] };
      if (!group) {
        group = { title: '', lines: [], projects: [] };
        groups.push(group);
      }
      group.projects.push(project);
      continue;
    }
    if (/^#\s+/.test(line)) { project = null; group = null; continue; }
    if (project) project.lines.push(line);
    else if (group) group.lines.push(line);
    else intro.push(line);
  }

  const seen = new Map();
  const projects = [];
  const sections = groups.map((entry, index) => {
    // `## Archivado` keeps closed work readable without counting it as open.
    const archived = /^archivad/i.test(entry.title);
    const items = entry.projects.map((rawProject) => {
      const { name, path, aside } = titleParts(rawProject.title);
      const body = parseBody(rawProject.lines);
      const priorityItem = body.items.find((item) => item.priority);
      const rawPriority = priorityItem ? plain(priorityItem.value) : '';
      const priorityMatch = /^(P[0-3])\b\s*[—.:–-]*\s*(.*)$/.exec(rawPriority);
      // A project without its own `Prioridad:` line takes the group's, e.g. `## Mejoras (P2)`.
      // ...or one in its own title, `### Name — P1`, or the group's, e.g. `## Mejoras (P2)`.
      const priority = priorityMatch?.[1] ?? /—\s*(P[0-3])\b/.exec(rawProject.title)?.[1]
        ?? /\b(P[0-3])\b/.exec(entry.title)?.[1] ?? null;
      const summary = priorityMatch ? priorityMatch[2].trim() : '';
      const base = slugify(name);
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      const id = count === 1 ? base : `${base}-${count}`;
      const visibleItems = body.items.filter((item) => !item.priority);
      const search = fold([name, path ?? '', summary,
        ...visibleItems.flatMap((item) => [plain(item.label ?? ''), plain(item.value)]),
        ...body.notes.map(plain)].join(' '));
      const project = {
        id,
        name,
        path,
        aside,
        priority,
        summary,
        owner: body.items.some((item) => item.owner),
        blocked: body.items.some((item) => item.blocked),
        next: body.items.some((item) => item.next),
        due: body.items.map((item) => DEADLINE.exec(item.value)?.[1]).find(Boolean) ?? null,
        items: visibleItems,
        notes: body.notes,
        search,
      };
      if (!archived) projects.push(project);
      return project;
    });
    return { id: `group-${index + 1}`, title: entry.title, archived, lines: entry.lines, projects: items };
  });

  const byPriority = { P0: 0, P1: 0, P2: 0, P3: 0, none: 0 };
  for (const project of projects) {
    if (project.priority) byPriority[project.priority] += 1;
    else byPriority.none += 1;
  }
  return {
    updated,
    intro: renderBlocks(intro.join('\n')),
    groups: sections.filter((section) => section.projects.length || section.title),
    projects,
    stats: {
      projects: projects.length,
      owner: projects.filter((project) => project.owner).length,
      blocked: projects.filter((project) => project.blocked).length,
      next: projects.filter((project) => project.next).length,
      due: projects.filter((project) => project.due).length,
      byPriority,
    },
  };
}

const normalizePath = (value) => String(value ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();

/**
 * A project path in the roadmap is a short alias (`code\web-app\...`), while a
 * repo row stores the absolute folder. Match the full path, then its last two
 * segments; a matching folder name alone is only used when the roadmap omits a
 * path. Ambiguous matches stay unlinked instead of pointing at the wrong repo.
 */
export function matchRepo(project, rows = [], root = '') {
  if (!project) return null;
  const full = normalizePath(project.path ?? project.name);
  const base = normalizePath(root);
  const needle = project.path ? full : '';
  const tail = needle.split('/').filter(Boolean).slice(-2).join('/');
  let best = null;
  let bestScore = 0;
  let ties = 0;
  for (const row of rows) {
    if (!row?.local) continue;
    const local = normalizePath(row.local);
    const rel = base && local.startsWith(`${base}/`) ? local.slice(base.length + 1) : local;
    const name = normalizePath(row.name ?? '');
    const display = fold(row.displayName ?? '');
    let score = 0;
    if (needle) {
      if (rel === needle) score = 100;
      else if (rel.endsWith(`/${needle}`)) score = 80;
      else if (tail && rel.endsWith(`/${tail}`)) score = 50;
    } else if (name === full || (display && display === fold(project.name))) {
      score = 40;
    }
    if (score > bestScore) { best = row; bestScore = score; ties = 1; }
    else if (score && score === bestScore) ties += 1;
  }
  return bestScore && ties === 1 ? best : null;
}

function repoLinks(project, rows, root) {
  const repo = matchRepo(project, rows, root);
  if (!repo) return '';
  const links = [];
  if (repo.local) links.push(`<a href="${escapeHtml(vscodeHref(repo.local))}" target="_blank" rel="noopener" data-k="openRepo">VS Code</a>`);
  if (repo.webUrl) links.push(`<a href="${escapeHtml(repo.webUrl)}" target="_blank" rel="noopener" data-k="openGitHub">GitHub</a>`);
  return links.length ? `<span class="rm-repo-links">${links.join('')}</span>` : '';
}

function renderProject(project, rows, root) {
  const badges = [
    project.priority ? `<span class="rm-badge priority ${project.priority.toLowerCase()}">${project.priority}</span>` : '',
    project.owner ? '<span class="rm-badge owner" data-k="badgeOwner">Dueño</span>' : '',
    project.blocked ? '<span class="rm-badge blocked" data-k="badgeBlocked">Bloqueado</span>' : '',
    project.due ? `<span class="rm-badge due">${escapeHtml(project.due)}</span>` : '',
  ].join('');
  const path = project.path ? `<code class="rm-path">${escapeHtml(project.path)}</code>` : '';
  const facts = project.items.map((item) => `<div class="rm-fact rm-fact-${escapeHtml(item.className)}">
      ${item.label ? `<dt>${inline(item.label)}</dt>` : ''}
      <dd>${inline(item.value)}</dd>
    </div>`).join('');
  const notes = project.notes.map((note) => `<p class="rm-text">${inline(note)}</p>`).join('');
  return `<article class="rm-project" id="${escapeHtml(project.id)}" data-project data-priority="${escapeHtml(project.priority ?? 'none')}" data-owner="${project.owner}" data-blocked="${project.blocked}" data-search="${escapeHtml(project.search)}">
    <header class="rm-project-head">
      <div class="rm-project-title">
        <h3><a href="#${escapeHtml(project.id)}">${inline(project.name)}</a></h3>
        ${path}
        ${project.aside ? `<span class="rm-aside">${escapeHtml(project.aside)}</span>` : ''}
      </div>
      <div class="rm-project-badges">${badges}${repoLinks(project, rows, root)}</div>
    </header>
    ${project.summary ? `<p class="rm-summary">${inline(project.summary)}</p>` : ''}
    ${facts ? `<dl class="rm-facts">${facts}</dl>` : ''}
    ${notes}
  </article>`;
}

function renderGroups(model, rows, root) {
  return model.groups.map((group) => {
    const cards = group.projects.map((project) => renderProject(project, rows, root)).join('\n');
    // Closed work: folded, and without `data-project`, so filters and counts skip it.
    if (group.archived) {
      return `<details class="rm-group rm-archive" id="${escapeHtml(group.id)}">
    <summary>${inline(group.title)} <span class="rm-group-count">${group.projects.length}</span></summary>
    ${group.lines.some((line) => line.trim()) ? `<div class="card rm-group-notes">${renderBlocks(group.lines.join('\n'))}</div>` : ''}
    ${cards.replaceAll(' data-project data-priority=', ' data-priority=')}
  </details>`;
    }
    // Loose bullets under a group heading (e.g. work in progress) render as one card.
    const notes = group.lines.some((line) => line.trim())
      ? `<div class="card rm-group-notes">${renderBlocks(group.lines.join('\n'))}</div>` : '';
    const count = group.projects.length
      ? `<span class="rm-group-count" data-group-count>${group.projects.length}</span>` : '';
    return `<section class="rm-group" id="${escapeHtml(group.id)}">
    <div class="rm-group-head">
      <h2>${inline(group.title || 'Proyectos')}</h2>
      ${count}
    </div>
    ${notes}
    ${cards}
  </section>`;
  }).join('\n');
}

function renderPriorityChips(model) {
  const counts = model.stats.byPriority;
  const entries = [
    ['all', 'Todas', model.stats.projects, 'all'],
    ['P0', 'P0', counts.P0, null],
    ['P1', 'P1', counts.P1, null],
    ['P2', 'P2', counts.P2, null],
    ['P3', 'P3', counts.P3, null],
    ['none', 'Sin prioridad', counts.none, 'noPriority'],
  ];
  return entries.map(([value, text, count, key]) =>
    `<button type="button" class="rm-chip" data-priority="${value}" aria-pressed="${value === 'all'}"><span${key ? ` data-k="${key}"` : ''}>${text}</span> <span class="rm-chip-count">${count}</span></button>`).join('');
}

function renderNav(model) {
  const links = model.groups.filter((group) => group.projects.length && !group.archived).map((group) =>
    `<a href="#${escapeHtml(group.id)}">${inline(group.title || 'Proyectos')} <span data-nav-count>${group.projects.length}</span></a>`);
  return links.length ? `<nav class="rm-nav" aria-label="Proyectos">${links.join('')}</nav>` : '';
}

function renderStats(model) {
  const stats = [
    ['projects', model.stats.projects, 'statProjects', 'Proyectos abiertos'],
    ['owner', model.stats.owner, 'statOwner', 'Esperan al dueño'],
    ['blocked', model.stats.blocked, 'statBlocked', 'Bloqueados'],
    ['next', model.stats.next, 'statNext', 'Con siguiente paso'],
  ];
  return `<section class="rm-stats" aria-label="Resumen">${stats.map(([key, value, label, text]) =>
    `<div class="card rm-stat"><b data-stat="${key}">${value}</b><span data-k="${label}">${text}</span></div>`).join('')}</section>`;
}

/**
 * One action: edit the note in VS Code. `target="_blank"` lets a host that
 * embeds the page (VS Code's own preview) hand the link to the system instead
 * of navigating its frame; `data-fallback` is what roadmap.js opens when no
 * application takes the link.
 */
function renderActions() {
  // Opens the board of the VS Code extension: a page opened from disk cannot save.
  return `<a class="rm-button primary" href="vscode://david7ce.roadmap-board">Kanban</a><a class="rm-button" href="${escapeHtml(vscodeHref(join(WORKING_DIR, 'ROADMAP.md')))}" target="_blank" rel="noopener" data-fallback="../working/ROADMAP.md" data-k="edit">Editar en VS Code</a>`;
}

/** `dist/roadmap.html`, built from the private note at build time. */
export function renderRoadmapPage({ notes = [], rows = [], root = '', generatedAt = '' } = {}) {
  const markdown = notes.find((note) => note.id === 'roadmap')?.markdown ?? '';
  const model = parseRoadmapPage(markdown);
  const content = model.groups.some((group) => group.projects.length)
    ? renderGroups(model, rows, root)
    : '<p class="empty" data-k="noProjects">No hay proyectos abiertos en ROADMAP.md.</p>';
  return renderDocument(readPageAsset('roadmap/roadmap.html'), 'roadmap', {
    page: ['roadmap/roadmap.css', 'roadmap/roadmap.js'],
    data: {
      ROADMAP_META: {
        generatedAt,
        updated: model.updated,
        total: model.stats.projects,
        owner: model.stats.owner,
        blocked: model.stats.blocked,
        byPriority: model.stats.byPriority,
      },
    },
    slots: {
      '<!--RM_ACTIONS-->': renderActions(),
      '<!--RM_STATS-->': renderStats(model),
      '<!--RM_PRIORITIES-->': renderPriorityChips(model),
      '<!--RM_NAV-->': renderNav(model),
      '<!--RM_INTRO-->': model.intro,
      '<!--RM_GROUPS-->': content,
      '<!--RM_UPDATED-->': escapeHtml(model.updated ?? '—'),
      '<!--RM_BUILT-->': escapeHtml(generatedAt || '—'),
    },
  });
}
