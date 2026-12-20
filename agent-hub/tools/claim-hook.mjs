#!/usr/bin/env node
// claim-hook.mjs -- Claude Code PostToolUse (Edit|Write) hook: reserve the
// repository of the file just edited (`hubctl claim`), so the hub does not
// accept a task over an interactive session's work.
//
// Hub task copies (.git/agent-worktrees) are skipped: a claim from one would
// block `accept` on the main repository. Never fails the edit: always exit 0.
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { claimRepo } from '../hubctl/commands/claim.mjs';

export function claimFromHook(input, options = {}) {
  const file = JSON.parse(input)?.tool_input?.file_path;
  if (typeof file !== 'string' || !file) return null;
  if (/[\\/]agent-worktrees[\\/]/i.test(file)) return null;
  let dir = dirname(file);
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
  return claimRepo(dir, { agent: 'claude', ...options });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    claimFromHook(readFileSync(0, 'utf8'));
  } catch {
    // A broken payload or an unreadable claim must not disturb the session.
  }
}
