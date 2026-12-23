/**
 * `hubctl handoff` — print the relay prompt for whoever takes over this tree:
 * git state and an optional note. It only reads; no secrets, no file contents.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STATE_DIR } from '../common.mjs';

export const MAX_PROMPT = 3800;

function git(cwd, args, run = spawnSync) {
  const r = run('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return r.status === 0 ? String(r.stdout).trim() : '';
}

function clip(text, max) {
  const t = String(text ?? '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Where the open work is. Says nothing when this machine has no notes: a path that does not exist misleads. */
function notesLine(workingDir) {
  const roadmap = join(workingDir, 'ROADMAP.md');
  return existsSync(roadmap)
    ? `Open work: this project's block in ${roadmap}.`
    : '';
}

export function buildHandoffPrompt({ cwd, target = 'the next agent', from = 'the previous session', note = '', task = '', run = spawnSync, workingDir = join(STATE_DIR, 'working') }) {
  const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], run) || '?';
  const status = git(cwd, ['status', '--short'], run);
  const commits = git(cwd, ['log', '--oneline', '-n', '3'], run);
  const lines = [
    `You are ${target}, taking over work from ${from}.`,
    `Tree: ${cwd} (branch ${branch}). Treat it as live: you are the only writer.`,
    '',
    'First read the AGENTS.md of the tree, if it has one.',
    notesLine(workingDir),
    'Then continue; do not redo what the log below shows as done.',
    task ? `\nTask to carry out (the one ${from} was given):\n${clip(task, 1600)}` : '',
    note ? `\nInstruction from the owner: ${clip(note, 700)}` : '',
    status ? `\nUncommitted changes:\n${clip(status, 900)}` : '\nWorking tree is clean.',
    commits ? `\nLast commits:\n${commits}` : '',
    '\nRules: never print secrets; do not widen permissions; do not commit or push unless asked;',
    'finish by reporting what you did and the next step in your answer.',
  ];
  return clip(lines.filter((l) => l !== '').join('\n'), MAX_PROMPT);
}

export async function runHandoff(argv) {
  const opts = { cwd: process.cwd() };
  for (let i = 0; i < argv.length; i += 2) {
    const key = { '--cwd': 'cwd', '--to': 'target', '--from': 'from', '--note': 'note' }[argv[i]];
    if (!key || argv[i + 1] === undefined) throw new Error('usage: hubctl handoff [--cwd DIR] [--to NAME] [--from NAME] [--note TEXT]');
    opts[key] = argv[i + 1];
  }
  process.stdout.write(`${buildHandoffPrompt({ ...opts, cwd: resolve(opts.cwd) })}\n`);
}
