/**
 * `hubctl brief` — where things stand, in <=40 lines, for a session that has just
 * started. It only reads: uncommitted and unpushed work in the watched repos and the open projects of
 * `working/ROADMAP.md`. `--project NAME` prints only what the notes say about one.
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, isAbsolute, join, resolve } from "node:path";
import { parseRoadmap, projectNotes, renderProjectNotes } from "../../notes.mjs";
import { ROOT, STATE_DIR } from "../common.mjs";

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

/** `old => new` lines whose old folder is still there, relative to the workspace root. */
export function pendingRenames(text, base) {
  return String(text ?? "").split(/\r?\n/)
    .map((line) => /^([^#=]+?)\s*=>\s*(.+?)\s*$/.exec(line.trim()))
    .filter((match) => match && existsSync(resolve(base, match[1])))
    .map(([, from, to]) => ({ from, to }));
}

export function gitDirty(dir) {
  if (!existsSync(dir)) return { dir, name: basename(dir), missing: true, changed: 0 };
  const result = spawnSync("git", ["-C", dir, "status", "--porcelain", "--branch"], { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) return { dir, name: basename(dir), missing: true, changed: 0 };
  // The first line is the branch: `## main...origin/main [ahead 2]`.
  const [branch, ...files] = result.stdout.split("\n");
  const changed = files.filter((line) => line.trim()).length;
  const ahead = Number(/\[ahead (\d+)/.exec(branch)?.[1] ?? 0);
  return { dir, name: basename(dir), missing: false, changed, ahead };
}

const readNote = (stateDir, name) => {
  try { return readFileSync(join(stateDir, "working", name), "utf8"); } catch { return null; }
};

export function gatherBrief({ root = ROOT, stateDir = STATE_DIR, now = new Date(), dirty = gitDirty } = {}) {
  const watchFile = join(stateDir, "working", "repos-vigilados.txt");
  const watched = existsSync(watchFile)
    ? parseWatchList(readFileSync(watchFile, "utf8"), resolve(root, ".."))
    : [];
  const repos = [...new Set([root, stateDir, ...watched].map((dir) => resolve(dir)))].map(dirty);

  const roadmap = readNote(stateDir, "ROADMAP.md");
  const projects = roadmap == null ? null : parseRoadmap(roadmap).map(({ body, ...project }) => project);

  const renames = pendingRenames(readNote(stateDir, "renames.txt"), resolve(root, ".."));

  return { now: now.toISOString(), repos, projects, renames };
}

const clip = (text, width = MAX_WIDTH) => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

export function renderBrief(brief) {
  const lines = [`BRIEF ${brief.now.replace("T", " ").slice(0, 16)}`];

  for (const r of brief.renames ?? []) lines.push(`carpeta por renombrar: ${r.from} => ${r.to} (ver working/clasificacion.md)`);
  const dirty = brief.repos.filter((repo) => repo.changed > 0);
  const missing = brief.repos.filter((repo) => repo.missing);
  lines.push(
    dirty.length
      ? `repos sin commitear: ${dirty.map((repo) => `${repo.name} (${repo.changed})`).join(", ")}`
      : `repos: ${brief.repos.length - missing.length} limpios`,
  );
  const unpushed = brief.repos.filter((repo) => repo.ahead > 0);
  if (unpushed.length) lines.push(`repos sin push: ${unpushed.map((repo) => `${repo.name} (${repo.ahead})`).join(", ")}`);
  if (missing.length) lines.push(`  no encontrados: ${missing.map((repo) => repo.name).join(", ")}`);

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
  const brief = gatherBrief();
  process.stdout.write(argv.includes("--json") ? `${JSON.stringify(brief, null, 2)}\n` : `${renderBrief(brief)}\n`);
}
