/**
 * `hubctl desk` — the agent desk: one screen to watch every headless run.
 *
 *   hubctl desk                  the board: one row per active run, finished runs below
 *   hubctl desk --herdr          inside a Herdr pane: also split that pane into a grid of
 *                                panels (--slots 4 = 2x2, 6 = 3x2) and put each run in one,
 *                                following it with `hubctl tail --frame`; a finished panel
 *                                stays on screen until its slot is needed; extra runs get a tab
 *   keys (on a terminal)         1-6 zoom a panel · 0 the board · d changes column · q quit
 *   --no-diff                    start with the changes column hidden
 *
 * Read-only towards the hub: it reads inflight records, runs.jsonl and the task
 * queue, and only drives Herdr's layout. It starts no agent.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { CODEX_LIMITS_PATH, HUB, HUBCTL_ENTRY, LOG_PATH, TASKS_DB, useColor } from "../common.mjs";
import { assignSlots, boardRows, gridPlan, parseShortstat, quotaNote, renderBoard } from "../desk.mjs";
import { readLimitsCache } from "../../acp/codex-limits.mjs";
import { sessionLabel } from "../tail.mjs";
import { readInflight } from "./status.mjs";

const TICK_MS = 1000;

/**
 * The drawable size of this terminal. Inside Herdr the process is told the
 * pane's outer size, two rows and columns more than its viewport (the border),
 * so a full-height frame would scroll on every redraw; ask Herdr instead and
 * keep the answer a few seconds.
 */
let cachedViewport = { at: 0, rows: null };
export function paneSize() {
  let rows = process.stdout.rows || 30;
  let cols = process.stdout.columns || 100;
  const self = process.env.HERDR_PANE_ID;
  if (self) {
    if (Date.now() - cachedViewport.at > 3000) {
      cachedViewport.at = Date.now();
      try {
        const got = spawnSync("herdr", ["pane", "get", self], { encoding: "utf8", windowsHide: true, timeout: 2000 });
        cachedViewport.rows = JSON.parse(got.stdout).result?.pane?.scroll?.viewport_rows ?? null;
      } catch { cachedViewport.rows = null; }
    }
    rows = cachedViewport.rows ?? Math.max(4, rows - 2);
    cols = Math.max(20, cols - 2);
  }
  return { rows: Math.max(4, rows), cols: Math.max(20, cols) };
}

function herdr(args) {
  const result = spawnSync("herdr", args, { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error(`herdr ${args.slice(0, 2).join(" ")}: ${(result.stderr || result.stdout).trim().split("\n")[0]}`);
  try { return JSON.parse(result.stdout).result ?? {}; } catch { return {}; }
}

async function runningTitles() {
  const map = new Map();
  if (!existsSync(TASKS_DB)) return map;
  try {
    const { openTaskDb, listTasks } = await import("../tasks.mjs");
    const db = openTaskDb(TASKS_DB);
    try {
      for (const task of listTasks(db, { state: "running", limit: 50 })) {
        if (task.worktree) map.set(String(task.worktree).toLowerCase().replace(/[\\/]+/g, "/"), task.title ?? "");
      }
    } finally { db.close?.(); }
  } catch {}
  return map;
}

function recentFinished(limit = 6) {
  if (!existsSync(LOG_PATH)) return [];
  const lines = readFileSync(LOG_PATH, "utf8").trimEnd().split("\n").slice(-60);
  const rows = [];
  for (const line of lines.reverse()) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!row.sessionId || row.status === "probe" || row.label === "probe") continue;
    rows.push({ label: sessionLabel(row), ok: row.status === "ok", durationMs: row.durationMs ?? null });
    if (rows.length >= limit) break;
  }
  return rows;
}

