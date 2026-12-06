/**
 * `hubctl jefe` -- open the project lead: Claude Code in roles/jefe, whose
 * CLAUDE.md gives the role and whose settings allow only the hubctl commands it
 * needs (no edits, no accept). Opus at medium effort by default.
 *
 *   hubctl jefe                    in this terminal
 *   hubctl jefe --herdr            in a new tab of the open Herdr
 *   hubctl jefe --model sonnet     when the weekly quota is short
 */
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

import { HUB } from "../common.mjs";

export const JEFE_DIR = join(HUB, "roles", "jefe");
const MODELS = new Set(["opus", "sonnet"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

function flag(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

/** The claude command line for the lead; values are checked, so it is safe to join. */
export function jefeCommand(argv = []) {
  const model = flag(argv, "--model", "opus");
  const effort = flag(argv, "--effort", "medium");
  if (!MODELS.has(model)) throw new Error(`--model is opus or sonnet (got ${model})`);
  if (!EFFORTS.has(effort)) throw new Error(`--effort is one of ${[...EFFORTS].join(", ")} (got ${effort})`);
  // --settings is required: started in a subfolder of the repository, Claude
  // Code does not apply roles/jefe/.claude/settings.json on its own (tested).
  return ["claude", "--model", model, "--effort", effort, "--settings", ".claude/settings.json"];
}

function herdrJson(args) {
  const r = spawnSync("herdr", args, { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || `herdr ${args.join(" ")} failed`).trim());
  return JSON.parse(r.stdout || "{}");
}

export async function runJefe(argv) {
  const rest = argv.slice(1);
  const command = jefeCommand(rest);
  if (!rest.includes("--herdr")) {
    const child = spawn(command[0], command.slice(1), { cwd: JEFE_DIR, stdio: "inherit", shell: process.platform === "win32" });
    await new Promise((done) => child.on("close", (code) => { process.exitCode = code ?? 0; done(); }));
    return;
  }
  let workspace = process.env.HERDR_WORKSPACE_ID ?? null;
  try {
    if (!workspace) {
      const list = herdrJson(["workspace", "list"]).workspaces ?? [];
      workspace = (list.find((w) => w.label === "AgentHub watch") ?? list[0])?.workspace_id ?? null;
    }
  } catch (error) {
    process.stderr.write(`hubctl: Herdr is not reachable (${error.message.split("\n")[0]}). Open it with \`herdr\`, then retry.\n`);
    process.exitCode = 1;
    return;
  }
  if (!workspace) { process.stderr.write("hubctl: no Herdr workspace open\n"); process.exitCode = 1; return; }
  const tab = herdrJson(["tab", "create", "--workspace", workspace, "--label", "jefe", "--cwd", JEFE_DIR]);
  const pane = tab.root_pane?.pane_id;
  if (!pane) { process.stderr.write("hubctl: Herdr did not return a pane for the jefe tab\n"); process.exitCode = 1; return; }
  herdrJson(["pane", "run", pane, command.join(" ")]);
  process.stdout.write(`jefe running in Herdr: workspace ${workspace}, tab "jefe" (${command.slice(1).join(" ")})\n`);
}
