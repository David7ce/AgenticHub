/**
 * `hubctl wrap` — a DRAFT of the end-of-session JOURNAL entry, built from facts
 * that already exist: commits since the last wrap and repos
 * with uncommitted work. It prints; it writes only
 * with `--write --yes`, which also moves the marker (`working/.last-wrap`).
 * `--mark` moves the marker without touching the JOURNAL (you pasted the draft yourself).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, STATE_DIR } from "../common.mjs";
import { gitDirty, parseWatchList } from "./brief.mjs";
import { resolve } from "node:path";

const git = (root, args) => {
  const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true });
  return r.status === 0 ? r.stdout : null;
};

/** The marker is `<ISO time>\n<HEAD hash>`; a missing or odd file means "since 24 h ago". */
export function parseMarker(text) {
  const [time, hash] = String(text ?? "").split(/\r?\n/).map((s) => s.trim());
  const ms = Date.parse(time);
  return Number.isFinite(ms) ? { time: new Date(ms).toISOString(), hash: hash || null } : null;
}

export function buildDraft({ now, commits, dirty }) {
  const day = now.toISOString().slice(0, 10);
  const hour = now.toISOString().slice(11, 16);
  const lines = [`## ${day} (${hour}) — TITLE`, ""];
  if (commits.length) {
    lines.push("- **Commits**:");
    for (const c of commits) lines.push(`  - \`${c.hash}\` ${c.subject}`);
  } else {
    lines.push("- **Commits**: none since the last wrap.");
  }
  const open = dirty.filter((d) => d.changed > 0);
  if (open.length) lines.push(`- **Uncommitted**: ${open.map((d) => `${d.name} (${d.changed})`).join(", ")}`);
  lines.push("- **Next step**: …");
  return lines.join("\n");
}

/** Insert the entry right under the `# …` title so the newest stays first. */
export function insertEntry(journal, draft) {
  const eol = journal.includes("\r\n") ? "\r\n" : "\n";
  const lines = journal.split(/\r?\n/);
  const at = lines[0]?.startsWith("# ") ? 1 : 0;
  lines.splice(at, 0, "", ...draft.split("\n"));
  return lines.join(eol).replace(/(\r?\n){3,}/g, `${eol}${eol}`);
}

export async function runWrap(argv) {
  const markerPath = join(STATE_DIR, "working", ".last-wrap");
  const journalPath = join(STATE_DIR, "working", "JOURNAL.md");
  const now = new Date();
  const head = git(ROOT, ["rev-parse", "HEAD"])?.trim() ?? null;
  const writeMarker = () => writeFileSync(markerPath, `${now.toISOString()}\n${head ?? ""}\n`);

  if (argv.includes("--mark")) {
    writeMarker();
    process.stdout.write("marker moved\n");
    return;
  }

  const marker = parseMarker(existsSync(markerPath) ? readFileSync(markerPath, "utf8") : "");
  const sinceIso = marker?.time ?? new Date(now - 24 * 3_600_000).toISOString();
  const range = marker?.hash && git(ROOT, ["cat-file", "-e", `${marker.hash}^{commit}`]) !== null
    ? [`${marker.hash}..HEAD`]
    : [`--since=${sinceIso}`];
  const commits = (git(ROOT, ["log", "--format=%h%x1f%s", ...range]) ?? "")
    .split("\n").filter(Boolean).map((l) => { const [hash, subject] = l.split("\x1f"); return { hash, subject }; });

  const watchFile = join(STATE_DIR, "working", "repos-vigilados.txt");
  const watched = existsSync(watchFile) ? parseWatchList(readFileSync(watchFile, "utf8"), resolve(ROOT, "..")) : [];
  const dirty = [...new Set([ROOT, STATE_DIR, ...watched].map((d) => resolve(d)))].map(gitDirty);

  const draft = buildDraft({ now, commits, dirty });
  if (argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify({ since: sinceIso, commits, dirty, draft }, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${draft}\n`);

  if (argv.includes("--write")) {
    if (!argv.includes("--yes")) {
      process.stderr.write("\nnothing written: --write needs --yes (replace TITLE and the last bullet afterwards)\n");
      process.exitCode = 1;
      return;
    }
    writeFileSync(journalPath, insertEntry(readFileSync(journalPath, "utf8"), draft));
    writeMarker();
    process.stderr.write("\nappended to working/JOURNAL.md; marker moved\n");
  }
}
