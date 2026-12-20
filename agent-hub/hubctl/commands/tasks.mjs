/**
 * `hubctl tasks` — the thin work queue.
 *
 * One SQLite file, one worktree per task, every run through hub-acp so
 * consent, write scope, budget and the audit line stay in one place.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import {
  createWorktree,
  removeWorktree,
  repoInfo,
  worktreeHasChanges,
  worktreePath,
} from "../../acp/worktree.mjs";
import {
  addTask,
  claimNext,
  costAmount,
  finishTask,
  getTask,
  listTasks,
  openTaskDb,
  parseAge,
  pruneTasks,
  renderTask,
  renderTasks,
  retryTask,
  setTaskWorktree,
} from "../tasks.mjs";
import { acceptTask, rejectTask } from "../task-review.mjs";
import { initRepo, preflight, renderPreflight } from "../task-preflight.mjs";
import { buildReport, gitFacts } from "../task-report.mjs";
import { applyTemplate, parseVars } from "../task-templates.mjs";
import { runInSandbox } from "../sandbox-run.mjs";
import { afterFailure } from "../task-escalation.mjs";
import { spawnSync } from "node:child_process";
import { CLAIMS_DIR, liveClaimFor } from "./claim.mjs";

function gitHead(cwd) {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : null;
}
import { HUB_ACP, ROOT, STATE_DIR, TASKS_DB, stamp } from "../common.mjs";

const TASK_USAGE = `usage: hubctl tasks <command>

  add --repo DIR --agent NAME (--prompt TEXT | --prompt-file F | --prompt -)
      [--title T] [--acceptance A] [--budget USD] [--model ID] [--parent ID]
      [--init] [--no-preflight] [--template NAME [--var key=value]...]
      --template wraps the prompt in hubctl/templates/NAME.md (change, fix,
      review, audit): working rules plus the final report the agent must give
      checks first: git repo, a first commit, an author identity, the agent's
      grant covering the repo; --init runs git init and the first empty commit
  list [--state STATE] [--limit N] [--json]
  show <id> [--json]
  run [--once] [--parallel N] [--permission allow-all|allow-reads|deny]
      [--timeout MS] [--budget USD] [--dry-run] [--herdr]
      [--sandbox [--sandbox-memory 4g] [--sandbox-cpus 2]]
      --herdr runs the queue in a tab of the open Herdr; each agent gets its own tab
      --sandbox runs each task in a fresh Docker Sandboxes microVM (claude, opencode)
      from the newest agentichub/<agent> template: only the worktree is writable,
      the git dir is read-only (no commits inside: accept --commit does it).
      With --sandbox a failed or timed-out task is retried once, then moved up
      (opencode or claude haiku -> claude sonnet), then left for the owner;
      --no-escalate turns that off. A consent denial is never retried.
  done <id> --evidence TEXT|PATH
  block <id> --reason TEXT
  cancel <id>
  retry <id>
  prune --state cancelled|done|blocked --older AGE [--dry-run]
      delete closed tasks that finished more than AGE ago (7d, 12h, 30m); keeps
      any whose worktree is still on disk; copies hub.db to hub.db.bak-<stamp>
      first; evidence files and the audit log are not touched
  accept <id> [--commit MSG] [--cmd "TESTS"] [--no-verify] [--copy PATH]...
      test the worktree, fast-forward the main branch to it, copy ignored
      artifacts, remove the worktree and mark the task done with the evidence
  report <id>          the queue's report: commits, diff, uncommitted files, agent summary
  diff <id> [--stat]   what the task's worktree changed (uncommitted diff and new files), read-only
  wait [<id>...] [--timeout MS] [--interval MS]
      block until those tasks (default: all queued/running) finish; bell at the end,
      exit 1 if any ended blocked or cancelled, 2 on timeout
  reject <id> --reason TEXT [--no-escalate]
      requeue with the review appended; the next run continues in the same worktree.
      After two tries on one rung it moves the task up the ladder, or to the owner
`;

function warnClaimed(repo) {
  const claim = liveClaimFor(repo, { claimsDir: CLAIMS_DIR });
  if (!claim) return;
  const who = claim.malformed ? 'an unreadable claim' : `agent ${claim.agent ?? '?'}`;
  process.stderr.write(`warning: ${claim.repo ?? repo} is claimed by ${who}; a hub write could collide with its work (release: hubctl release --cwd "${claim.repo ?? repo}")\n`);
}

function openTasks() {
  mkdirSync(dirname(TASKS_DB), { recursive: true });
  return openTaskDb(TASKS_DB);
}

function taskFlag(argv, name, fallback = null) {
  const index = argv.indexOf(name);
  if (index < 0) return fallback;
  const value = argv[index + 1];
  if (value == null) throw new Error(`${name} needs a value`);
  return value;
}

function taskPrompt(argv) {
  const inline = taskFlag(argv, "--prompt");
  const file = taskFlag(argv, "--prompt-file");
  if (inline != null) return inline;
  if (file != null) return readFileSync(resolve(file), "utf8");
  if (!process.stdin.isTTY) return readFileSync(0, "utf8");
  throw new Error("no prompt: use --prompt, --prompt-file, or pipe stdin");
}

function captureChild(execPath, args, input) {
  return new Promise((resolvePromise) => {
    const child = spawn(execPath, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => resolvePromise({ code: 1, stdout, stderr: `${stderr}${error.message}` }));
    child.on("close", (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

function parseHubResult(stdout) {
  const start = stdout.indexOf("{");
  if (start < 0) return null;
  try { return JSON.parse(stdout.slice(start)); } catch { return null; }
}

async function runOneTask(db, task, opts) {
  warnClaimed(task.repo);
  const info = repoInfo(task.repo);
  if (!info) throw new Error(`not a git repository: ${task.repo}`);
  // A rejected task continues in the worktree it already has.
  const reuse = task.worktree && existsSync(task.worktree) && repoInfo(task.worktree);
  const tree = reuse ? task.worktree : worktreePath(info.commonDir, stamp(), task.agent);
  if (!reuse) createWorktree(info.root, tree);
  setTaskWorktree(db, task.id, tree);
  const base = gitHead(tree);
  const started = Date.now();
  const launched = opts.sandbox
    ? await runInSandbox({ task, tree, commonDir: info.commonDir, opts })
    : await launchViaHubAcp(task, tree, opts);
  return recordRun(db, task, { ...launched, tree, base, info, started });
}

function launchViaHubAcp(task, tree, opts) {
  const args = [
    HUB_ACP,
    "--agent", task.agent,
    "--prompt", "-",
    "--cwd", tree,
    "--permission", opts.permission,
    "--budget", String(task.budget ?? opts.budget),
    "--timeout", String(opts.timeout),
    "--json",
    "--task-id", task.id,
  ];
  if (task.model) args.push("--model", task.model);
  return captureChild(process.execPath, args, task.prompt).then((run) => ({ ...run, result: parseHubResult(run.stdout) }));
}

function recordRun(db, task, { code, stdout, stderr, result, tree, base, info, started }) {
  const ok = code === 0 && result?.ok === true;
  const cost = costAmount(result?.cost);

  const evidenceDir = join(STATE_DIR, "logs", "tasks");
  mkdirSync(evidenceDir, { recursive: true });
  const evidence = join(evidenceDir, `${task.id}.json`);
  writeFileSync(
    evidence,
    JSON.stringify({ task: task.id, code, ok, result, stderr: stderr.slice(-4000) }, null, 2),
  );

  // The queue's own report, from git, before a clean worktree is removed.
  const facts = gitFacts(tree, base);
  const changed = worktreeHasChanges(tree);
  if (!changed) removeWorktree(info.root, tree);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const report = buildReport({ task, run: result, code, facts, worktree: changed ? tree : null, seconds });
  writeFileSync(join(evidenceDir, `${task.id}-report.md`), report, "utf8");

  const finished = finishTask(db, task.id, {
    state: ok ? "review" : "blocked",
    evidence,
    result: report,
    exitCode: code,
    cost,
    error: ok ? null : (result?.error ?? stderr.trim().slice(-500) ?? `exit ${code}`),
    worktree: changed ? tree : null,
  });
  const costLabel = finished.cost == null ? "-" : `$${Number(finished.cost).toFixed(3)}`;
  process.stdout.write(
    `${finished.id}  ${finished.state.padEnd(8)} ${finished.agent.padEnd(9)} ${seconds}s ${costLabel}` +
    `${changed ? `  worktree ${tree}` : ""}\n`,
  );
  return { ...finished, runStatus: result?.status ?? (ok ? "ok" : "failed") };
}

async function runTaskQueue(argv) {
  const opts = {
    once: argv.includes("--once"),
    parallel: Number(taskFlag(argv, "--parallel", 1)),
    permission: taskFlag(argv, "--permission", "allow-all"),
    timeout: Number(taskFlag(argv, "--timeout", 600_000)),
    budget: Number(taskFlag(argv, "--budget", 0.5)),
    dryRun: argv.includes("--dry-run"),
    sandbox: argv.includes("--sandbox"),
    sandboxMemory: taskFlag(argv, "--sandbox-memory", "4g"),
    sandboxCpus: Number(taskFlag(argv, "--sandbox-cpus", 2)),
  };
  opts.escalate = opts.sandbox && !argv.includes("--no-escalate");
  if (!Number.isInteger(opts.parallel) || opts.parallel < 1) throw new Error("--parallel must be >= 1");

  const db = openTasks();
  if (opts.dryRun) {
    const next = listTasks(db, { state: "queued", limit: 1 })[0];
    if (!next) return process.stdout.write("no queued tasks\n");
    warnClaimed(next.repo);
    process.stdout.write(`${renderTask(next)}\n  repo ${next.repo}\n  agent ${next.agent}\n  worktree under .git/agent-worktrees\n`);
    return;
  }

  const worker = async () => {
    for (;;) {
      const task = claimNext(db);
      if (!task) return;
      try {
        const finished = await runOneTask(db, task, opts);
        if (opts.escalate && finished.state === "blocked") {
          const { action, task: next } = afterFailure(db, finished.id, finished.runStatus);
          if (action === "retry") process.stdout.write(`${next.id}  retry    ${next.agent} (attempt ${next.attempts + 1})\n`);
          if (action === "escalate") process.stdout.write(`${next.id}  escalate -> ${next.agent}${next.model ? ` (${next.model})` : ""}\n`);
          if (action === "owner") process.stdout.write(`${next.id}  owner    ${next.error}\n`);
        }
      } catch (error) {
        finishTask(db, task.id, { state: "blocked", error: error.message });
        process.stderr.write(`${task.id}  blocked  ${error.message}\n`);
      }
      if (opts.once) return;
    }
  };
  await Promise.all(Array.from({ length: opts.parallel }, worker));
}

const OPEN_STATES = new Set(["queued", "running"]);

/**
 * Block until the named tasks (default: every queued or running one) leave
 * queued/running. One line per task as it finishes, a bell at the end, exit 1
 * when any ended blocked or cancelled, 2 on timeout.
 */