function gitOut(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true, timeout: 3000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * What a run's checkout changed: its commits not on any branch (a hub worktree
 * is detached, so these are the agent's), the diff from before them to the
 * working tree, and untracked files. Null outside a git checkout.
 */
export function worktreeDiff(cwd) {
  if (!cwd || !existsSync(cwd)) return null;
  const own = gitOut(["rev-list", "HEAD", "--not", "--branches", "--tags", "--remotes"], cwd);
  if (own == null) return null;
  const commits = own ? own.split("\n") : [];
  const base = commits.length ? `${commits.at(-1)}^` : "HEAD";
  const stat = parseShortstat(gitOut(["diff", "--shortstat", base], cwd));
  const untracked = (gitOut(["ls-files", "--others", "--exclude-standard"], cwd) ?? "").split("\n").filter(Boolean).length;
  return { ...stat, commits: commits.length, untracked };
}

const DIFF_EVERY_MS = 10_000;
const diffCache = new Map();
function diffsFor(inflight) {
  const out = new Map();
  for (const row of inflight) {
    if (row.alive === false || !row.cwd) continue;
    const key = String(row.cwd).toLowerCase().replace(/[\\/]+/g, "/");
    let hit = diffCache.get(key);
    if (!hit || Date.now() - hit.at > DIFF_EVERY_MS) {
      hit = { at: Date.now(), diff: worktreeDiff(row.cwd) };
      diffCache.set(key, hit);
    }
    out.set(key, hit.diff);
  }
  return out;
}

const frameCommand = (sessionId, title) =>
  `node "${HUBCTL_ENTRY}" tail ${sessionId} --frame${title ? ` --title "${title.replace(/"/g, "'")}"` : ""}`;

/** Split the desk's own pane into the board plus `slots` panels. Returns [{id, pane}]. */
function buildGrid(boardPane, slots) {
  const ids = { board: boardPane };
  for (const step of gridPlan(slots)) {
    const made = herdr(["pane", "split", ids[step.from], "--direction", step.direction, "--ratio", String(step.ratio), "--cwd", HUB, "--no-focus"]);
    ids[step.id] = made.pane?.pane_id;
  }
  return Array.from({ length: slots }, (_, i) => ({ id: `s${i}`, pane: ids[`s${i}`], sessionId: null, done: false, doneAt: null }));
}

/** A pane title in Herdr's chrome; cosmetic, so a failure is ignored. */
function setTitle(pane, title) {
  try { herdr(["pane", "report-metadata", pane, "--source", "agenthub", "--title", title]); } catch {}
}

function placeholder(slot, index) {
  try {
    herdr(["pane", "run", slot.pane, `node -e "process.stdout.write('\\x1b[2J\\x1b[H\\x1b[2m  panel ${index + 1} libre\\x1b[0m')"`]);
    setTitle(slot.pane, `panel ${index + 1} · libre`);
  } catch {}
}

