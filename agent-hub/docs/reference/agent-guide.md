# Working with agents in this workspace

A short guide for the person at the keyboard. The rules agents must follow are in
[`docs/reference/agent-contract.md`](agent-contract.md); this page is how to *use* them well.

## Pick the agent

| Need | Use | Why |
|---|---|---|
| Daily work, edits, volume | **OpenCode** | Cheapest per task; the surface the hub plugs into |
| Hard reasoning, risky changes, review | **Claude Code** | Strongest; its quota is the scarce one, so spend it where it matters |

Tool references: [Claude Code](claude-code-reference.md) · [OpenCode](opencode-reference.md).

## The three habits that prevent most damage

1. **One writer per tree.** Two agents editing the same checkout overwrite each
   other. Give a parallel agent its own worktree (`--worktree`). A run inside a
   hub worktree (`<repo>/.git/agent-worktrees/<id>`) is guarded: the repo path
   in its prompt is rewritten to the worktree, a permission request to edit
   outside it is refused, and an edit reported outside it (allow-all agents
   never ask) stops the turn with status `escaped`. The guard sees tool calls,
   not shell commands; `AGENT_HUB_ALLOW_OUTSIDE=1` turns it off for one run.
2. **Say where it may write.** The hub refuses `allow-all` outside the grant's
   `writeTrees`. Widening a grant is a decision for the owner, not for an agent.
3. **Leave a baton.** Chat history is not shared between agents. Before stopping,
   write what was done and the exact next step where the next session will read
   it ([session continuity](session-continuity.md)).

## Calling another agent

```bash
# one agent, through the consent gate
node acp/hub-acp.mjs --agent claude --prompt "..." --cwd <repo> --permission allow-all

# hand a tree to another agent when one runs out of quota
hub handoff claude --cwd <repo> --note "what to do next"
```

Everything is logged to `workspaces-panel/logs/runs.jsonl`.

## When something looks wrong

| Symptom | First check |
|---|---|
| An agent was refused | `hubctl doctor` — consent expired, path outside `writeTrees`, daily cap |
| Costs look off | `hubctl spend`; plan quotas are in the panel's AI Usage page |
| End of a session: draft the JOURNAL entry | `hubctl wrap` prints it; `--write --yes` files it and moves the marker; `--mark` moves only the marker |
| Did we already hit this before | `hubctl search "text"` (runs, notes, git; `--since`, `--source`; index `workspaces-panel/logs/index.db` rebuilds itself) |
| Verify a diff an agent could not test | `hubctl verify <worktree>` (runs the repo's own tests; `--cmd` overrides) |
| Start of a session: what is the state | `hubctl brief` (≤40 lines; `--json`; watch more repos in `workspaces-panel/working/repos-vigilados.txt`) |
| Which agent is working right now | `hubctl live` |
| Leftover checkouts and old backups | `hubctl clean` (dry run) |
| Too many old conversations | the `/chats` panel in OpenCode |
| A queued task blocks at once ("not a git repository", "invalid reference: HEAD", "Author identity unknown", writeTrees) | `tasks add` now checks these before queueing and prints the fix; `--init` runs `git init` and the first empty commit (never an identity, never a grant) |
| Write a task prompt without retyping the rules | `tasks add --template change\|fix\|review\|audit --prompt "..."` wraps it in `hubctl/templates/<name>.md` (stay in your copy, test, commit, end with a report); `--acceptance` and `--var key=value` fill the placeholders, and a missing one refuses to queue |
| What did a task actually do | `hubctl tasks report <id>`: the queue's own report from git (commits since the start, diff stat, uncommitted files) with the agent's final text under it (a long one keeps its start and its end), also when the turn was cut; saved as `logs/tasks/<id>-report.md` |
| Tell me when the queue is done | `hubctl tasks wait` (or `wait <id>...`, `--timeout MS`): one line per task as it ends, a bell at the end; exit 1 if any ended blocked or cancelled |
| A task in `review` is good | `hubctl tasks accept <id>`: runs the repo's tests in the worktree (`--cmd` to choose, `--no-verify` to skip), fast-forwards the main branch to it, copies ignored artifacts named with `--copy PATH`, removes the worktree and marks it done with the evidence log. Uncommitted work needs `--commit "msg"`; if the branch moved it asks for a rebase instead of merging |
| Clear out old cancelled or done tasks | `hubctl tasks prune --state cancelled --older 7d` (`--dry-run` first): keeps tasks with a worktree on disk, backs up `hub.db`, leaves evidence and the audit log |
| A task in `review` needs changes | `hubctl tasks reject <id> --reason "..."`: requeued with the review appended to its prompt; the next run continues in the same worktree |

## What does not belong here

Personal state (the owner's roadmap, handoff and journal) lives in the git-ignored
`workspaces-panel/working/` folder, so a fork gets a clean, generic repo. General notes and research
live in the external knowledge vault, not in this repository.
