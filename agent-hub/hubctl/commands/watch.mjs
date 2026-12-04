/**
 * `hubctl watch` — open a control room for headless runs. It launches no agent
 * and changes nothing; it only starts read-only viewers (`live`, `tail`).
 *
 *   hubctl watch            Windows Terminal window (falls back to two console windows)
 *   hubctl watch --herdr    a Herdr workspace: live, plus one tab per agent run (tools/herdr-layout.mjs --watch)
 *   hubctl watch --herdr-agents   (runs inside a Herdr pane) open a tab per active run, each
 *                           following that run with `hubctl tail`; finished runs keep their tab, marked ✓
 *   hubctl watch --dry-run  print the command instead of running it
 */
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { HUB, HUBCTL_ENTRY } from "../common.mjs";
import { sessionLabel } from "../tail.mjs";
import { readInflight } from "./status.mjs";

/** The wt.exe argument list: one new window, live on top, tail --all below. */
export function windowsTerminalArgs({ cwd = HUB, node = process.execPath, entry = HUBCTL_ENTRY } = {}) {
  return [
    "-w", "new",
    "new-tab", "--title", "AgentHub live", "-d", cwd, node, entry, "live",
    ";",
    "split-pane", "-H", "--size", "0.6", "--title", "AgentHub tail", "-d", cwd, node, entry, "tail", "--all",
  ];
}

function hasCommand(name) {
  const probe = spawnSync(process.platform === "win32" ? "where.exe" : "which", [name], { encoding: "utf8", windowsHide: true });
  return probe.status === 0;
}

/**
 * What the tab supervisor should do this tick: open a tab for each active run
 * it has not seen, and mark the tabs of runs that are no longer active.
 * `known` maps sessionId -> { tabId, label, done }.
 */
export function planAgentTabs({ known, inflight }) {
  const active = inflight.filter((row) => row.sessionId && row.alive !== false);
  const ids = new Set(active.map((row) => row.sessionId));
  return {
    open: active.filter((row) => !known.has(row.sessionId)).map((row) => ({ sessionId: row.sessionId, label: sessionLabel(row) })),
    finish: [...known.entries()].filter(([id, tab]) => !tab.done && !ids.has(id)).map(([sessionId, tab]) => ({ sessionId, ...tab })),
  };
}

/** The command a run's tab executes: follow that session with its history. */
export function tailCommand(sessionId, { node = "node", entry = HUBCTL_ENTRY } = {}) {
  return `${node} "${entry}" tail ${sessionId} --lines 200`;
}

function herdrJson(args) {
  const result = spawnSync("herdr", args, { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error(`herdr ${args[0]} ${args[1]}: ${(result.stderr || result.stdout).trim()}`);
  try { return JSON.parse(result.stdout).result ?? {}; } catch { return {}; }
}

async function runAgentTabs(args) {
  const at = args.indexOf("--workspace");
  const workspace = at === -1 ? process.env.HERDR_WORKSPACE_ID : args[at + 1];
  if (!workspace) {
    process.stderr.write("hubctl watch --herdr-agents runs inside a Herdr pane (HERDR_WORKSPACE_ID), or pass --workspace ID\n");
    process.exitCode = 1;
    return;
  }
  const known = new Map();
  const log = (text) => process.stdout.write(`${new Date().toTimeString().slice(0, 8)} ${text}\n`);
  log(`one tab per agent run in workspace ${workspace}; Ctrl+C stops opening tabs`);
  const tick = () => {
    const { open, finish } = planAgentTabs({ known, inflight: readInflight() });
    for (const run of open) {
      try {
        const created = herdrJson(["tab", "create", "--workspace", workspace, "--label", run.label, "--cwd", HUB, "--no-focus"]);
        const tabId = created.tab?.tab_id;
        const paneId = created.root_pane?.pane_id;
        if (paneId) herdrJson(["pane", "run", paneId, tailCommand(run.sessionId)]);
        known.set(run.sessionId, { tabId, label: run.label, done: false });
        log(`opened ${run.label} (${run.sessionId})`);
      } catch (error) {
        known.set(run.sessionId, { tabId: null, label: run.label, done: false });
        log(`could not open a tab for ${run.label}: ${error.message}`);
      }
    }
    for (const run of finish) {
      known.set(run.sessionId, { ...known.get(run.sessionId), done: true });
      if (run.tabId) { try { herdrJson(["tab", "rename", run.tabId, `✓ ${run.label}`]); } catch {} }
      log(`finished ${run.label}`);
    }
  };
  tick();
  setInterval(tick, 3000);
}

export async function runWatch(argv) {
  const args = argv.slice(1);
  const dryRun = args.includes("--dry-run");

  if (args.includes("--herdr-agents")) return runAgentTabs(args);

  if (args.includes("--herdr")) {
    const layout = join(HUB, "tools", "herdr-layout.mjs");
    const result = spawnSync(process.execPath, [layout, "--watch", ...(dryRun ? ["--dry-run"] : [])], { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
    return;
  }

  if (process.platform !== "win32") {
    process.stderr.write("hubctl watch opens Windows Terminal; elsewhere run `hubctl live` and `hubctl tail --all` in two panes, or use --herdr\n");
    process.exitCode = 1;
    return;
  }

  if (hasCommand("wt.exe")) {
    const wtArgs = windowsTerminalArgs();
    if (dryRun) { process.stdout.write(`wt.exe ${wtArgs.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}\n`); return; }
    spawn("wt.exe", wtArgs, { detached: true, stdio: "ignore", windowsHide: false }).unref();
    process.stdout.write("opened a Windows Terminal window: live on top, tail --all below\n");
    return;
  }

  // No Windows Terminal: two plain console windows.
  const open = (sub) => ["/c", "start", `"AgentHub ${sub[0]}"`, "/D", `"${HUB}"`, `"${process.execPath}"`, `"${HUBCTL_ENTRY}"`, ...sub];
  if (dryRun) { for (const sub of [["live"], ["tail", "--all"]]) process.stdout.write(`cmd.exe ${open(sub).join(" ")}\n`); return; }
  for (const sub of [["live"], ["tail", "--all"]]) {
    spawn("cmd.exe", open(sub), { detached: true, stdio: "ignore", windowsVerbatimArguments: true }).unref();
  }
  process.stdout.write("opened two console windows: live and tail --all\n");
}
