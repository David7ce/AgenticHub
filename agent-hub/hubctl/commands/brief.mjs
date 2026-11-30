/**
 * `hubctl brief` — the state of the world in <=40 lines, for a session that
 * has just started. It only reads: `doctor --fast`, git status of the watched
 * repos, the newest audit lines, today's spend and the open projects of
 * `working/ROADMAP.md`. `--project NAME` prints only what the notes say about one.
 */
import { closeSync, existsSync, openSync, readFileSync, statSync, utimesSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { basename, isAbsolute, join, resolve } from "node:path";
import { spentTodayAll } from "../../acp/spend-estimate.mjs";
import { cacheAgeMs, describeLimits, dropReset, limitsPath, needsRefresh, readLimitsCache } from "../../acp/codex-limits.mjs";
import { parseRoadmap, projectNotes, renderProjectNotes } from "../../notes.mjs";
import { gatherDoctor } from "../doctor.mjs";
import { readLocks } from "../live.mjs";
import { CONSENT_PATH, HUB, HUBCTL_ENTRY, LOCKS_DIR, LOG_PATH, ROOT, STATE_DIR, readJson, summarizeConsent } from "../common.mjs";
import { parseRuns, readInflight } from "./status.mjs";

export const MAX_LINES = 40;
const MAX_WIDTH = 118;

/** Watched repos: one path per line (relative to the workspace root's parent), `#` comments. */
export function parseWatchList(text, base) {
  const out = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    out.push(isAbsolute(line) ? line : resolve(base, line));
  }
  return out;
}

export function gitDirty(dir) {
  if (!existsSync(dir)) return { dir, name: basename(dir), missing: true, changed: 0 };
  const result = spawnSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) return { dir, name: basename(dir), missing: true, changed: 0 };
  const changed = result.stdout.split("\n").filter((line) => line.trim()).length;
  return { dir, name: basename(dir), missing: false, changed };
}

const readNote = (stateDir, name) => {
  try { return readFileSync(join(stateDir, "working", name), "utf8"); } catch { return null; }
};

export function gatherBrief({
  root = ROOT,
  stateDir = STATE_DIR,
  hub = HUB,
  logPath = LOG_PATH,
  consentPath = CONSENT_PATH,
  now = new Date(),
  doctor = null,
  dirty = gitDirty,
} = {}) {
  const report =
    doctor ??
    gatherDoctor({
      root,
      stateDir,
      hub,
      readJson,
      inflight: readInflight(),
      locks: readLocks(LOCKS_DIR),
      fast: true,
      codexCache: null,
    });

  const watchFile = join(stateDir, "working", "repos-vigilados.txt");
  const watched = existsSync(watchFile)
    ? parseWatchList(readFileSync(watchFile, "utf8"), resolve(root, ".."))
    : [];
  const repos = [...new Set([root, stateDir, ...watched].map((dir) => resolve(dir)))].map(dirty);

  const runs = parseRuns(existsSync(logPath) ? readFileSync(logPath, "utf8") : "", 5);
  const agents = summarizeConsent(readJson(consentPath)).map((row) => row.name);
  const spend = Object.fromEntries(agents.map((name) => [name, spentTodayAll(name, logPath, { now })]));

  const roadmap = readNote(stateDir, "ROADMAP.md");
  const projects = roadmap == null ? null : parseRoadmap(roadmap).map(({ body, ...project }) => project);

  const codexLimits = dropReset(readLimitsCache(limitsPath(stateDir)), now.getTime());

  return {
    now: now.toISOString(),
    codexLimits: codexLimits ? { ...codexLimits, ageMs: cacheAgeMs(codexLimits, now.getTime()) } : null,
    doctor: {
      ok: report.ok,
      counts: report.counts,
      issues: report.checks.filter((c) => c.level !== "ok").map((c) => ({ level: c.level, check: c.check, detail: c.detail })),
    },
    repos,
    runs,
    spend,
    projects,
  };
}

const clip = (text, width = MAX_WIDTH) => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

