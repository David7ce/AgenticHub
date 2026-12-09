# Capabilities and stack

What AgenticHub does, how mature each part is, and what it requires. For the
component map read [Architecture](architecture.md); for commands, the
[CLI reference](reference/cli.md).

**Implemented** means the code exists and the offline tests cover it. **Manual**
means it was exercised by hand on the author's machine, not in CI. CI uses a fake
ACP agent, so no capability below has automated end-to-end tests with a real model.

## Stack: required, built in and optional

No external server or database service is required. Local state is Markdown, JSON
and embedded SQLite (`node:sqlite`) where transactional task management or
full-text search needs it. There are no npm dependencies to install.

| Category | What | Required? |
|---|---|---|
| Runtime | Node.js 22.13+ (`node:sqlite` is unflagged from there; it prints an "experimental" notice that `hub` filters) | **Yes** |
| Version control | Git, with a first commit and an author identity in each repo that tasks target | **Yes** |
| Agent clients | At least one of Claude Code, OpenCode, Codex, installed and signed in by you; the hub stores no credentials | **Yes**, one or more |
| Protocols | ACP (hub to agent, stdio) and MCP (chat client to hub, stdio) | Built in |
| Storage | Markdown and JSON files; embedded SQLite for the task queue (`hub.db`) and the search index (`index.db`, disposable) | Built in |
| Dashboard | Generated plain HTML, CSS and JavaScript; opens from disk | Optional |
| Isolation | Git worktrees (built in); Docker Sandboxes `sbx` microVMs (Windows only) | Sandbox optional |
| IDE | VS Code (the panel links to it and falls back to the raw file) | Optional |
| Terminal | PowerShell 7 or Git Bash on Windows, any shell elsewhere. Herdr is used only by `--herdr` flags | Optional |

## Agent clients

Clients are not equally supported.

| Client | Status |
|---|---|
| OpenCode | Primary worker. Native ACP (`opencode acp`); the only client with a verified read-only profile; the most audited runs. Also usable as a chat surface and in sandboxes. |
| Claude Code | Through the pinned `@agentclientprotocol/claude-agent-acp` adapter (fetched by `npx` on first run). Credentials must be in the same environment as the hub, which in practice means Windows. Usable as a chat surface and in sandboxes. |
| Codex | Through the pinned `@agentclientprotocol/codex-acp` adapter. Configured and probed, and used by the author on Windows (manual testing). The least exercised of the three; not covered by the sandbox probe. Treat as optional. |
| Hermes | In the registry and consent examples, disabled by default and experimental. |

Per-client notes: [Claude Code](reference/claude-code-reference.md),
[OpenCode](reference/opencode-reference.md), [Codex](reference/codex-reference.md).

## Capabilities

### Delegation
`hub ask`, `hub fanout` (several agents in parallel) and `hub route` (the router
picks an agent by cost, health and the audit log, with quota failover) run agents
over ACP. The same operations are MCP tools, so a chat client can delegate in
natural language. Implemented. Fallback to another model or agent is off unless
the agent's registry entry sets `allowAutomaticFallbacks`, and each fallback still
needs its own grant. Real agent runs are manual. See [Routing](routing.md).

### Consent
`consent.json` holds one grant per agent: `enabled`, `overseerAck`, expiry and
`limits` (`maxPermission`, `writeTrees`, `maxBudgetUsd`, `maxDailyUsd`,
`maxDailyTokens`, `maxContextTokens`). No grant, no run. Implemented. Limits are
enforced by the hub's protocol handling, not by the operating system. See the
[operating contract](reference/agent-contract.md).

### Task queue and ownership
`hubctl tasks` is a thin queue in one SQLite file (`workspaces-panel/logs/hub.db`).
Claiming a task is a single `BEGIN IMMEDIATE` transaction, so two workers never
take the same row. States: `queued`, `running`, `review`, `done`; `blocked` and
`cancelled` are recoverable. It is not a workflow engine: no dependency graph.
Implemented.

### ACP adapters and MCP tools
The hub is an ACP client over stdio and serves 15 MCP tools (`ask_agent`, `fanout`,
`route`, `sessions`, `brief`, `search`, `status`, job and permission tools and
more). Implemented. See [ACP](reference/acp.md) and [MCP](reference/mcp.md).

### Git worktrees
Each task, and each `--worktree` run, gets a detached checkout under
`.git/agent-worktrees/`. A tree lock rejects a second managed writer in the same
checkout. Implemented. This separates edits, not privileges (see
[Security model](security-model.md)).

### Optional isolated execution
`hubctl tasks run --sandbox` runs each task in a fresh Docker Sandboxes (`sbx`)
microVM: the worktree is mounted read-write and the Git directory read-only, so the
agent cannot commit; `tasks accept` does. `claude` and `opencode` only, Windows
only, after the one-time setup in [tools/sbx](../tools/sbx/README.md). Manual
(probe dated 2026-12-06); not exercised in CI.

### Verification and review
A finished run lands in `review`, never `done`. `hubctl verify` runs the repo's own
tests (package script, pytest, .NET, Cargo or Go). `tasks accept` tests the
worktree, fast-forwards the main branch and stores the evidence; `tasks done`
refuses without `--evidence`; `tasks reject` requeues with the review appended and,
after two failed attempts, moves the task up a model ladder or to the owner.
`hubctl lead` (a Claude Code reviewer that never accepts) exists but is currently
parked in the panel's configuration.

### Audit and evidence
Every attempt, denied ones included, appends a JSON line to
`workspaces-panel/logs/runs.jsonl` (rotated at 10 MB, never deleted). Queued runs
carry a `taskId`, and the full result is kept under `logs/tasks/<id>.json`.
`hubctl search` indexes logs, notes and commit messages into a disposable SQLite
full-text index (it needs SQLite with FTS5; see
[Platform support](platform-support.md)). The log is a record, not tamper-proof
storage.

### Usage and cost
`hubctl report`, `spend` and `usage`, and the panel's `costs --write` ledger, read
the audit log and the agents' local histories (OpenCode database, Claude cost
records, Codex rollouts). Subscription figures are tokens or list-price estimates,
not invoices; Codex dollars appear only when a price is configured in
`models.json`. Prompts and responses are not stored in the ledger.

### Handoff, journal and roadmap
`hubctl brief` starts a session (health, dirty repos, last runs, spend, open
roadmap projects), `hubctl wrap` drafts the journal line and `hubctl handoff
<agent>` relays a tree to another agent when a quota runs out. The roadmap,
`HANDOFF.md` and `JOURNAL.md` are the owner's private notes in
`workspaces-panel/working/`, a separate repository that a public clone does not
contain. See [Session continuity](reference/session-continuity.md).

### Workspace inventory and dashboard
The [Workspaces Panel](../../workspaces-panel/README.md) scans the repositories
under a workspace root and generates offline pages. Implemented; tested in CI on
all three platforms, except the Windows scheduled refresh.
