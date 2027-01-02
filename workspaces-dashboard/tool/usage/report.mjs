// report.mjs — totals and the Markdown report written next to the ledger.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { PROJECTS_DIR } from '../core/paths.mjs';
import { COST_LEDGER_PATH } from './ledger.mjs';
import { DEFAULT_CACHE_WEIGHT, roomRows } from './limits.mjs';
import { EMPTY_TOKENS, numeric, TOKEN_FIELDS } from './records.mjs';

const COST_REPORT_PATH = join(PROJECTS_DIR, 'logs', 'COSTS.md');

function sumRows(rows) {
  const totals = { ...EMPTY_TOKENS(), observations: 0, sessions: 0 };
  for (const row of rows) {
    for (const field of TOKEN_FIELDS) totals[field] += numeric(row[field]);
    totals.observations += numeric(row.observations);
    totals.sessions += numeric(row.sessions);
  }
  return totals;
}

function groupRows(rows, keyFn) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    let total = groups.get(key);
    if (!total) {
      total = { ...EMPTY_TOKENS(), observations: 0, sessions: 0 };
      groups.set(key, total);
    }
    for (const field of TOKEN_FIELDS) total[field] += numeric(row[field]);
    total.observations += numeric(row.observations);
    total.sessions += numeric(row.sessions);
  }
  return [...groups.entries()].sort((a, b) => b[1].cache_read_tokens - a[1].cache_read_tokens || a[0].localeCompare(b[0]));
}

const number = (value) => new Intl.NumberFormat('es-ES').format(numeric(value));

const tokenCells = (totals) => [
  number(totals.input_tokens),
  number(totals.cache_write_tokens),
  number(totals.cache_read_tokens),
  number(totals.output_tokens),
  number(totals.reasoning_tokens),
  number(totals.unknown_tokens),
].join(' | ');

/** Aviso para una lectura de cuenta de más de 6 h respecto al momento de [now]; vacío si es reciente. */
function staleReading(row, now) {
  const age = Date.parse(now) - Date.parse(row.measuredAt);
  return Number.isFinite(age) && age > 6 * 3600_000 ? ` (lectura de hace ${Math.round(age / 3600_000)} h: actualiza)` : '';
}

