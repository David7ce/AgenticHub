/**
 * Pure pieces of the agent desk: one Herdr tab where a board (one row per run)
 * sits above a fixed grid of panels, each following one run. No I/O here.
 *
 *   board  hubctl desk         rows from inflight records, recent finished runs
 *   panel  hubctl tail --frame header with counters + the newest log lines
 */

const ESC = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const visible = (s) => String(s).replace(ESC, "").length;

/** Cut a string that may hold colour escapes to `width` visible characters. */
export function fit(s, width) {
  const text = String(s);
  if (visible(text) <= width) return text + " ".repeat(Math.max(0, width - visible(text)));
  let out = "";
  let shown = 0;
  for (let i = 0; i < text.length && shown < width - 1; ) {
    const m = /^\x1b\[[0-9;?]*[A-Za-z]/.exec(text.slice(i));
    if (m) { out += m[0]; i += m[0].length; continue; }
    out += text[i]; i += 1; shown += 1;
  }
  return `${out}…\x1b[0m`;
}

export function ago(ms) {
  if (ms == null || !Number.isFinite(ms)) return "?";
  if (ms < 60_000) return `${Math.max(0, Math.round(ms / 1_000))}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  return `${Math.floor(ms / 3_600_000)}h${String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0")}`;
}

/** Counters a panel header shows, fed with the formatter's line objects. */
export function createStats() {
  return { first: null, last: null, tools: 0, read: 0, edit: 0, exec: 0, search: 0, failed: 0, state: "working" };
}

const KIND_BUCKET = { read: "read", edit: "edit", delete: "edit", move: "edit", execute: "exec", search: "search", fetch: "search" };

export function tally(stats, line) {
  const t = Date.parse(line.t);
  if (Number.isFinite(t)) {
    if (stats.first == null || t < stats.first) stats.first = t;
    if (stats.last == null || t > stats.last) stats.last = t;
  }
  if (line.type === "tool") {
    stats.tools += 1;
    const bucket = KIND_BUCKET[line.kind];
    if (bucket) stats[bucket] += 1;
  } else if (line.type === "failed") {
    stats.failed += 1;
  } else if (line.type === "stop") {
    stats.state = /cancel|error|fail|refus/i.test(line.text) ? "failed" : "done";
  }
  return stats;
}

const QUIET_MS = 2 * 60_000;

/** One-glyph state: working, quiet (no event for a while), done, failed. */
export function stateOf(stats, now) {
  if (stats.state !== "working") return stats.state;
  return stats.last != null && now - stats.last > QUIET_MS ? "quiet" : "working";
}

const C = { reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m", red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", inverse: "\x1b[7m" };
const GLYPH = { working: ["●", "green"], quiet: ["◌", "yellow"], done: ["✓", "green"], failed: ["✗", "red"], waiting: ["!", "yellow"], stalled: ["◌", "red"] };

function painter(color) {
  return (code, s) => (color ? `${C[code]}${s}${C.reset}` : s);
}

/** `·12 ✎3 $8 ?4 ✗1` — zero counters are left out. */
export function counters(s, paint = (_, x) => x) {
  const parts = [];
  if (s.read) parts.push(`·${s.read}`);
  if (s.edit) parts.push(paint("cyan", `✎${s.edit}`));
  if (s.exec) parts.push(`$${s.exec}`);
  if (s.search) parts.push(`?${s.search}`);
  if (s.failed) parts.push(paint("red", `✗${s.failed}`));
  return parts.join(" ");
}

/**
 * A panel frame: a two-line header that never scrolls, a rule, then as many of
 * the newest log lines as fit. Every line is cut to `cols`; the frame is exactly
 * `rows` lines so a redraw leaves nothing behind.
 */
export function renderPanel({ label, title = "", stats, lines, rows, cols: paneCols, now = Date.now(), color = true }) {
  // One column of margin: a line that fills the last column makes some
  // terminals wrap at once, so every line would take two rows and scroll.
  const cols = Math.max(10, paneCols - 1);
  const paint = painter(color);
  const state = stateOf(stats, now);
  const [glyph, tone] = GLYPH[state];
  const head1 = `${paint(tone, glyph)} ${paint("bold", label)}${title ? paint("dim", ` · ${title}`) : ""}`;
  const elapsed = stats.first != null ? ago((state === "working" || state === "quiet" ? now : stats.last) - stats.first) : "–";
  const since = stats.last != null ? ago(now - stats.last) : "–";
  const head2 = [
    paint("dim", `⏱ ${elapsed}`),
    `${stats.tools} tools`,
    counters(stats, paint),
    state === "done" || state === "failed" ? paint(tone, state === "done" ? "terminado" : "falló") : paint(state === "quiet" ? "yellow" : "dim", `última acción hace ${since}`),
  ].filter(Boolean).join("  ");
  const body = Math.max(0, rows - 3);
  const shown = lines.slice(-body);
  const out = [fit(head1, cols), fit(head2, cols), paint("dim", "─".repeat(cols))];
  for (const line of shown) out.push(fit(line, cols));
  while (out.length < rows) out.push(" ".repeat(cols));
  return out.slice(0, rows);
}

/** Board rows from the hub's inflight records (plus the task title per worktree). */
export function boardRows({ inflight = [], tasksByTree = new Map(), now = Date.now(), label = (r) => r.agent }) {
  return inflight
    .filter((row) => row.alive !== false)
    .sort((a, b) => String(a.started).localeCompare(String(b.started)))
    .map((row) => {
      const started = Date.parse(row.started);
      const updated = Date.parse(row.updated);
      const waiting = Boolean(row.pendingPermission);
      const state = waiting ? "waiting" : row.stalled ? "stalled" : Number.isFinite(updated) && now - updated > QUIET_MS ? "quiet" : "working";
      const key = String(row.cwd ?? "").toLowerCase().replace(/[\\/]+/g, "/");
      return {
        state,
        label: label(row),
        title: tasksByTree.get(key) ?? "",
        model: String(row.model ?? "").split("/").pop(),
        elapsedMs: Number.isFinite(started) ? now - started : null,
        sinceMs: Number.isFinite(updated) ? now - updated : null,
        tools: row.toolCount ?? 0,
        lastTool: waiting ? `espera permiso: ${row.pendingPermission.title ?? ""}` : String(row.lastTool ?? ""),
        sessionId: row.sessionId ?? null,
      };
    });
}

/** The board: a header, one row per active run, then the latest finished runs. */
export function renderBoard({ rows, finished = [], events = [], width: paneWidth, height, now = Date.now(), color = true }) {
  const width = Math.max(20, paneWidth - 1); // same margin as a panel
  const paint = painter(color);
  const out = [];
  const clock = new Date(now).toTimeString().slice(0, 8);
  out.push(fit(`${paint("bold", "MESA DE AGENTES")}  ${paint("dim", clock)}   ${paint("green", `● ${rows.filter((r) => r.state === "working").length} trabajando`)}  ${rows.some((r) => r.state !== "working") ? paint("yellow", `◌ ${rows.filter((r) => r.state !== "working").length} en espera`) : ""}`, width));
  out.push(paint("dim", fit(`  ${"agente".padEnd(28)}${"tarea".padEnd(30)}${"tiempo".padStart(7)}${"tools".padStart(7)}  ${"inactivo".padStart(8)}  última acción`, width)));
  if (!rows.length) out.push(paint("dim", fit("  sin ejecuciones activas — `hubctl tasks run --herdr` las lanza aquí", width)));
  for (const r of rows) {
    const [glyph, tone] = GLYPH[r.state];
    const idle = r.sinceMs == null ? "–" : ago(r.sinceMs);
    const idleText = r.state === "working" ? idle : paint(r.state === "stalled" ? "red" : "yellow", idle);
    out.push(fit(
      `${paint(tone, glyph)} ${paint("bold", fit(r.label, 27))}${fit(r.title, 29)} ${ago(r.elapsedMs).padStart(6)}${String(r.tools).padStart(7)}  ${" ".repeat(Math.max(0, 8 - visible(idleText)))}${idleText}  ${paint("dim", r.lastTool)}`,
      width,
    ));
  }
  if (finished.length) {
    const done = finished.map((f) => `${paint(f.ok ? "green" : "red", f.ok ? "✓" : "✗")} ${f.label} ${paint("dim", ago(f.durationMs))}`).join("   ");
    out.push(fit(`${paint("dim", "terminadas:")} ${done}`, width));
  }
  const room = height - out.length;
  if (room > 1 && events.length) {
    out.push(paint("dim", "─".repeat(width)));
    for (const e of events.slice(-(room - 1))) out.push(paint("dim", fit(e, width)));
  }
  while (out.length < height) out.push(" ".repeat(width));
  return out.slice(0, height);
}

/**
 * Herdr splits that turn the board pane into board + a grid of `slots` panels
 * (4 = 2x2, 6 = 3x2). A split keeps `ratio` of the pane for the original.
 * Returns steps { id, from, direction, ratio }; slot ids are s0..sN-1 in
 * reading order.
 */
export function gridPlan(slots = 4, boardRatio = 0.24) {
  const cols = slots >= 6 ? 3 : slots >= 2 ? 2 : 1;
  const rowsN = Math.ceil(slots / cols);
  const steps = [{ id: "s0", from: "board", direction: "down", ratio: boardRatio }];
  // First row: split s0 to the right into `cols` equal columns.
  for (let c = 1; c < cols; c++) steps.push({ id: `s${c}`, from: `s${c - 1}`, direction: "right", ratio: 1 / (cols - c + 1) });
  // Further rows: split each column down.
  for (let r = 1; r < rowsN; r++) {
    for (let c = 0; c < cols && r * cols + c < slots; c++) {
      steps.push({ id: `s${r * cols + c}`, from: `s${(r - 1) * cols + c}`, direction: "down", ratio: 1 / (rowsN - r + 1) });
    }
  }
  return steps;
}

/**
 * Which slot each new run takes. `slots` is [{ id, sessionId|null, done }].
 * A free slot first, then the one whose run finished longest ago; with no room
 * the run overflows to its own tab. Returns { assign: [{slot, run}], overflow: [run] }.
 */
export function assignSlots(slots, runs) {
  const taken = new Set(slots.filter((s) => s.sessionId).map((s) => s.sessionId));
  const pending = runs.filter((r) => !taken.has(r.sessionId));
  const free = slots.filter((s) => !s.sessionId);
  const reusable = slots.filter((s) => s.sessionId && s.done).sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0));
  const order = [...free, ...reusable];
  const assign = [];
  const overflow = [];
  for (const run of pending) {
    const slot = order.shift();
    if (slot) assign.push({ slot: slot.id, run });
    else overflow.push(run);
  }
  return { assign, overflow };
}