async function waitTasks(db, argv) {
  const timeout = Number(taskFlag(argv, "--timeout", 0));
  const interval = Number(taskFlag(argv, "--interval", 5000));
  let ids = argv.filter((arg, i) => !arg.startsWith("--") && !["--timeout", "--interval"].includes(argv[i - 1]));
  if (!ids.length) ids = [...listTasks(db, { state: "running", limit: 1000 }), ...listTasks(db, { state: "queued", limit: 1000 })].map((t) => t.id);
  if (!ids.length) return process.stdout.write("nothing queued or running\n");
  for (const id of ids) if (!getTask(db, id)) throw new Error(`no such task: ${id}`);
  const pending = new Set(ids);
  const ended = [];
  const deadline = timeout > 0 ? Date.now() + timeout : Infinity;
  process.stderr.write(`waiting for ${pending.size} task(s)…\n`);
  for (;;) {
    for (const id of [...pending]) {
      const task = getTask(db, id);
      if (OPEN_STATES.has(task.state)) continue;
      pending.delete(id);
      ended.push(task);
      process.stdout.write(`${renderTask(task)}${task.worktree ? `\n  worktree ${task.worktree}` : ""}\n`);
    }
    if (!pending.size) break;
    if (Date.now() > deadline) {
      process.stderr.write(`timeout: ${pending.size} still open (${[...pending].join(", ")})\n`);
      process.exitCode = 2;
      return;
    }
    await new Promise((done) => setTimeout(done, interval));
  }
  const bad = ended.filter((t) => t.state === "blocked" || t.state === "cancelled");
  process.stdout.write(`\x07all ${ended.length} finished${bad.length ? ` · ${bad.length} blocked/cancelled` : ""} · read one with: hubctl tasks report <id>\n`);
  if (bad.length) process.exitCode = 1;
}

