// task-report.mjs -- the report every finished task gets, whatever the agent said.
//
// An agent's last message is not a report: a turn cut by the timeout, the
// budget, the context ceiling or the worktree guard can end mid-sentence or
// with nothing. The queue writes its own from git -- the commits since the
// task started, the diff stat, the uncommitted files -- and puts the agent's
// final text under it. Pure apart from the git reads in `gitFacts`.
import { spawnSync } from 'node:child_process';

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? (r.stdout ?? '').trim() : null;
}

/** What git says the run did in `tree` since `base` (a commit sha). */
export function gitFacts(tree, base) {
  if (!tree) return { commits: [], stat: null, dirty: [] };
  const head = git(['rev-parse', 'HEAD'], tree);
  const range = base && head && base !== head ? `${base}..${head}` : null;
  return {
    commits: range ? (git(['log', '--oneline', '--no-decorate', range], tree) ?? '').split('\n').filter(Boolean) : [],
    stat: range ? git(['diff', '--shortstat', range], tree) : null,
    dirty: (git(['status', '--porcelain'], tree) ?? '').split('\n').filter(Boolean),
  };
}

const MAX_TEXT = 4000;
const HEAD_TEXT = 1500;

/**
 * Keep the start and the end of a long agent message. The end holds the
 * verdict; the start often holds the measurements or the plan, and cutting it
 * lost both (7 Dec: two timing reports arrived without their numbers).
 */
export function clipSummary(text, max = MAX_TEXT, head = HEAD_TEXT) {
  if (text.length <= max) return text;
  const tail = max - head;
  const dropped = text.length - max;
  return `${text.slice(0, head).trimEnd()}\n\n_(… ${dropped} characters cut from the middle …)_\n\n${text.slice(-tail).trimStart()}`;
}

/**
 * The report, as Markdown. `run` is what hub-acp returned (may be null when it
 * crashed); `facts` comes from gitFacts.
 */
export function buildReport({ task, run, code, facts, worktree, seconds }) {
  const status = run?.status ?? (code === 0 ? 'ok' : 'failed');
  const lines = [
    `## ${task.id} · ${task.title}`,
    '',
    `- agent: ${task.agent}${run?.model ? ` (${run.model})` : ''} · status: ${status} · exit ${code}` +
      `${seconds != null ? ` · ${seconds}s` : ''}${run?.stopReason ? ` · stop: ${run.stopReason}` : ''}`,
  ];
  if (run?.escaped) lines.push(`- stopped by the worktree guard: wrote ${run.escaped}`);
  if (run?.error) lines.push(`- error: ${String(run.error).slice(0, 300)}`);
  if (Array.isArray(run?.tools) && run.tools.length) lines.push(`- tool calls: ${run.tools.length}`);
  lines.push(`- worktree: ${worktree ?? 'none left (no changes)'}`);
  if (facts.commits.length) {
    lines.push(`- commits (${facts.commits.length}):`, ...facts.commits.slice(0, 20).map((c) => `  - ${c}`));
    if (facts.commits.length > 20) lines.push(`  - … ${facts.commits.length - 20} more`);
  } else {
    lines.push('- commits: none');
  }
  if (facts.stat) lines.push(`- diff: ${facts.stat}`);
  if (facts.dirty.length) {
    lines.push(`- uncommitted (${facts.dirty.length}):`, ...facts.dirty.slice(0, 15).map((f) => `  - \`${f}\``));
  }
  const text = String(run?.text ?? '').trim();
  lines.push('', '### Agent summary', '');
  if (!text) lines.push('_The agent left no final message._');
  else lines.push(clipSummary(text));
  if (status !== 'ok') lines.push('', `_The turn ended as **${status}**: the summary above may be incomplete._`);
  return `${lines.join('\n')}\n`;
}
