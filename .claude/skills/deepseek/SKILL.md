---
name: deepseek
description: Delegate a bounded coding, review or text task to DeepSeek through OpenCode, without the hub. Use when the user asks to pass work to DeepSeek or OpenCode, or when a task is mechanical enough to hand off and you will check the result.
---

# Delegate to DeepSeek through OpenCode

You stay in charge: you write the task, then you check the result.

## Before

1. Work from the project root. One writer per tree: while DeepSeek edits, do not
   edit the same checkout.
2. Commit or note the current state (`git status`), so its changes can be told apart.
3. Look for links that leave the project. The permissions do **not** stop reads or
   writes through them:

   ```bash
   find . -type l -not -path './.git/*' -exec realpath -m {} + | grep -v "^$(pwd -P)/"
   ```

   If it prints anything, tell the user and do not delegate until they agree.

## Run

`SKILL_DIR` is the folder holding this file.

```bash
OPENCODE_CONFIG_CONTENT="$(cat "$SKILL_DIR/permissions.json")" \
opencode run --standalone --agent delegado -m opencode-go/deepseek-v4.1-flash "$(cat <<'TASK'
Goal: ...
Files: ...
Done when: ...
Report back: what you changed and what you could not do.
TASK
)"
```

- Inside Claude Code's `/sandbox` the home folder is hidden, so `opencode` and its
  login are not found. Run this one command outside the sandbox (it goes through
  the permission check); do not widen the sandbox for it. DeepSeek is then held only
  by the permissions below.
- A run takes a few minutes: give it a 10-minute timeout.
- Keep every flag. Without `--standalone` a running OpenCode service ignores the
  permissions variable. Never add `--auto`.
- If it says `Agent not found: "delegado"`, the permissions were not loaded: fix
  the path. Do not drop `--agent`.
- DeepSeek sees nothing of this conversation: the task must carry the goal, paths,
  acceptance criteria and constraints.
- Follow up in the same conversation with `-c` (or `-s <session id>`).

## What DeepSeek can do

Read, list and edit files of the project. It has **no shell, no grep, no network,
no subagents and no MCP**, so it cannot run tests: you do that.

## After

1. Read the whole diff **before running anything**: tests execute the code it wrote,
   with your permissions.
2. Check its claims as well as its changes: a report can be partly wrong.
3. Run the tests yourself and report what DeepSeek did, separately from what you checked.

## Limits of these permissions

They are OpenCode's own rules, not an operating-system sandbox. Tested with
OpenCode 2.6.7 on Linux, and used with the real model on Fedora ([evidence](../../../agent-hub/docs/direction.md#permission-test)).
For work or code you do not trust, use a container or VM.

## Install for every project

Copy this folder to `~/.claude/skills/deepseek/`.
