// task-escalation.mjs -- what happens to a task after it fails or is rejected.
//
// The ladder is short on purpose: the cheap workers (OpenCode on its flat
// plan, Claude Haiku for mechanical work) get two attempts each; then the task
// moves up to Claude Sonnet, which also gets two; then the owner decides. A
// consent denial is never retried or escalated: it is the owner's call.
import { finishTask, getTask } from './tasks.mjs';

export const ATTEMPTS_PER_RUNG = 2;
export const TOP = { agent: 'claude', model: 'sonnet' };

/** The next rung for a task, or null when it is already on the top one. */
export function nextRung(task) {
  if (task.agent === 'opencode') return TOP;
  if (task.agent === 'claude' && /haiku/i.test(String(task.model ?? ''))) return TOP;
  return null;
}

function rungLabel(task) {
  return `${task.agent}${task.model ? ` (${task.model})` : ''}`;
}

/**
 * Move a task to `rung`, requeued with a note for the new worker. The worktree
 * stays: the stronger worker sees what was tried. Attempts restart at 0.
 */
export function escalateTask(db, id, rung, why, { now = new Date() } = {}) {
  const task = getTask(db, id);
  if (!task) throw new Error(`no such task: ${id}`);
  const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
  const prompt = `${task.prompt.trimEnd()}\n\n--- Escalation ${stamp}: ${rungLabel(task)} -> ${rungLabel(rung)} ---\n` +
    `${why}\nReview what is already in your copy: continue it if it helps, redo it if not.\n`;
  db.prepare(
    `UPDATE tasks SET agent = ?, model = ?, prompt = ?, attempts = 0, state = 'queued',
            started_at = NULL, finished_at = NULL, error = NULL WHERE id = ?`,
  ).run(rung.agent, rung.model ?? null, prompt, id);
  return getTask(db, id);
}

/** Park a task for the owner, keeping why. */
function toOwner(db, id, why) {
  return finishTask(db, id, { state: 'blocked', error: `needs owner: ${why}` });
}

/**
 * After a run ended blocked. `status` is the run's own status: only `failed`
 * and `timeout` are retried; `denied` and `rejected` wait for the owner.
 * Returns { action: 'retry'|'escalate'|'owner'|'none', task }.
 */
export function afterFailure(db, id, status) {
  const task = getTask(db, id);
  if (!task || task.state !== 'blocked') return { action: 'none', task };
  if (status !== 'failed' && status !== 'timeout') return { action: 'none', task };
  if (task.attempts < ATTEMPTS_PER_RUNG) {
    db.prepare("UPDATE tasks SET state = 'queued', started_at = NULL, finished_at = NULL WHERE id = ?").run(id);
    return { action: 'retry', task: getTask(db, id) };
  }
  const rung = nextRung(task);
  if (rung) {
    return { action: 'escalate', task: escalateTask(db, id, rung, `Falló ${task.attempts} veces con ${rungLabel(task)}: ${String(task.error ?? status).slice(0, 300)}`) };
  }
  return { action: 'owner', task: toOwner(db, id, `failed ${task.attempts} times on ${rungLabel(task)} (${status})`) };
}

/**
 * A rejection that would be the third attempt on this rung moves the task up
 * instead, or to the owner on the top rung. Returns null when a plain requeue
 * is right (the caller does it).
 */
export function escalationOnReject(db, task, reason) {
  if (task.attempts < ATTEMPTS_PER_RUNG) return null;
  const rung = nextRung(task);
  if (rung) {
    return escalateTask(db, task.id, rung, `Rechazada ${task.attempts} veces con ${rungLabel(task)}. Última revisión: ${reason}`);
  }
  return toOwner(db, task.id, `rejected ${task.attempts} times on ${rungLabel(task)}; last review: ${reason}`);
}