export async function runDesk(argv) {
  const args = argv.slice(1);
  const color = Boolean(useColor) && !args.includes("--no-color");
  const slotsAt = args.indexOf("--slots");
  const slotsN = slotsAt === -1 ? 4 : Math.min(6, Math.max(1, Number(args[slotsAt + 1]) || 4));
  const events = [];
  const log = (text) => { events.push(`${new Date().toTimeString().slice(0, 8)} ${text}`); if (events.length > 50) events.shift(); };

  let slots = [];
  const overflowed = new Set();
  const workspace = process.env.HERDR_WORKSPACE_ID;
  if (args.includes("--herdr")) {
    const self = process.env.HERDR_PANE_ID;
    if (!self) { process.stderr.write("hubctl desk --herdr runs inside a Herdr pane\n"); process.exitCode = 1; return; }
    try {
      slots = buildGrid(self, slotsN);
      slots.forEach(placeholder);
      log(`mesa lista: ${slotsN} paneles`);
    } catch (error) {
      log(`no se pudo crear la rejilla: ${error.message}`);
    }
  }

  const manage = (inflight, titles) => {
    if (!slots.length) return;
    const active = inflight.filter((r) => r.sessionId && r.alive !== false);
    const live = new Set(active.map((r) => r.sessionId));
    for (const slot of slots) {
      if (slot.sessionId && !slot.done && !live.has(slot.sessionId)) {
        slot.done = true; slot.doneAt = Date.now();
        log(`terminó ${slot.label}`);
      }
    }
    const runs = active.filter((r) => !overflowed.has(r.sessionId)).map((r) => ({
      sessionId: r.sessionId,
      label: sessionLabel(r),
      title: titles.get(String(r.cwd ?? "").toLowerCase().replace(/[\\/]+/g, "/")) ?? "",
    }));
    const { assign, overflow } = assignSlots(slots, runs);
    for (const { slot: id, run } of assign) {
      const slot = slots.find((s) => s.id === id);
      try {
        herdr(["pane", "send-keys", slot.pane, "ctrl+c"]);
        herdr(["pane", "run", slot.pane, frameCommand(run.sessionId, run.title)]);
        Object.assign(slot, { sessionId: run.sessionId, label: run.label, done: false, doneAt: null });
        setTitle(slot.pane, `${run.label}${run.title ? ` · ${run.title}` : ""}`);
        log(`panel ${Number(id.slice(1)) + 1} ← ${run.label}`);
      } catch (error) {
        log(`no se pudo abrir ${run.label}: ${error.message}`);
      }
    }
    for (const run of overflow) {
      overflowed.add(run.sessionId);
      try {
        const made = herdr(["tab", "create", ...(workspace ? ["--workspace", workspace] : []), "--label", run.label, "--cwd", HUB, "--no-focus"]);
        if (made.root_pane?.pane_id) herdr(["pane", "run", made.root_pane.pane_id, frameCommand(run.sessionId, run.title)]);
        log(`sin hueco: ${run.label} en pestaña aparte`);
      } catch (error) {
        log(`no se pudo abrir pestaña para ${run.label}: ${error.message}`);
      }
    }
  };

  let showDiff = !args.includes("--no-diff");
  const interactive = Boolean(process.stdin.isTTY) && !args.includes("--once");
  const keys = interactive
    ? `teclas: ${slots.length ? `1-${slots.length} ampliar panel · 0 tablero · ` : ""}d cambios · q salir`
    : null;

  const draw = async () => {
    const inflight = readInflight();
    const titles = await runningTitles();
    manage(inflight, titles);
    const { cols: width, rows: height } = paneSize();
    const panels = new Map(slots.filter((s) => s.sessionId).map((s) => [s.sessionId, Number(s.id.slice(1)) + 1]));
    const diffs = showDiff ? diffsFor(inflight) : new Map();
    const rows = boardRows({ inflight, tasksByTree: titles, label: sessionLabel, diffs, panels });
    const frame = renderBoard({ rows, finished: recentFinished(), events, width, height, color, showDiff, keys, quota: quotaNote(readLimitsCache(CODEX_LIMITS_PATH)) });
    process.stdout.write(`\x1b[?25l\x1b[H${frame.join("\n")}`);
  };

  if (args.includes("--once")) { await draw(); process.stdout.write("\n"); return; }
  process.stdout.write("\x1b[2J");
  await draw();
  const timer = setInterval(() => { void draw(); }, TICK_MS);
  process.stdout.on("resize", () => { process.stdout.write("\x1b[2J"); void draw(); });
  const stop = () => {
    clearInterval(timer);
    if (interactive) { try { process.stdin.setRawMode(false); } catch {} }
    process.stdout.write("\x1b[?25h\n");
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  if (interactive) {
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key) => {
      if (key === "q" || key === "\u0003") return stop();
      if (key === "d") { showDiff = !showDiff; log(`cambios ${showDiff ? "visibles" : "ocultos"}`); }
      else if (key === "0" && process.env.HERDR_PANE_ID) {
        try { herdr(["pane", "zoom", process.env.HERDR_PANE_ID]); } catch (error) { log(error.message); }
      } else if (/^[1-9]$/.test(key)) {
        const slot = slots[Number(key) - 1];
        if (!slot) log(`no hay panel ${key}`);
        else try { herdr(["pane", "zoom", slot.pane]); log(`panel ${key} ampliado (otra vez para volver)`); } catch (error) { log(error.message); }
      }
      void draw();
    });
  }
}
