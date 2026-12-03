/**
 * `hubctl clean` — one place to tidy what agents leave behind.
 *
 * Dry run by default: it prints what it would remove. `--yes` removes it.
 *  - unlocked agent worktrees without edits or unreferenced commits (work needs
 *    `hubctl worktree --prune --force` on purpose, never this command)
 * Inflight records are retained: a dead wrapper does not prove its agent or
 * daemon has stopped. Inspect these records and the associated tree manually.
 */
import { readInflight } from "./status.mjs";
import { agentWorktrees, removeIdleWorktree, repoRoots } from "./worktree.mjs";

export function planClean({ worktrees = [], inflight = [] } = {}) {
  return {
    worktrees: worktrees.filter((w) => !w.dirty && !w.locked && !w.referenced && !w.inflight).map((w) => w.path),
    keptDirty: worktrees.filter((w) => w.dirty).map((w) => w.path),
    keptLocked: worktrees.filter((w) => w.locked).map((w) => w.path),
    keptSessions: worktrees.filter((w) => w.referenced).map((w) => w.path),
    keptInflightTrees: worktrees.filter((w) => w.inflight).map((w) => w.path),
    inflight: [],
    keptInflight: inflight.filter((run) => run.alive === false && run.file).map((run) => run.file),
  };
}

export async function runClean(argv) {
  const apply = argv.includes("--yes");
  const asJson = argv.includes("--json");
  const worktrees = agentWorktrees(repoRoots(argv));
  const repoOf = new Map(worktrees.map((w) => [w.path, w.repo]));

  const plan = planClean({ worktrees, inflight: readInflight() });

  const done = { worktrees: [], inflight: [], failed: [] };
  if (apply) {
    for (const path of plan.worktrees) (removeIdleWorktree(repoOf.get(path), path) ? done.worktrees : done.failed).push(path);
  }

  if (asJson) {
    process.stdout.write(JSON.stringify({ apply, plan, done }, null, 2) + "\n");
    return;
  }
  const verb = apply ? "removed" : "would remove";
  const nothing = !plan.worktrees.length && !plan.inflight.length;
  process.stdout.write(`clean · ${apply ? "applying" : "dry run (add --yes to apply)"}\n\n`);
  process.stdout.write(`worktrees  ${verb} ${apply ? done.worktrees.length : plan.worktrees.length} clean`);
  process.stdout.write(plan.keptDirty.length ? `, keeping ${plan.keptDirty.length} with changes\n` : "\n");
  for (const path of plan.worktrees) process.stdout.write(`  ${path}\n`);
  for (const path of plan.keptDirty) process.stdout.write(`  kept (changes) ${path}\n`);
  for (const path of plan.keptLocked) process.stdout.write(`  kept (tree lock) ${path}\n`);
  for (const path of plan.keptSessions) process.stdout.write(`  kept (session reference or unreadable registry) ${path}\n`);
  for (const path of plan.keptInflightTrees) process.stdout.write(`  kept (inflight record present or unreadable) ${path}\n`);
  process.stdout.write(`inflight   keeping ${plan.keptInflight.length} with dead wrapper; inspect before removal\n`);
  for (const file of plan.keptInflight) process.stdout.write(`  kept (unconfirmed agent) ${file}\n`);
  for (const path of done.failed) process.stdout.write(`  failed ${path}\n`);
  if (nothing && !plan.keptDirty.length && !plan.keptLocked.length && !plan.keptSessions.length && !plan.keptInflightTrees.length && !plan.keptInflight.length) process.stdout.write("\nnothing to clean\n");
}
