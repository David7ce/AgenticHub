#!/usr/bin/env node
/**
 * hubctl — the minimal control room.
 *
 * There is no database and no daemon here on purpose: the state already exists
 * in `consent.json`, `logs/runs.jsonl`, git worktrees and the two loopback
 * services. This reads those directly and renders one compact screen.
 *
 * Usage:
 *   node agent-hub/hubctl/hubctl.mjs status [--json] [--no-color]
 *   node agent-hub/hubctl/hubctl.mjs live [--once] [--json]
 *   node agent-hub/hubctl/hubctl.mjs doctor [--json] [--fast]
 *
 * Read-only: it never launches, stops or edits anything.
 */
import { pathToFileURL } from "node:url";
import { runStatus } from "./commands/status.mjs";
import { runLive } from "./commands/live.mjs";
import { runReport } from "./commands/report.mjs";
import { runSpend } from "./commands/spend.mjs";
import { runDoctor, runModels } from "./commands/doctor.mjs";
import { runAgent } from "./commands/run.mjs";
import { runHandoff } from "./commands/handoff.mjs";
import { runTasks } from "./commands/tasks.mjs";
import { attach } from "./commands/attach.mjs";
import { runWorktree } from "./commands/worktree.mjs";
import { runClean } from "./commands/clean.mjs";
import { runLimits, runUsage } from "./commands/usage.mjs";
import { runBench } from "./commands/bench.mjs";
import { runPath } from "./commands/path.mjs";
import { runBrief } from "./commands/brief.mjs";
import { runSearch } from "./commands/search.mjs";
import { runWrap } from "./commands/wrap.mjs";
import { runVerify } from "./commands/verify.mjs";
import { runInit } from "./commands/init.mjs";
import { runTail } from "./commands/tail.mjs";
import { runWatch } from "./commands/watch.mjs";
import { runDesk } from "./commands/desk.mjs";
import { runLead } from "./commands/lead.mjs";
import { runLine } from "./commands/line.mjs";
import { runCompare } from "./commands/compare.mjs";
import { runClaim, runRelease } from "./commands/claim.mjs";
import { runDevice } from "./commands/device.mjs";

export { buildHubArgs, inferSessionAgent, summarizeConsent } from "./common.mjs";
export {
  countWorktrees,
  gatherStatus,
  parseRuns,
  pickLatestBench,
  readInflight,
  renderStatus,
} from "./commands/status.mjs";
export { ageLabel, planPrune } from "./commands/worktree.mjs";
export { estimateGo, humanTokens, opencodeStatsCommand } from "./commands/usage.mjs";
export { readClaims } from "./commands/claim.mjs";

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] ?? "status";
  if (command === "status") return runStatus(argv);
  if (command === "live") return runLive(argv);
  if (command === "tail") return runTail(argv);
  if (command === "watch") return runWatch(argv);
  if (command === "desk") return runDesk(argv);
  if (command === "brief") return runBrief(argv);
  if (command === "search") return runSearch(argv.slice(1));
  if (command === "wrap") return runWrap(argv.slice(1));
  if (command === "report") return runReport(argv);
  if (command === "spend") return runSpend(argv);
  if (command === "doctor") return runDoctor(argv);
  if (command === "models") return runModels(argv);
  if (command === "run") return runAgent(argv);
  if (command === "handoff") return runHandoff(argv);
  if (command === "tasks") return runTasks(argv);
  if (command === "attach") return attach(argv);
  if (command === "path") return runPath(argv.slice(1));
  if (command === "bench") return runBench(argv.slice(1));
  if (command === "usage") return runUsage(argv.slice(1));
  if (command === "limits") return runLimits(argv.slice(1));
  if (command === "worktree") return runWorktree(argv.slice(1));
  if (command === "clean") return runClean(argv.slice(1));
  if (command === "verify") return runVerify(argv.slice(1));
  if (command === "init") return runInit(argv.slice(1));
  if (command === "lead") return runLead(argv);
  if (command === "line") return runLine(argv);
  if (command === "compare") return runCompare(argv.slice(1));
  if (command === "claim") return runClaim(argv);
  if (command === "release") return runRelease(argv);
  if (command === "device") return runDevice(argv.slice(1));
  if (command === "-h" || command === "--help" || command === "help") {
    process.stdout.write(
      [
        "usage: hubctl <command>",
        "",
        "  init [--workspace] [--dry-run]   first-time setup: local consent.json and agents.json, pre-commit hook; --workspace adds the client launcher files",
        "  status [--json] [--no-color]     one-shot snapshot",
        "  brief [--json] [--project NAME]  the state of the world in <=40 lines; with --project, only that project's notes",
        "  search \"text\" [--since DATE] [--source runs|notes|git] [--json]   full-text search of runs, notes and git history (index: logs/index.db)",
        "  wrap [--json] [--write --yes] [--mark]   draft of the session-end JOURNAL entry (commits, bad runs, warnings, dirty repos)",
        "  live [--once] [--json] [--interval MS] [--no-external]  who is working now; q quits, r refreshes, p pauses",
        "  tail [task|pid|session] [--all] [--lines N] [--no-follow]   follow a headless run's transcript readably; --all mixes every active run",
        "  desk [--herdr] [--slots 4|6] [--once]   the agent desk: a board of every run; in Herdr also a grid of live panels, one run each",
        "  watch [--herdr] [--dry-run]      open a separate window: live on top, tail --all below (Windows Terminal, or Herdr)",
        "  report [--days N] [--json] [--no-color]   completed turns by agent and model",
        "  spend [--days N] [--date YYYY-MM-DD] [--by day,project,agent,model]",
        "  doctor [--json] [--fast]         config coherence: consent vs registry, limits, expiry, doc links, OpenCode MCP",
        "  models --codex [--json]          newest Codex model per family vs models.json (informational)",
        "  run <agent> [--worktree] [--model ID]   run one agent through hub-acp",
        "  handoff <agent> [--cwd DIR] [--note TEXT] [--dry-run]   relay this tree to another agent (quota ran out)",
        "  claim [--cwd DIR] --agent NAME  reserve this repository for an interactive session (30m, refreshed by each claim)",
        "  release [--cwd DIR] [--agent NAME]  release the repository claim",
        "  device doctor|install|shot|logs  put a build on the phone and check it starts (hubctl device --help)",
        "  tasks add|list|show|run|done|block|cancel|retry   the thin work queue (hubctl tasks --help)",
        "  lead [--herdr] [--model opus|sonnet] [--effort medium]   open the project lead (Claude Code in roles/lead): plans, queues and rejects; never accepts",
        "  line [--watch] [--plain]   one line for a header: the lead's state and the queue (running, queued, review, owner)",
        "  compare \"prompt\" [--model provider:model ...] [--json]   the same prompt to several models; local ones by default (--list)",
        "  attach <session> [--agent NAME]  resume a session",
        "  path <path> [--json]             both spellings of one path (Windows/WSL)",
        "  bench [args...]                  run the benchmark (passes --dry-run, --reps, --model through)",
        "  usage [--days N] [--json]        estimated allowance spent, per Go model, plus the Claude window",
        "  clean [--yes]                    tidy clean worktrees; retain unconfirmed inflight records",
        "  verify [dir] [--cmd CMD] [--timeout MS] [--json]   run the repo's tests and return their exit code",
        "  worktree [--prune] [--force]     list agent worktrees; --prune removes the clean ones",
        "",
      ].join("\n"),
    );
    return;
  }
  process.stderr.write(`unknown command: ${command}\n`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`hubctl: ${error.message}\n`);
    process.exitCode = 1;
  });
}
