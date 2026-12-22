/**
 * `hubctl line` -- one line with what the team is doing, for a header:
 *
 *   lead ● working · 1 running · 0 queued · 1 review · 0 owner
 *
 *   hubctl line                     print it once
 *   hubctl line --plain             no colour (status bars, scripts)
 *   hubctl line --watch             redraw every 5 s (--interval MS)
 *   hubctl line --watch --herdr-tab ID
 *                                   also keep that Herdr tab's title in step
 *
 * The lead's state is what Herdr reports for the pane running in roles/lead;
 * the counts come from the task queue. Read-only: it never starts anything.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import "../../quiet-sqlite.mjs";

import { TASKS_DB } from "../common.mjs";

// Not a static import: that would load SQLite, and warn, before the filter above.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

const LEAD_STATE = {
  working: { icon: "●", word: "working", color: "\x1b[32m" },
  blocked: { icon: "▲", word: "needs you", color: "\x1b[33m" },
  done: { icon: "○", word: "waiting", color: "\x1b[36m" },
  idle: { icon: "○", word: "idle", color: "\x1b[2m" },
  off: { icon: "·", word: "off", color: "\x1b[2m" },
};

/** Counts that matter in a header: work in flight and work waiting for the owner. */
export function summarizeQueue(tasks) {
  const q = { running: 0, queued: 0, review: 0, owner: 0 };
  for (const t of tasks) {
    if (t.state === "running") q.running += 1;
    else if (t.state === "queued") q.queued += 1;
    else if (t.state === "review") q.review += 1;
    else if (t.state === "blocked" && /^needs owner/.test(String(t.error ?? ""))) q.owner += 1;
  }
  return q;
}

/** The lead pane's state from `herdr pane list`: the pane whose cwd is roles/lead. */
export function leadState(panes) {
  const lead = (panes ?? []).filter((p) => /[\\/]roles[\\/]lead$/i.test(String(p.cwd ?? "")) && p.agent === "claude");
  if (!lead.length) return "off";
  const order = ["blocked", "working", "done", "idle"];
  const states = lead.map((p) => (order.includes(p.agent_status) ? p.agent_status : "idle"));
  return order.find((s) => states.includes(s)) ?? "idle";
}

export function renderLine({ lead, queue }, { color = false } = {}) {
  const s = LEAD_STATE[lead] ?? LEAD_STATE.off;
  const paint = (code, text) => (color ? `${code}${text}\x1b[0m` : text);
  const warn = (n, text) => (n ? paint("\x1b[33m", text) : text);
  return [
    `lead ${paint(s.color, `${s.icon} ${s.word}`)}`,
    `${queue.running} running`,
    `${queue.queued} queued`,
    warn(queue.review, `${queue.review} review`),
    warn(queue.owner, `${queue.owner} owner`),
  ].join(" · ");
}

/** A short Herdr tab title: the lead's icon and only the counts that are not zero. */
export function tabTitle({ lead, queue }) {
  const s = LEAD_STATE[lead] ?? LEAD_STATE.off;
  const parts = [
    queue.running && `${queue.running} run`,
    queue.review && `${queue.review} rev`,
    queue.owner && `${queue.owner} owner`,
  ].filter(Boolean);
  return `lead ${s.icon}${parts.length ? ` ${parts.join(" ")}` : ""}`;
}

function herdrPanes(run = spawnSync) {
  const r = run("herdr", ["pane", "list"], { encoding: "utf8", windowsHide: true, timeout: 5000 });
  if (r.status !== 0) return null;
  try { return JSON.parse(r.stdout).result?.panes ?? []; } catch { return null; }
}

/** Read-only: a status bar refreshes often and must never take a write lock on the queue. */
export function readState() {
  let tasks = [];
  if (existsSync(TASKS_DB)) {
    const db = new DatabaseSync(TASKS_DB, { readOnly: true });
    try { tasks = db.prepare("SELECT state, error FROM tasks WHERE state IN ('running','queued','review','blocked')").all(); }
    finally { db.close(); }
  }
  const panes = herdrPanes();
  return { lead: panes ? leadState(panes) : "off", queue: summarizeQueue(tasks) };
}

/** True when there is something to show: a lead session, or tasks in flight or waiting. */
export function isActive({ lead, queue }) {
  return lead !== "off" || Object.values(queue).some(Boolean);
}

export async function runLine(argv) {
  const rest = argv.slice(1);
  const color = !rest.includes("--plain") && process.stdout.isTTY && !process.env.NO_COLOR;
  if (!rest.includes("--watch")) {
    process.stdout.write(`${renderLine(readState(), { color })}\n`);
    return;
  }
  const at = rest.indexOf("--interval");
  const interval = Math.max(1000, Number(at >= 0 ? rest[at + 1] : 5000) || 5000);
  const tabAt = rest.indexOf("--herdr-tab");
  const tab = tabAt >= 0 ? rest[tabAt + 1] : null;
  let lastTitle = null;
  const draw = () => {
    let state;
    try { state = readState(); } catch (error) {
      process.stdout.write(`\r\x1b[2Khubctl line: ${error.message}`);
      return;
    }
    const time = new Date().toTimeString().slice(0, 8);
    process.stdout.write(`\r\x1b[2K${renderLine(state, { color })}  ${color ? "\x1b[2m" : ""}${time}${color ? "\x1b[0m" : ""}`);
    const title = tabTitle(state);
    if (tab && title !== lastTitle) {
      spawnSync("herdr", ["tab", "rename", tab, title], { windowsHide: true, timeout: 5000 });
      lastTitle = title;
    }
  };
  draw();
  const timer = setInterval(draw, interval);
  await new Promise((done) => process.on("SIGINT", () => { clearInterval(timer); process.stdout.write("\n"); done(); }));
}
