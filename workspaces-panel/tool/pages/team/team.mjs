// team.mjs — render the Equipo tab: who directs, who works, and how the queue is doing.
//
// The data comes from data.mjs (roles/lead, the task queue and runs.jsonl). The
// page is rendered once at build time in Spanish; team.js only swaps the labels
// for English. Nothing on the page starts or changes a task.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { PROJECTS_DIR } from '../../core/paths.mjs';
import { readPageAsset, renderDocument } from '../shared/document.mjs';
import { TASK_STATES, WORKER_ROLES } from './data.mjs';

/** The diagrams are the ones the public READMEs show: one source, embedded at build time. */
export const ASSETS_DIR = join(dirname(PROJECTS_DIR), 'assets');

const esc = (text) => String(text ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Spanish labels rendered into the page; team.js holds both languages. */
const ES = {
  queued: 'En cola', running: 'En marcha', review: 'En revisión', done: 'Hecha', blocked: 'Bloqueada', cancelled: 'Anulada',
  default: 'Por defecto · tarifa plana', mechanical: 'Trabajo mecánico', escalation: 'Escalada y riesgo',
  reader: 'Resume informes y diffs', reviewer: 'Revisa tareas de riesgo',
  scopeUser: 'usuario', scopeProject: 'proyecto', scopePlugin: 'plugin',
};

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

export function formatTokens(n) {
  if (!n) return '—';
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n);
}

