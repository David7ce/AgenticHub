# roles/lead — the project lead

A Claude Code session with one job: turn a goal into small tasks in the
`hubctl tasks` queue, run them in sandboxes, review the results and report back.
It decides **what** gets done and **when it is done**. The workers decide
**how**, and the owner accepts.

```powershell
node hubctl/hubctl.mjs lead            # in this terminal
node hubctl/hubctl.mjs lead --herdr    # in a new "lead" tab of the running Herdr
node hubctl/hubctl.mjs lead --model sonnet   # when the weekly Opus quota is short
```

## Who does what

| Role | Model | Why |
|---|---|---|
| Lead (this folder) | Opus, medium effort | Splitting work and judging results is where a mistake costs the most. Reading little keeps it cheap. |
| Plan B lead | Sonnet | `--model sonnet` when the Opus quota runs low. |
| `reader` subagent | Haiku | Reads long diffs and reports and returns at most 10 lines, so the lead's context stays small. |
| `reviewer` subagent | Sonnet | Read-only review of risky work (permissions, money, secrets, several modules). |
| Default worker | OpenCode (`models.json` default) | Flat-rate subscription. |
| Mechanical worker | `claude --model haiku` | Renames, docs, repetitive tests. |
| Escalation worker | `claude --model sonnet` | After 2 failures, or for risky tasks. |

This follows the pattern from multi-agent research: a capable lead that
delegates and reads summaries does better than one large model doing
everything, provided the workers' tasks are small and checkable.

## Guard rails

- [`.claude/settings.json`](.claude/settings.json) runs in `dontAsk` mode, so
  anything not pre-approved is refused instead of asked (or auto-approved in
  auto mode); Claude Code still lets read-only commands such as `ls` through.
  It allows only the `hubctl` commands in the role's table, and denies `Edit`, `Write`, `git`, `rm`,
  `tasks accept`, `tasks done` and `tasks retry`. `hubctl lead` passes
  `--settings` explicitly, because Claude Code started in a subfolder of a
  repository does not apply it otherwise.
- [`hub.mjs`](hub.mjs) forwards to `../../hubctl/hubctl.mjs`, so the allow rules
  can name a command inside this folder.
- Workers run in Docker Sandboxes microVMs with the repository's `.git` mounted
  read-only. Only the owner's `tasks accept ID --commit "..."` writes to `main`.
- Retries and escalation are done by the queue, not the lead: see
  [cli.md](../../docs/reference/cli.md#retries-and-escalation-sandbox-runs).

## Tested

On 2026-12-06, a headless end-to-end run on a disposable repo:
`claude -p --model opus --effort medium --settings .claude/settings.json`. The
lead created a task with checkable criteria, ran it on OpenCode in a sandbox
(63 s), had the `reader` review it and returned the accept line. It took 5 turns
and 120 s, cost $0.40 at list price (Opus $0.399, Haiku $0.004) and hit no
permission denials. The owner's accept merged it with tests passing.

## Known limits

- Claude workers in sandbox mode need a consent grant that allows `allow-all` on
  the target repository's worktrees. Since 2026-12-06 the owner's grant covers
  `<repo>/.git/agent-worktrees` under the personal roots (a
  `ROOT/**/.git/agent-worktrees` entry in `writeTrees`), never the working trees,
  `Works\` or `Git-clones\`. A repo elsewhere is refused until the owner adds it.
- Large repositories have not been tested in sandbox mode.
