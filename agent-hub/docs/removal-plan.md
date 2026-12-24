# Removal record

STATUS: done, 2026-12-23. AgenticHub was a hub for agents to delegate to each other; it is
now the panel, two skills and a few session commands ([direction](direction.md)).

| Phase | Removed | Tag with the code before it |
|---|---|---|
| 1 | Benchmarks and `compare` | `antes-de-adelgazar` |
| 2 | MCP server, fan-out, routing, sessions, jobs | `antes-de-adelgazar` |
| 3 | Terminal views, `lead`, the panel's Team page, `usage`, `limits`; `brief` trimmed | `antes-de-adelgazar` |
| — | Codex delegation and quota reading (token history kept) | `antes-de-quitar-codex` |
| 4 | Task queue, consent gate, audit log, worktrees, sandbox runner, `doctor`, `status`, `live`, `spend`, `hub ask` | `antes-de-fase-4` |
| 5 | Documentation of all the above | `antes-de-fase-4` |

Kept: `brief`, `wrap`, `handoff` (it now only prints the prompt), `search`, `device`, the
`sbx` setup scripts (deleted later; see [the notes](../tools/sbx/README.md)) and the music template.

## What is lost

- Spend caps, expiry and an audit log per delegation. OpenCode Go's flat plan limits
  spend; nothing replaces the log.
- Running a queue of tasks unattended, and calling Codex or Claude from another agent.
- Using the hub from a chat client over MCP.
- The claim that stopped two writers in one repository.

Not tried before removing: the skills on Windows.

## Bringing something back

`git show <tag>:<path>` reads a file; `git checkout <tag> -- <path>` restores it. Codex
quota: return `codex: { source, summary }` from
`workspaces-dashboard/tool/usage/allowance.mjs`; the panel still draws it.

## On a machine that used the old hub

Before pulling on Windows, finish or note the queued tasks: `hubctl tasks` is gone, and
their worktrees stay in `<repo>/.git/agent-worktrees/`. Then:

```powershell
Unregister-ScheduledTask -TaskName AgenticHub-Herdr -Confirm:$false   # if it exists
claude mcp remove agent-hub                                           # if registered
```

Also remove any `agent-hub` entry in OpenCode's global config, the `claim-hook` hook in
Claude Code's settings and any scheduled task that runs `run-consent-reminder.ps1`.
The `sbx` scripts were deleted afterwards, so remove their logon task too; it would
point at a missing file:

```powershell
Unregister-ScheduledTask -TaskName AgenticHub-Sbx-Daemon -Confirm:$false   # if it exists
```
