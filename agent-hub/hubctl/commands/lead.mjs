/**
 * `hubctl lead` -- open the project lead: Claude Code in roles/lead, whose
 * CLAUDE.md gives the role and whose settings allow only the hubctl commands it
 * needs (no edits, no accept). Opus at medium effort by default.
 *
 *   hubctl lead                    in this terminal
 *   hubctl lead --herdr            in a new tab of the open Herdr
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
  return ["claude", "--model", model, "--effort", effort, "--settings", ".claude/settings.json"];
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
    if (header) herdrJson(["pane", "run", header, `node hubctl/hubctl.mjs line --watch${tabId ? ` --herdr-tab ${tabId}` : ""}`]);
  } catch (error) {
    process.stderr.write(`hubctl: no header pane (${error.message.split("\n")[0]})\n`);
  }
  process.stdout.write(`lead running in Herdr: workspace ${workspace}, tab "lead" (${command.slice(1).join(" ")})\n`);
}