export function renderBrief(brief) {
  const lines = [];
  const { counts } = brief.doctor;
  lines.push(`BRIEF ${brief.now.replace("T", " ").slice(0, 16)}  doctor: ${counts.ok} ok · ${counts.warn} warn · ${counts.fail} fail`);
  for (const issue of brief.doctor.issues) lines.push(clip(`  ${issue.level === "fail" ? "FAIL" : "warn"} ${issue.check}: ${issue.detail}`));

  const dirty = brief.repos.filter((repo) => repo.changed > 0);
  const missing = brief.repos.filter((repo) => repo.missing);
  lines.push(
    dirty.length
      ? `repos sin commitear: ${dirty.map((repo) => `${repo.name} (${repo.changed})`).join(", ")}`
      : `repos: ${brief.repos.length - missing.length} limpios`,
  );
  if (missing.length) lines.push(`  no encontrados: ${missing.map((repo) => repo.name).join(", ")}`);

  if (brief.runs.length) {
    lines.push("últimas ejecuciones:");
    for (const run of brief.runs) {
      const seconds = run.durationMs == null ? "?" : `${(run.durationMs / 1000).toFixed(1)}s`;
      lines.push(`  ${String(run.time ?? "?").slice(0, 16).replace("T", " ")}  ${run.agent} ${run.status} ${seconds}`);
    }
  } else {
    lines.push("últimas ejecuciones: ninguna");
  }
  const spent = Object.entries(brief.spend)
    .filter(([, usd]) => usd > 0)
    .map(([name, usd]) => `${name} $${usd.toFixed(2)}`);
  lines.push(`gasto hoy: ${spent.length ? spent.join(" · ") : "$0"}`);
  if (brief.codexLimits) {
    const minutes = Math.round(brief.codexLimits.ageMs / 60_000);
    const age = minutes < 90 ? `hace ${minutes} min` : `hace ${Math.round(minutes / 60)} h`;
    lines.push(clip(`uso de codex: ${describeLimits(brief.codexLimits)} · ${age}`));
  }

  if (brief.projects == null) lines.push("trabajo abierto: no hay working/ROADMAP.md");
  else if (!brief.projects.length) lines.push("trabajo abierto: ninguno en working/ROADMAP.md");
  else {
    lines.push("trabajo abierto (detalle: brief --project NOMBRE):");
    const room = Math.max(0, MAX_LINES - lines.length);
    const all = brief.projects;
    const shown = all.length > room ? all.slice(0, Math.max(0, room - 1)) : all;
    for (const p of shown) {
      const head = `  ${p.priority ?? "--"} ${p.name}${p.ownerSteps ? " [dueño]" : ""}`;
      lines.push(clip(p.summary ? `${head}: ${p.summary}` : head));
    }
    if (shown.length < all.length) lines.push(`  … ${all.length - shown.length} proyectos más en ROADMAP.md`);
  }
  return lines.slice(0, MAX_LINES).join("\n");
}

/**
 * Starts `hubctl limits` detached when the cached Codex reading is old (see needsRefresh). The stamp file's time is
 * the last attempt. Never waits and never throws: a brief must stay fast and works without Codex.
 */
export function refreshCodexLimitsInBackground({ stateDir = STATE_DIR, consent = readJson(CONSENT_PATH), now = Date.now() } = {}) {
  try {
    if (!consent?.codex?.enabled || process.env.AGENT_HUB_NO_REFRESH) return false;
    const stamp = join(stateDir, "logs", "codex-limits.stamp");
    let lastTryMs = 0;
    try { lastTryMs = statSync(stamp).mtimeMs; } catch { /* never tried */ }
    if (!needsRefresh({ cache: readLimitsCache(limitsPath(stateDir)), lastTryMs, now })) return false;
    closeSync(openSync(stamp, "a"));
    utimesSync(stamp, new Date(now), new Date(now));
    spawn(process.execPath, [HUBCTL_ENTRY, "limits"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return true;
  } catch {
    return false;
  }
}

/** The notes of one project, as text: its roadmap block, how to start it, its last journal lines. */
export function briefProject(name, { stateDir = STATE_DIR } = {}) {
  return renderProjectNotes(projectNotes({
    roadmap: readNote(stateDir, "ROADMAP.md"),
    handoff: readNote(stateDir, "HANDOFF.md"),
    journal: readNote(stateDir, "JOURNAL.md"),
  }, name));
}

export async function runBrief(argv) {
  const at = argv.indexOf("--project");
  if (at >= 0) {
    const name = argv.slice(at + 1).filter((arg) => !arg.startsWith("--")).join(" ").trim();
    if (!name) {
      process.stderr.write("hubctl brief: --project needs a name\n");
      process.exitCode = 2;
      return;
    }
    process.stdout.write(`${briefProject(name)}\n`);
    return;
  }
  refreshCodexLimitsInBackground();
  const brief = gatherBrief();
  process.stdout.write(argv.includes("--json") ? `${JSON.stringify(brief, null, 2)}\n` : `${renderBrief(brief)}\n`);
}