const usd = (n) => (n ? `$${n.toFixed(n < 1 ? 3 : 2)}` : '—');
const modelLabel = (model) => esc(model ? String(model).replace(/^opencode-go\//, '') : '—');

function metrics(stats) {
  if (!stats?.runs) return '<p class="tm-quiet" data-k="noRuns">Sin ejecuciones en el periodo.</p>';
  const money = stats.cost ? `<div><dt data-k="cost">Coste</dt><dd>${usd(stats.cost)}</dd></div>` : '';
  const list = stats.listCost ? `<div><dt data-k="listCost">Precio de lista</dt><dd>${usd(stats.listCost)}</dd></div>` : '';
  return `<dl class="tm-metrics">
      <div><dt data-k="runs">Ejecuciones</dt><dd>${stats.runs}</dd></div>
      <div><dt data-k="outcome">OK · fallo · bloqueo</dt><dd><span class="tm-ok">${stats.ok}</span> · <span class="tm-bad">${stats.failed}</span> · <span class="tm-warn">${stats.blocked}</span></dd></div>
      <div><dt data-k="median">Mediana</dt><dd>${formatDuration(stats.medianMs)}</dd></div>
      <div><dt data-k="tokens">Tokens</dt><dd>${formatTokens(stats.tokens)}</dd></div>${money}${list}
    </dl>`;
}

/** Spend of the lead or a subagent, from its transcripts: tokens on the Pro plan, no money. */
export function usageMetrics(usage) {
  if (!usage?.messages) return '<p class="tm-quiet" data-k="noUsage">Sin uso en el periodo.</p>';
  return `<dl class="tm-metrics">
      <div><dt data-k="sessions">Sesiones</dt><dd>${usage.sessions}</dd></div>
      <div><dt data-k="messages">Mensajes</dt><dd>${usage.messages}</dd></div>
      <div><dt data-k="workTokens">Tokens sin caché</dt><dd>${formatTokens(usage.tokens)}</dd></div>
      <div><dt data-k="cacheRead">Lectura de caché</dt><dd>${formatTokens(usage.cacheRead)}</dd></div>
    </dl>`;
}

function workerCard(worker, stats, step) {
  const brand = worker.agent === 'opencode' ? 'opencode' : 'claude';
  return `<article class="tm-node tm-worker tm-${brand}" data-role="${esc(worker.role)}">
    <header><span class="tm-step">${step}</span><h4>${worker.agent === 'opencode' ? 'OpenCode' : `Claude ${esc(worker.model)}`}</h4></header>
    <p class="tm-model"><code>${modelLabel(worker.model)}</code></p>
    <p class="tm-use" data-k="${esc(worker.use)}">${esc(ES[worker.use])}</p>
    ${metrics(stats)}
  </article>`;
}

function helperCard(helper, usage) {
  const known = helper.name in ES;
  return `<article class="tm-node tm-helper tm-claude">
    <header><h4>${esc(helper.name)}</h4><span class="tm-badge">${esc(helper.model ?? '—')}</span></header>
    <p class="tm-use"${known ? ` data-k="${esc(helper.name)}"` : ''}>${esc(known ? ES[helper.name] : helper.description)}</p>
    ${usageMetrics(usage)}
  </article>`;
}

export function renderOrg(team) {
  const { roles, runs } = team;
  const spend = team.leadUsage?.roles ?? {};
  const workers = roles.workers.map((w, i) => workerCard(w, runs[w.role], i + 1)).join('\n');
  const helpers = roles.helpers.length
    ? roles.helpers.map((h) => helperCard(h, spend[h.name])).join('\n')
    : '<p class="tm-quiet" data-k="noHelpers">Sin subagentes definidos.</p>';
  const others = Object.values(runs).filter((r) => !WORKER_ROLES.includes(r.role));
  const otherBlock = others.length
    ? `<p class="note tm-others"><span data-k="otherRoles">Otras ejecuciones de la cola</span>: ${others
      .map((r) => `<code>${esc(r.role)}</code> ${r.runs}`).join(' · ')}</p>`
    : '';
  return `<section class="card tm-org" aria-labelledby="tmOrgTitle">
  <div class="section-head"><h2 id="tmOrgTitle" data-k="orgTitle">Organigrama</h2>
    <span class="note"><span data-k="periodLabel">Métricas de los últimos</span> ${team.days} <span data-k="days">días</span></span></div>
  <div class="tm-tree">
    <article class="tm-node tm-owner"><header><h4 data-k="owner">Dueño</h4></header>
      <p class="tm-use" data-k="ownerUse">Decide, amplía permisos y acepta con tasks accept --commit</p></article>
    <div class="tm-link" aria-hidden="true"></div>
    <article class="tm-node tm-lead tm-claude"${roles.available ? '' : ' data-missing'}${team.leadParked ? ' data-parked' : ''}>
      <header><h4 data-k="lead">Jefe de proyecto</h4><span class="tm-badge">${esc(roles.lead.model)} · ${esc(roles.lead.effort)}${team.leadParked ? ' · <span data-k="parked">aparcado</span>' : ''}</span></header>
      <p class="tm-use" data-k="leadUse">Decide qué y cuándo está hecho; no edita ni acepta.</p>
      <p class="note"><span data-k="fallback">Plan B</span>: <code>${esc(roles.lead.fallback)}</code> · <code>hubctl lead --herdr</code></p>
      ${team.leadParked ? '<p class="note" data-k="leadParked">Aparcado desde el 7 dic: la cola funciona sin jefe. Se retoma con hubctl lead --herdr.</p>' : ''}
      ${usageMetrics(spend.lead)}
      <p class="note" data-k="planNote">Plan Pro: tokens de sus sesiones, no dinero; cada subagente, en su tarjeta.</p>
    </article>
    <div class="tm-link" aria-hidden="true"></div>
    <div class="tm-branches">
      <div class="tm-branch">
        <h3 data-k="helpersTitle">Subagentes del jefe</h3>
        <div class="tm-row">${helpers}</div>
      </div>
      <div class="tm-branch">
        <h3 data-k="workersTitle">Ejecutores · microVM sbx</h3>
        <div class="tm-row tm-ladder">${workers}</div>
        <p class="note" data-k="ladderNote">Cada peldaño tiene 2 intentos; luego la tarea sube al siguiente. Tras Sonnet queda para el dueño. Un bloqueo de consentimiento no se reintenta.</p>
      </div>
    </div>
  </div>
  ${otherBlock}
</section>`;
}

export function renderStats(team) {
  const q = team.queue;
  const totalRuns = Object.values(team.runs).reduce((sum, r) => sum + r.runs, 0);
  const stat = (key, label, value) => `<p class="card tm-stat"><b>${value}</b><span data-k="${key}">${label}</span></p>`;
  return `<div class="tm-stats">
  ${stat('statActive', 'En cola o en marcha', q.counts.queued + q.counts.running)}
  ${stat('statOwner', 'Esperan al dueño', q.waitingOwner)}
  ${stat('statEscalated', 'Escaladas', q.escalated)}
  ${stat('statRuns', `Ejecuciones (${team.days} d)`, totalRuns)}
</div>`;
}

export function renderQueue(team) {
  const q = team.queue;
  const chips = TASK_STATES.map((s) => `<span class="tm-state tm-state-${s}"><span data-k="${s}">${ES[s]}</span> <b>${q.counts[s]}</b></span>`).join('');
  const error = team.tasksError
    ? `<p class="note tm-bad"><span data-k="tasksError">No se pudo leer la cola</span>: ${esc(team.tasksError)}</p>` : '';
  const body = q.rows.length
    ? `<div class="table-wrap"><table class="tm-table">
  <thead><tr><th data-k="colTask">Tarea</th><th data-k="colRepo">Repo</th><th data-k="colWorker">Ejecutor</th><th data-k="colState">Estado</th><th data-k="colAttempts">Intentos</th><th data-k="colCreated">Creada</th></tr></thead>
  <tbody>${q.rows.map((r) => `<tr>
    <td><span class="tm-title">${esc(r.title)}</span><code class="tm-id">${esc(r.id)}</code></td>
    <td>${esc(r.repo)}</td>
    <td><code>${esc(r.role)}</code>${r.escalated ? ' <span class="tm-flag" data-k="escalated">escalada</span>' : ''}</td>
    <td><span class="tm-state tm-state-${esc(r.state)}" data-k="${esc(r.state)}">${esc(ES[r.state] ?? r.state)}</span>${r.needsOwner ? ' <span class="tm-flag tm-bad" data-k="needsOwner">dueño</span>' : ''}</td>
    <td class="num">${r.attempts}</td>
    <td class="num">${esc(String(r.createdAt ?? '').replace('T', ' ').replace(/:\d\dZ$/, ''))}</td>
  </tr>`).join('')}</tbody></table></div>`
    : '<p class="empty" data-k="noTasks">La cola está vacía.</p>';
  const hidden = q.hiddenClosed
    ? `<p class="note tm-quiet"><b>${q.hiddenClosed}</b> <span data-k="closedHidden">cerradas hace más de un día; el historial sigue en hub.db, en las evidencias y en el JOURNAL.</span></p>`
    : '';
  return `<section class="card tm-queue" aria-labelledby="tmQueueTitle">
  <div class="section-head"><h2 id="tmQueueTitle" data-k="queueTitle">Cola de tareas</h2><span class="note">${q.shown ?? q.total} <span data-k="tasksTotal">tareas</span></span></div>
  <div class="tm-states">${chips}</div>
  ${error}${body}${hidden}
</section>`;
}

const CLIENTS = [['claude', 'Claude Code'], ['opencode', 'OpenCode'], ['codex', 'Codex']];
const SCOPE_KEY = { user: 'scopeUser', project: 'scopeProject', plugin: 'scopePlugin' };

/** The MCP servers each client has configured: a collapsed card, so the queue stays the first thing on the page. */
export function renderMcp(team) {
  const mcp = team.mcp;
  if (!mcp) return '';
  const cell = (server, client) => {
    const c = server.clients[client];
    if (!c) return '<td class="tm-none">—</td>';
    const scopes = c.scopes.map((s) => `<span data-k="${SCOPE_KEY[s] ?? 'scopeUser'}">${esc(ES[SCOPE_KEY[s]] ?? s)}</span>`).join(' · ');
    return `<td class="${c.enabled ? 'tm-on' : 'tm-off'}">${c.enabled ? '✓' : '<span data-k="mcpOff">apagado</span>'} <span class="tm-scope">${scopes}</span></td>`;
  };
  const rows = mcp.servers.map((s) => `<tr>
    <td><code>${esc(s.name)}</code></td>
    <td><span data-k="${s.transport === 'remote' ? 'mcpRemote' : 'mcpLocal'}">${s.transport === 'remote' ? 'remoto' : 'local'}</span></td>
    ${CLIENTS.map(([id]) => cell(s, id)).join('')}
  </tr>`).join('');
  const body = mcp.available
    ? `<div class="table-wrap"><table class="tm-table">
  <thead><tr><th data-k="mcpColServer">Servidor</th><th data-k="mcpColType">Tipo</th>${CLIENTS.map(([, label]) => `<th>${label}</th>`).join('')}</tr></thead>
  <tbody>${rows}</tbody></table></div>
  <p class="note tm-quiet" data-k="mcpNote">Lo que hay configurado, no si responde ahora: /mcp en Claude Code y hubctl doctor lo comprueban. Solo nombres, tipo y ámbito; nunca comandos, URL ni claves. Los conectores de claude.ai no están en ningún fichero y no salen aquí.</p>`
    : '<p class="empty" data-k="mcpNone">No hay servidores MCP configurados.</p>';
  return `<section class="card tm-mcp" aria-labelledby="tmMcpTitle">
  <div class="section-head"><h2 id="tmMcpTitle" data-k="mcpTitle">Servidores MCP</h2><span class="note">${mcp.servers.length} <span data-k="mcpServers">servidores</span> · ${mcp.clients.length} <span data-k="mcpClients">clientes</span></span></div>
  <details class="tm-more tm-mcp-list">
    <summary data-k="mcpShow">Ver quién tiene cada uno</summary>
    ${body}
  </details>
</section>`;
}

/** An SVG as a data URI: its styles and ids stay isolated from the page and from each other. */
function diagram(assetsDir, name, altKey, alt) {
  let svg;
  try { svg = readFileSync(join(assetsDir, name)); }
  catch { return `<p class="tm-quiet"><span data-k="noDiagram">Falta el diagrama</span> <code>${esc(name)}</code></p>`; }
  return `<div class="tm-figure"><img src="data:image/svg+xml;base64,${svg.toString('base64')}" data-alt="${altKey}" alt="${esc(alt)}"></div>`;
}

export function renderHow(assetsDir = ASSETS_DIR) {
  return `<section class="card tm-how" aria-labelledby="tmHowTitle">
  <div class="section-head"><h2 id="tmHowTitle" data-k="howTitle">Cómo funciona</h2></div>
  <h3 data-k="howTask">El recorrido de una tarea</h3>
  <p class="note" data-k="howTaskText">Se la pides al hub desde el chat o con hubctl; pasa el permiso de consent.json, un agente la hace en su propio worktree y solo tú la aceptas. La microVM es opcional en el hub; la escalera de ejecutores del organigrama sí la usa (tasks run --sandbox).</p>
  ${diagram(assetsDir, 'agentichub-how-it-works.svg', 'howTaskAlt', 'Recorrido de una tarea en AgenticHub')}
  <h3 data-k="howPanel">De dónde saca los datos este panel</h3>
  <p class="note" data-k="howPanelText">Las páginas son estáticas: muestran lo que había en la última actualización (node workspaces-panel/tool/cli.mjs refresh).</p>
  ${diagram(assetsDir, 'agentichub-panel.svg', 'howPanelAlt', 'Fuentes de datos de cada pestaña del panel')}
  <details class="tm-more">
    <summary data-k="howEnvironment">Herramientas: cuáles son obligatorias y cuáles opcionales</summary>
    ${diagram(assetsDir, 'agentichub-environment.svg', 'howEnvironmentAlt', 'Herramientas que rodean a AgenticHub')}
  </details>
</section>`;
}

/** The Equipo page; `team` is readTeam()'s result. */
export function renderTeamPage(team, { generatedAt = '' } = {}) {
  return renderDocument(readPageAsset('team/team.html'), 'team', {
    page: ['team/team.css', 'team/team.js'],
    data: { TEAM_META: { generatedAt, days: team.days } },
    slots: {
      '<!--TM_STATS-->': renderStats(team),
      '<!--TM_HOW-->': renderHow(),
      '<!--TM_ORG-->': renderOrg(team),
      '<!--TM_QUEUE-->': renderQueue(team),
      '<!--TM_MCP-->': renderMcp(team),
    },
  });
}
