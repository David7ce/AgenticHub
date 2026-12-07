/**
 * `hubctl lead` -- open the project lead: Claude Code in roles/lead, whose
 * CLAUDE.md gives the role and whose settings allow only the hubctl commands it
 * needs (no edits, no accept). Opus at medium effort by default.
 *
 *   hubctl lead                    in this terminal
 *   hubctl lead --herdr            in a new tab of the open Herdr
 *   hubctl lead --herdr --restore  after a reboot: Herdr brings the "lead" tab
 *                                  back as bare shells; rerun the lead there with
 *                                  --continue (same conversation) and its header
 *   hubctl lead --model sonnet     when the weekly quota is short
 */
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

import { HUB } from "../common.mjs";
import { pickWorkspace } from "./watch.mjs";

export const LEAD_DIR = join(HUB, "roles", "lead");
const MODELS = new Set(["opus", "sonnet"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

function flag(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

/** The claude command line for the lead; values are checked, so it is safe to join. */
export function leadCommand(argv = []) {
  const model = flag(argv, "--model", "opus");
  const effort = flag(argv, "--effort", "medium");
  if (!MODELS.has(model)) throw new Error(`--model is opus or sonnet (got ${model})`);
  if (!EFFORTS.has(effort)) throw new Error(`--effort is one of ${[...EFFORTS].join(", ")} (got ${effort})`);
  // --settings is required: started in a subfolder of the repository, Claude
  // Code does not apply roles/lead/.claude/settings.json on its own (tested).
  const command = ["claude", "--model", model, "--effort", effort, "--settings", ".claude/settings.json"];
  return argv.includes("--continue") ? [...command, "--continue"] : command;
}

/** Herdr answers `{ id, result }`; the caller wants `result`. */
export function herdrResult(stdout) {
  try { return JSON.parse(stdout || "{}").result ?? {}; } catch { return {}; }
}

function herdrJson(args) {
  const r = spawnSync("herdr", args, { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || `herdr ${args.join(" ")} failed`).trim());
  return herdrResult(r.stdout);
}

/**
 * True when a pane's last non-empty line is a bare PowerShell prompt: nothing
 * runs in it, so a command can be started there. A pane restored by Herdr
 * after a reboot looks like this; one with Claude Code or `line --watch` does not.
 */
export function idleShell(screen) {
  const lines = String(screen ?? "").split(/\r?\n/).map((line) => line.trimEnd()).filter(Boolean);
  return /^PS [^>]*>$/.test(lines.at(-1) ?? "");
}

/**
 * The first tab labelled "lead" (the header may append a state mark) in any
 * workspace, with its panes in Herdr's order: the lead first, its header second.
 */
export function findLeadTab(workspaces, tabsOf, panesOf) {
  for (const ws of workspaces ?? []) {
    const tab = (tabsOf(ws.workspace_id) ?? []).find((t) => /^lead\b/.test(String(t.label ?? "")));
    if (!tab) continue;
    const panes = (panesOf(ws.workspace_id) ?? []).filter((p) => p.tab_id === tab.tab_id);
    return { workspace: ws.workspace_id, tab, panes };
  }
  return null;
}

function paneIdle(paneId) {
  const r = spawnSync("herdr", ["pane", "read", paneId], { encoding: "utf8", windowsHide: true });
  return r.status === 0 && idleShell(r.stdout);
}

function headerCommand(tabId) {
  return `node hubctl/hubctl.mjs line --watch${tabId ? ` --herdr-tab ${tabId}` : ""}`;
}

function restoreLead({ workspace, tab, panes }, command) {
  const [lead, header] = panes;
  if (!lead) { process.stderr.write(`hubctl: the lead tab ${tab.tab_id} has no pane\n`); process.exitCode = 1; return; }
  if (!paneIdle(lead.pane_id)) {
    process.stdout.write(`lead already running in Herdr: workspace ${workspace}, tab ${tab.tab_id}\n`);
    return;
  }
  herdrJson(["pane", "run", lead.pane_id, command.join(" ")]);
  if (header && paneIdle(header.pane_id)) herdrJson(["pane", "run", header.pane_id, headerCommand(tab.tab_id)]);
  process.stdout.write(`lead restored in Herdr: workspace ${workspace}, tab ${tab.tab_id} (${command.slice(1).join(" ")})\n`);
}

export async function runLead(argv) {
  const rest = argv.slice(1);
  const command = leadCommand(rest);
  if (!rest.includes("--herdr")) {
    const child = spawn(command[0], command.slice(1), { cwd: LEAD_DIR, stdio: "inherit", shell: process.platform === "win32" });
    await new Promise((done) => child.on("close", (code) => { process.exitCode = code ?? 0; done(); }));
    return;
  }
  let workspace = process.env.HERDR_WORKSPACE_ID ?? null;
  try {
    if (rest.includes("--restore")) {
      const found = findLeadTab(
        herdrJson(["workspace", "list"]).workspaces,
        (id) => herdrJson(["tab", "list", "--workspace", id]).tabs,
        (id) => herdrJson(["pane", "list", "--workspace", id]).panes,
      );
      if (found) return restoreLead(found, leadCommand([...rest, "--continue"]));
      // No lead tab survived: open a fresh one below, with a new conversation.
    }
    if (!workspace) {
      const list = herdrJson(["workspace", "list"]).workspaces ?? [];
      workspace = pickWorkspace(list) ?? list[0]?.workspace_id ?? null;
    }
  } catch (error) {
    process.stderr.write(`hubctl: Herdr is not reachable (${error.message.split("\n")[0]}). Open it with \`herdr\`, then retry.\n`);
    process.exitCode = 1;
    return;
  }
  if (!workspace) { process.stderr.write("hubctl: no Herdr workspace open\n"); process.exitCode = 1; return; }
  const tab = herdrJson(["tab", "create", "--workspace", workspace, "--label", "lead", "--cwd", LEAD_DIR]);
  const pane = tab.root_pane?.pane_id;
  if (!pane) { process.stderr.write("hubctl: Herdr did not return a pane for the lead tab\n"); process.exitCode = 1; return; }
  herdrJson(["pane", "run", pane, command.join(" ")]);
  // A thin pane under the lead with `hubctl line --watch`: the team's state in
  // view while the lead works, and the tab title kept in step with it.
  const tabId = tab.tab_id ?? tab.root_pane?.tab_id;
  try {
    const split = herdrJson(["pane", "split", pane, "--direction", "down", "--ratio", "0.88", "--cwd", HUB]);
    const header = split.pane?.pane_id;
    if (header) herdrJson(["pane", "run", header, headerCommand(tabId)]);
  } catch (error) {
    process.stderr.write(`hubctl: no header pane (${error.message.split("\n")[0]})\n`);
  }
  process.stdout.write(`lead running in Herdr: workspace ${workspace}, tab "lead" (${command.slice(1).join(" ")})\n`);
}
