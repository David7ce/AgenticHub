/**
 * `hubctl tail` — follow what headless agents are doing, readably.
 *
 *   hubctl tail                 newest active run (else the newest transcript)
 *   hubctl tail <task|pid|ses>  one task, run pid or session id
 *   hubctl tail --all           every active run in one stream, labelled; new runs join as they start
 *   --lines N                   history to show first (default 20 per session)
 *   --no-follow                 print the history and exit
 *
 * Read-only: it reads transcripts (already redacted when written), inflight
 * records, runs.jsonl and the task queue. Files are polled, not watched, because
 * fs.watch on Windows misses appends from another process.
 */
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { TRANSCRIPTS_DIR } from "../../acp/hub-env.mjs";
import { LOG_PATH, TASKS_DB, useColor } from "../common.mjs";
import { readInflight } from "./status.mjs";
import { createFormatter, renderLine, resolveTargets, splitRecords } from "../tail.mjs";

const POLL_MS = 700;
const DISCOVER_MS = 3000;

function readRuns() {
  if (!existsSync(LOG_PATH)) return [];
  const rows = [];
  for (const line of readFileSync(LOG_PATH, "utf8").split("\n")) {
    if (!line.includes("sessionId")) continue;
    try { rows.push(JSON.parse(line)); } catch {}
  }
  return rows;
}

async function readTask(id) {
  if (!id || !/^t-/.test(id) || !existsSync(TASKS_DB)) return [];
  try {
    const { openTaskDb, getTask } = await import("../tasks.mjs");
    const db = openTaskDb(TASKS_DB);
    try { const row = getTask(db, id); return row ? [row] : []; } finally { db.close?.(); }
  } catch { return []; }
}

function newestTranscript(dir = TRANSCRIPTS_DIR) {
  if (!existsSync(dir)) return null;
  let best = null;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".jsonl")) continue;
    const mtime = statSync(join(dir, name)).mtimeMs;
    if (!best || mtime > best.mtime) best = { name, mtime };
  }
  return best ? best.name.replace(/\.jsonl$/, "") : null;
}

const fileFor = (sessionId) => join(TRANSCRIPTS_DIR, `${String(sessionId).replace(/[^A-Za-z0-9._-]/g, "_")}.jsonl`);

/** Open a follower on one session: history first, then only new bytes. */
function follower(target, { lines, labelIndex, multi, color, width }) {
  const file = fileFor(target.sessionId);
  const fmt = createFormatter({ width });
  const print = (line) => process.stdout.write(`${renderLine(line, { color, label: multi ? target.label : null, labelIndex })}\n`);
  let offset = 0;
  let pending = "";

  const readNew = () => {
    if (!existsSync(file)) return [];
    const fd = openSync(file, "r");
    try {
      const size = fstatSync(fd).size;
      if (size < offset) { offset = 0; pending = ""; } // rotated or replaced
      if (size === offset) return [];
      const buf = Buffer.allocUnsafe(size - offset);
      readSync(fd, buf, 0, buf.length, offset);
      offset = size;
      const { records, rest } = splitRecords(pending, buf.toString("utf8"));
      pending = rest;
      return records;
    } finally { closeSync(fd); }
  };

  // History: format everything (tool calls need their earlier updates), print the tail.
  const history = [];
  for (const record of readNew()) history.push(...fmt.push(record));
  if (!target.live) history.push(...fmt.flush());
  if (!multi || history.length) {
    const header = `${target.label} · ${target.sessionId}${target.live ? "" : " (finished)"}`;
    process.stdout.write(`${color ? `\x1b[1m${header}\x1b[0m` : header}\n`);
  }
  for (const line of history.slice(-lines)) print(line);

  return {
    poll() { for (const record of readNew()) for (const line of fmt.push(record)) print(line); },
    flush() { for (const line of fmt.flush()) print(line); },
  };
}

export async function runTail(argv) {
  const args = argv.slice(1);
  const all = args.includes("--all");
  const follow = !args.includes("--no-follow");
  const color = Boolean(useColor) && !args.includes("--no-color");
  const linesAt = args.indexOf("--lines");
  const lines = linesAt === -1 ? 20 : Math.max(0, Number(args[linesAt + 1]) || 0);
  const skip = new Set([linesAt + 1]);
  const target = args.find((a, i) => !a.startsWith("--") && !skip.has(i));
  const width = Math.max(60, (process.stdout.columns || 140) - 14);

  const context = async () => ({
    inflight: readInflight(), runs: readRuns(), tasks: await readTask(target), newest: newestTranscript(),
  });

  let targets;
  try {
    targets = resolveTargets({ target, all, ...(await context()) });
  } catch (error) {
    process.stderr.write(`hubctl tail: ${error.message}\n`);
    process.exitCode = 1;
    return;
  }
  if (!targets.length && !all) {
    process.stderr.write("hubctl tail: no transcripts yet\n");
    process.exitCode = 1;
    return;
  }

  const followers = new Map();
  const add = (t) => {
    if (followers.has(t.sessionId)) return;
    followers.set(t.sessionId, follower(t, { lines, labelIndex: followers.size, multi: all, color, width }));
  };
  targets.forEach(add);
  if (all && !targets.length) process.stdout.write("waiting for runs… (Ctrl+C to quit)\n");

  if (!follow) { for (const f of followers.values()) f.flush(); return; }

  const poll = setInterval(() => { for (const f of followers.values()) f.poll(); }, POLL_MS);
  const discover = all
    ? setInterval(async () => {
        try { resolveTargets({ all: true, ...(await context()) }).forEach(add); } catch {}
      }, DISCOVER_MS)
    : null;
  const stop = () => {
    clearInterval(poll);
    if (discover) clearInterval(discover);
    for (const f of followers.values()) f.flush();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