export function runTasks(argv) {
  const sub = argv[1] ?? "list";
  if (sub === "-h" || sub === "--help" || sub === "help") {
    process.stdout.write(TASK_USAGE);
    return;
  }
  const rest = argv.slice(2);
  const db = openTasks();

  if (sub === "add") {
    const repo = resolve(taskFlag(rest, "--repo", process.cwd()));
    warnClaimed(repo);
    const agent = taskFlag(rest, "--agent");
    if (!agent) throw new Error("a task needs --agent");
    if (rest.includes("--init")) {
      for (const step of initRepo(repo)) process.stderr.write(`init: ${step} in ${repo}\n`);
    }
    if (!rest.includes("--no-preflight")) {
      const failed = preflight({ repo, agent });
      if (failed.some((check) => !check.ok)) {
        throw new Error(`not queued, ${repo} is not ready for ${agent}:\n${renderPreflight(failed)}\n(--no-preflight queues it anyway)`);
      }
    }
    const template = taskFlag(rest, "--template");
    const rawPrompt = taskPrompt(rest);
    const task = addTask(db, {
      repo,
      agent,
      prompt: template
        ? applyTemplate(template, { prompt: rawPrompt, acceptance: taskFlag(rest, "--acceptance"), vars: parseVars(rest) })
        : rawPrompt,
      title: taskFlag(rest, "--title") ?? rawPrompt.split("\n")[0].trim().slice(0, 80),
      acceptance: taskFlag(rest, "--acceptance"),
      budget: taskFlag(rest, "--budget") == null ? null : Number(taskFlag(rest, "--budget")),
      model: taskFlag(rest, "--model"),
      parent: taskFlag(rest, "--parent"),
    });
    process.stdout.write(`${renderTask(task)}\n`);
    return;
  }

  if (sub === "list") {
    const state = taskFlag(rest, "--state");
    const limit = Number(taskFlag(rest, "--limit", 100));
    const rows = listTasks(db, { state, limit, recent: true });
    if (rest.includes("--json")) return process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    return process.stdout.write(renderTasks(rows));
  }

  if (sub === "show") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    if (!id) throw new Error("usage: hubctl tasks show <id>");
    const task = getTask(db, id);
    if (!task) throw new Error(`no such task: ${id}`);
    return process.stdout.write(JSON.stringify(task, null, 2) + "\n");
  }

  if (sub === "run" && rest.includes("--herdr")) return import("./watch.mjs").then((m) => m.runQueueInHerdr(rest));
  if (sub === "run") return runTaskQueue(rest);

  if (sub === "done") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    const evidence = taskFlag(rest, "--evidence");
    if (!id) throw new Error("usage: hubctl tasks done <id> --evidence TEXT|PATH");
    const task = finishTask(db, id, { state: "done", evidence });
    process.stdout.write(`${renderTask(task)}\n`);
    return;
  }

  if (sub === "block") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    const reason = taskFlag(rest, "--reason");
    if (!id) throw new Error("usage: hubctl tasks block <id> --reason TEXT");
    const task = finishTask(db, id, { state: "blocked", error: reason });
    process.stdout.write(`${renderTask(task)}\n`);
    return;
  }

  if (sub === "cancel") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    if (!id) throw new Error("usage: hubctl tasks cancel <id>");
    process.stdout.write(`${renderTask(finishTask(db, id, { state: "cancelled" }))}\n`);
    return;
  }

  if (sub === "retry") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    if (!id) throw new Error("usage: hubctl tasks retry <id>");
    process.stdout.write(`${renderTask(retryTask(db, id))}\n`);
    return;
  }

  if (sub === "prune") {
    const state = taskFlag(rest, "--state");
    const older = taskFlag(rest, "--older");
    if (!state || !older) throw new Error("usage: hubctl tasks prune --state cancelled|done|blocked --older 7d [--dry-run]");
    const dryRun = rest.includes("--dry-run");
    const plan = pruneTasks(db, { state, olderMs: parseAge(older), dryRun: true, worktreeExists: existsSync });
    for (const { task, reason } of plan.kept) process.stdout.write(`kept     ${task.id}  ${reason}\n`);
    if (!plan.removed.length) return process.stdout.write(`nothing to prune (${state}, older than ${older})\n`);
    if (dryRun) {
      for (const task of plan.removed) process.stdout.write(`would rm ${renderTask(task)}\n`);
      return process.stdout.write(`${plan.removed.length} task(s) would be removed (dry run)\n`);
    }
    const backup = `${TASKS_DB}.bak-${stamp()}`;
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    copyFileSync(TASKS_DB, backup);
    const { removed } = pruneTasks(db, { state, olderMs: parseAge(older), worktreeExists: existsSync });
    for (const task of removed) process.stdout.write(`removed  ${renderTask(task)}\n`);
    return process.stdout.write(`${removed.length} task(s) removed · backup ${backup}\n`);
  }

  if (sub === "accept") {
    const id = rest.find((arg, i) => !arg.startsWith("--") && !["--commit", "--cmd", "--copy", "--timeout"].includes(rest[i - 1]));
    if (!id) throw new Error("usage: hubctl tasks accept <id> [--commit MSG] [--cmd TESTS] [--no-verify] [--copy PATH]");
    const copy = rest.flatMap((arg, i) => (arg === "--copy" ? [rest[i + 1]] : []));
    const outcome = acceptTask(db, id, {
      commit: taskFlag(rest, "--commit"),
      cmd: taskFlag(rest, "--cmd"),
      verify: !rest.includes("--no-verify"),
      copy,
      timeout: Number(taskFlag(rest, "--timeout", 600_000)),
      evidenceDir: join(STATE_DIR, "logs", "tasks"),
      log: (line) => process.stderr.write(`${line}\n`),
    });
    process.stdout.write(
      `${renderTask(outcome.task)}\n  merged ${outcome.branch} ${outcome.from.slice(0, 8)}..${outcome.sha.slice(0, 8)}` +
      `${outcome.verify ? ` · tests PASS` : " · tests skipped"}${outcome.copied.length ? ` · copied ${outcome.copied.join(", ")}` : ""}` +
      `${outcome.removed ? "" : " · worktree kept (remove failed)"}\n  evidence ${outcome.evidence}\n`,
    );
    return;
  }

  if (sub === "report") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    if (!id) throw new Error("usage: hubctl tasks report <id>");
    const task = getTask(db, id);
    if (!task) throw new Error(`no such task: ${id}`);
    return process.stdout.write(task.result ? `${task.result.trimEnd()}\n` : `${renderTask(task)}\n(no report yet)\n`);
  }

  if (sub === "wait") return waitTasks(db, rest);

  if (sub === "diff") {
    const id = rest.find((arg) => !arg.startsWith("--"));
    if (!id) throw new Error("usage: hubctl tasks diff <id> [--stat]");
    const task = getTask(db, id);
    if (!task) throw new Error(`no such task: ${id}`);
    if (!task.worktree || !existsSync(task.worktree)) return process.stdout.write("no worktree left (no changes, or already accepted)\n");
    const git = (args) => spawnSync("git", ["-C", task.worktree, ...args], { encoding: "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 }).stdout ?? "";
    const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
    process.stdout.write(git(["diff", rest.includes("--stat") ? "--stat" : "--no-color", "HEAD"]));
    if (untracked.length) process.stdout.write(`\nnew files (${untracked.length}):\n${untracked.map((f) => `  ${f}`).join("\n")}\n`);
    return;
  }

  if (sub === "reject") {
    const id = rest.find((arg, i) => !arg.startsWith("--") && rest[i - 1] !== "--reason");
    if (!id) throw new Error("usage: hubctl tasks reject <id> --reason TEXT");
    process.stdout.write(`${renderTask(rejectTask(db, id, taskFlag(rest, "--reason"), { escalate: !rest.includes("--no-escalate") }))}\n`);
    return;
  }

  throw new Error(TASK_USAGE);
}