export function renderCostsMarkdown(ledger) {
  const totals = sumRows(ledger.rows);
  const rows = (groups, label) => {
    if (!groups.length) return `\nSin datos recuperables por ${label}.\n`;
    return [
      '',
      `| ${label} | Entrada | Escritura caché | Lectura caché | Salida | Razonamiento | Sin desglose |`,
      '|---|---:|---:|---:|---:|---:|---:|',
      ...groups.map(([key, value]) => `| ${key} | ${tokenCells(value)} |`),
      '',
    ].join('\n');
  };
  const sourceRows = Object.entries(ledger.sources).map(([key, value]) =>
    `| ${key} | ${value.available ? 'sí' : 'no'} | ${number(value.records)} | ${value.firstDate ?? '—'} → ${value.lastDate ?? '—'} | ${value.note || ''} |`);
  const agentGroups = groupRows(ledger.rows, (row) => `${row.agent} · ${row.model}`);
  const projectGroups = groupRows(ledger.rows, (row) => row.project).slice(0, 8);
  const dailyGroups = groupRows(ledger.rows, (row) => `${row.date} · ${row.agent}`)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const unknownHourTotals = sumRows(ledger.rows.filter((row) => !Number.isInteger(row.hour)));
  const percent = (p) => (Number.isFinite(p) ? `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%` : '—');
  const limits = ledger.limits;
  const limitsSection = !limits ? '' : `
## Límites

Lectura de ${limits.measuredAt}${limits.error ? ` (Codex/Go: ${limits.error})` : ''}. Medido = lo dice la cuenta; estimado = precios publicados o referencia del plan; récord = tu ventana más intensa en el ledger.

| Ventana | Usado | Fuente | Nota |
|---|---:|---|---|
${[
    ...(limits.codex?.windows ?? []).map((w) => `| Codex · ${w.label} | ${w.usedPercent}% | medido | reinicia ${w.resetsAt ?? '—'} |`),
    ...roomRows(limits, new Date(limits.measuredAt)).filter((r) => r.agent === 'opencode' || (r.agent === 'claude' && r.source === 'measured'))
      .map((r) => `| ${r.agent === 'opencode' ? 'OpenCode Go' : 'Claude'} · ${{ week: 'semanal', month: 'mensual', '7d': 'semanal' }[r.label] ?? r.label} | ${r.source === 'free' ? 'gratis' : percent(r.pct)} | ${{ measured: 'medido', manual: 'copiado de consola', unavailable: 'sin lectura' }[r.source] ?? 'estimado'}${staleReading(r, limits.measuredAt)} | ${r.detail === 'from-month' ? 'equivalente semanal calculado desde la lectura mensual (ritmo del mes contra el tope semanal, la mitad del mensual)' : r.resetsAt ? `reinicia ${r.resetsAt}` : r.limit ? `$${(r.used ?? 0).toFixed(2)} de $${r.limit}` : ''} |`),
    ...[['5 h', limits.claude.window5h, limits.claude.record5h, limits.claude.reference?.window5h],
      ['7 días', limits.claude.week, limits.claude.recordWeek, limits.claude.reference?.week]].map(([label, used, record, ref]) =>
      `| Claude · ${label} | ${ref ? percent(used.quota / ref) : '—'} | ${ref ? 'estimado' : 'récord'} | ${number(used.tokens)} de trabajo + caché a peso ${limits.claude.quota?.weight ?? DEFAULT_CACHE_WEIGHT} = ${number(used.quota)} de cuota; ${record.tokens ? `${percent(used.tokens / record.tokens)} del récord` : 'sin récord'} |`),
  ].join('\n')}

Referencia de Claude: ${limits.claude.reference ? `${number(limits.claude.reference.window5h)} tokens/5 h (${limits.claude.reference.source})` : 'sin referencia del plan todavía (se rellena al primer límite alcanzado o en `workspaces-dashboard/local/limits.json`)'}.
Peso de la caché en la cuota: ${limits.claude.quota?.weight ?? DEFAULT_CACHE_WEIGHT} (${limits.claude.quota?.source === 'fitted' ? `ajustado con ${limits.claude.quota.samples} límite(s) alcanzado(s)` : limits.claude.quota?.source === 'manual' ? 'puesto a mano en `local/limits.json`' : `valor de partida; se ajustará al primer límite alcanzado (${limits.claude.quota?.error ?? 'sin datos'})`}).
`;

  return `# Uso histórico de tokens de agentes

Generado: ${ledger.generatedAt ?? 'sin escaneo'}.

Cuenta tokens reportados localmente; **no calcula dólares** ni convierte suscripciones de cuota fija en facturas (la página AI Usage muestra aparte una estimación a precio de API). Las categorías se mantienen separadas porque caché y razonamiento pueden solaparse; no se publica un total único “facturable”.

**Gráficas diarias y horarias:** [abrir el panel local](../dist/ai-usage.html), regenerado por \`node workspaces-dashboard/tool/cli.mjs build\`.
${limitsSection}
## Cobertura de fuentes

| Fuente | Disponible | Registros | Rango local | Nota |
|---|---:|---:|---|---|
${sourceRows.join('\n')}

## Por agente y modelo
${rows(agentGroups, 'Agente · modelo')}

## Proyectos con más lectura de caché
${rows(projectGroups, 'Proyecto')}

## Diario por agente
${rows(dailyGroups, 'Fecha · agente')}

## Totales recuperables y hora

| Entrada | Escritura caché | Lectura caché | Salida | Razonamiento | Sin desglose |
|---:|---:|---:|---:|---:|---:|
| ${tokenCells(totals)} |

Buckets horarios: ${number(ledger.rows.filter((row) => Number.isInteger(row.hour)).length)}; registros sin hora conocida: ${number(unknownHourTotals.observations)}. Los agregados OpenCode/Codex se asignan a la hora de inicio de sesión/hilo.

## Límites del histórico

- Claude Code: solo los transcripts que aún existen en \`~/.claude/projects\`; el más antiguo recuperable se indica arriba. Los archivos ya purgados no se pueden reconstruir.
- OpenCode: cada respuesta del SQLite local con su modelo y hora; lo que el total de la sesión no explica con respuestas (títulos, compactación) se estima para el modelo de la sesión o se reparte por modelos, marcado como provisional. Las respuestas de sesiones que OpenCode borra se conservan con su modelo y proveedor. La columna monetaria se ignora.
- Codex: cada llamada de los rollouts con su hora y desglose; el total por hilo del estado local solo cubre hilos sin rollout.
- Los proyectos fuera del workspace se etiquetan como \`temporary\` o \`external/<carpeta>\`; no se persisten rutas absolutas, prompts ni respuestas.
- \`costs --write\` reconcilia cada día/hora/fuente/agente/modelo/proyecto tomando el máximo observado por categoría, no sumando cada escaneo. Conserva buckets anteriores aunque el proveedor rote o purgue transcripts; los registros heredados sin hora permanecen aparte. Las franjas de OpenCode que el escaneo aún ve se sustituyen, porque una sesión cambia de etiqueta al cambiar de modelo.
`;
}

export function writeCostLedger(ledger, {
  ledgerPath = COST_LEDGER_PATH,
  reportPath = COST_REPORT_PATH,
} = {}) {
  // A fresh clone has no logs/: it is not in git.
  for (const path of [ledgerPath, reportPath]) mkdirSync(dirname(path), { recursive: true });
  writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  writeFileSync(reportPath, renderCostsMarkdown(ledger), 'utf8');
}
