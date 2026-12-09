# AgenticHub — control room for AI agents

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](agent-hub/LICENSE)

AgenticHub is a local **control room** for AI coding agents. It lets agents such as
Claude Code, OpenCode and Codex delegate work to each other through one consent
gate and an append-only audit log, queues bounded tasks into isolated Git
worktrees, and shows the state of every repository, AI usage and the roadmap in an
offline dashboard.

It has two parts:

- [`agent-hub/`](agent-hub/): the backend. ACP dispatcher, consent gate, MCP
  server, routing, task queue and the `hubctl` command-line control room.
- [`workspaces-panel/`](workspaces-panel/): the dashboard. Generated static
  HTML pages with the inventory of every repository under your workspace root.

It is local-first and consent-based: nothing runs unless a local grant allows it,
every attempt is logged, and no server, account or cloud service is run by this
project. It is not a general notes vault: project state lives in each project's
repository.

## Why AgenticHub?

Running several AI coding agents across several repositories raises problems that
no single agent solves:

- **Delegation and coordination.** One agent asks another for help, or work is
  spread over several agents, without two of them editing the same checkout.
- **Consent.** Each agent runs only with an explicit, expiring, per-machine grant
  that limits permission level, writable trees and spend.
- **Ownership and tracking.** A task has one owner and a state
  (`queued` → `running` → `review` → `done`), not a chat transcript.
- **Evidence.** Every attempt, including denied ones, appends an audit line, and a
  task is only accepted with evidence (a diff, a test run, a review).
- **Continuity.** Chat history is not shared between agent clients, so state lives
  in plain files (roadmap, handoff, journal) that any client can read.
- **Visibility.** One page shows which repositories have pending work and what the
  agents are costing.

It does not make agents safe by itself: see [Security and privacy](#security-and-privacy).

## How it works

The diagram shows the real components. Not every operation takes every path: direct
calls (`hub ask`, MCP tools) go straight to the consent gate, while the task queue
adds a worktree, optional sandbox and a review step.

```mermaid
flowchart TD
    Dev["Developer<br/>terminal or IDE"]
    Chat["Chat client with MCP<br/>OpenCode, Claude Code"]
    CLI["hub / hubctl CLI"]
    MCP["MCP server<br/>ask_agent, fanout, route, ..."]

    Dev --> Chat
    Dev --> CLI
    Chat --> MCP

    MCP --> Route["Routing and failover<br/>(optional)"]
    CLI --> Route
    CLI --> Queue["Task queue<br/>embedded SQLite"]

    Route --> Gate
    Queue -->|"tasks run"| WT["Git worktree per task"]
    WT --> Gate["Consent gate<br/>consent.json grant and limits"]
    WT -.->|"tasks run --sandbox<br/>claude, opencode"| SBX["Docker Sandboxes microVM<br/>(same grant check)"]

    Gate -->|allowed| ACP["ACP adapter<br/>(per-agent subprocess)"]
    Gate -.->|denied| Audit
    ACP --> Agent["Agent: Claude Code, OpenCode, Codex"]
    SBX --> Agent
    ACP --> Audit[("Audit log<br/>runs.jsonl")]
    SBX --> Audit

    Agent -->|"task result"| Review["review state"]
    Review --> Verify["verify: repo's own tests, diff"]
    Verify --> Human{"Owner accepts<br/>or rejects"}
    Human -->|"accept with evidence"| Done["done"]
    Human -->|"reject with reasons"| Queue
```

- Direct calls take the exact request to `consent.json` before any agent starts.
  Writing runs also claim a lock on the working tree.
- Queued tasks run in their own worktree and end in `review`, never `done`. Only
  the owner accepts (`tasks accept` or `tasks done --evidence`); an agent cannot
  accept its own work.
- With `--sandbox`, the agent runs in a Docker Sandboxes microVM instead of through
  `hub-acp`, but the grant is checked the same way and an audit line is still
  written (`transport: "sbx"`).
- Agents started outside the hub (for example by typing `claude` in a terminal)
  bypass the gate and the tree lock.

## Core capabilities

Status labels: **implemented** = code exists and is covered by the offline test
suite; **manual** = exercised by hand on the author's machine, not in CI.

**Agent orchestration and delegation.** `hub ask`, `hub fanout` (several agents in
parallel) and `hub route` (the router picks an agent using cost, health and the
audit log, with quota failover) run agents over ACP. The same operations are
exposed as MCP tools so a chat client can delegate in natural language.
Implemented. Automatic fallback to another model or agent is off unless the
registry entry opts in, and each fallback still needs its own grant. Real agent
runs are manual: CI uses a fake ACP agent.

**Consent and permission management.** `agent-hub/consent.json` holds one grant
per agent: `enabled`, `overseerAck`, expiry and `limits` (`maxPermission`,
`writeTrees`, `maxBudgetUsd`, `maxDailyUsd`, `maxDailyTokens`,
`maxContextTokens`). No grant, no run. Implemented. Limits are enforced by the hub
protocol, not by the operating system.

**Task queue and ownership.** `hubctl tasks` is a thin queue in one embedded
SQLite file (`workspaces-panel/logs/hub.db`). Claiming a task is a single
`BEGIN IMMEDIATE` transaction, so two workers never take the same row. It is not a
workflow engine: there is no dependency graph. Implemented.

**ACP adapters and MCP tools.** The hub drives agents as an ACP client over stdio
and serves 15 MCP tools (`ask_agent`, `fanout`, `route`, `sessions`, `brief`,
`search`, `status`, background-job tools and others). Implemented. See
[Agent clients](#architecture-and-stack) for per-client status.

**Git worktree integration.** `tasks run`, `run --worktree` and `fanout --worktree`
give each writer its own detached checkout under `.git/agent-worktrees/`. A tree
lock also rejects a second managed writer in the same checkout.
Implemented. A worktree separates edits, not privileges (see below).

**Optional isolated execution.** `tasks run --sandbox` runs each task in a fresh
Docker Sandboxes (`sbx`) microVM: the worktree is mounted read-write and the Git
directory read-only. Supported for `claude` and `opencode` only, on Windows only,
and only after the one-time setup in [`agent-hub/tools/sbx/`](agent-hub/tools/sbx/README.md).
Manual-tested (probe dated 2026-12-06); not exercised in CI.

**Verification and review.** `hubctl verify` runs the repository's own tests
(package script, pytest, .NET, Cargo or Go). `tasks accept` tests the worktree,
fast-forwards the main branch and records the evidence; `tasks reject` requeues
with the review appended and escalates up a model ladder after two failed tries.
`hubctl lead` can run a Claude Code project lead that reviews but never accepts;
the panel's configuration currently marks that lead as parked.

**Audit logs and task evidence.** Every attempt appends a JSON line to
`workspaces-panel/logs/runs.jsonl` (rotated at 10 MB, never deleted). Queued runs
carry a `taskId`, and the full result is kept under `logs/tasks/<id>.json`.
`hubctl search` indexes logs, notes and commit messages into a disposable SQLite
full-text index. The log is a record, not tamper-proof storage.

**Usage and cost tracking.** `hubctl report`, `spend` and `usage` read the audit
log and the agents' local histories (OpenCode database, Claude cost records, Codex
rollouts). `cli.mjs costs --write` keeps a local token ledger for the panel. Codex
dollar figures appear only when a price is configured; none is invented. Costs
from subscriptions are tokens or list-price estimates, not invoices.

**Handoff, journal and roadmap.** `hubctl brief` starts a session (health, dirty
repos, last runs, spend, open roadmap projects), `hubctl wrap` drafts the journal
line, and `hubctl handoff <agent>` relays a tree to another agent when one runs
out of quota. `ROADMAP.md`, `HANDOFF.md` and `JOURNAL.md` are the owner's private
notes in `workspaces-panel/working/`; a public clone does not contain them.

**Workspace inventory and dashboard.** See [Workspaces Panel](#workspaces-panel).

## Architecture and stack

Deliberately small and CLI-first. No external server or database service is
required. Local state is Markdown, JSON and embedded SQLite (`node:sqlite`) where
transactional task management or full-text search needs it. There are no npm
dependencies to install.

| Category | What | Required? |
|---|---|---|
| Runtime | Node.js 22.13+ (`node:sqlite` is unflagged from there; it prints an "experimental" notice that `hub` filters) | **Yes** |
| Version control | Git, with a first commit and an author identity in each repo that tasks target | **Yes** |
| Agent clients | At least one of Claude Code, OpenCode, Codex, installed and signed in by you; the hub stores no credentials | **Yes**, one or more |
| Protocols | ACP (hub to agent, stdio) and MCP (chat client to hub, stdio) | Built in |
| Storage | Markdown and JSON files; embedded SQLite for the task queue (`hub.db`) and the search index | Built in |
| Dashboard | Generated plain HTML, CSS and JavaScript; opens from disk | Optional |
| Isolation | Git worktrees (built in); Docker Sandboxes `sbx` microVMs (Windows only) | Sandbox optional |
| IDE | VS Code (the panel links to it; falls back to the raw file) | Optional |
| Terminal | PowerShell 7 or Git Bash on Windows; any shell elsewhere. Herdr (a terminal multiplexer) is used only by `--herdr` flags | Optional |

Agent clients are not equally supported:

| Client | Status |
|---|---|
| OpenCode | Primary worker. Native ACP (`opencode acp`); the only client with a verified read-only profile; most audited runs. Also usable as a chat surface and in sandboxes. |
| Claude Code | Through the pinned `@agentclientprotocol/claude-agent-acp` adapter (fetched by `npx` on first run). Credentials must be in the same environment as the hub, which in practice means Windows. Usable as a chat surface and in sandboxes. |
| Codex | Through the pinned `@agentclientprotocol/codex-acp` adapter. Configured, probed and used for some real runs, but with fewer successful runs than the others; not tested in sandboxes. Treat as optional. |
| Hermes | In the registry and consent examples, disabled by default and experimental. |

The author's own tool choices are listed under [Reference setup](#reference-setup).

## Quick start

A fresh clone does not work out of the box: the hub needs per-machine grants and
agent executables that only you can provide. Commands run from the repository
root.

1. **Prerequisites.** Node.js 22.13+, Git, and at least one agent client installed
   and signed in.

2. **Check the repository.** Offline, no model calls:

   ```bash
   cd agent-hub && npm test && cd ..
   ```

3. **Initialize.** Copies the example consent and agent files without
   overwriting anything:

   ```bash
   node agent-hub/hub.mjs init --dry-run
   node agent-hub/hub.mjs init
   ```

4. **Configure agents and consent.** Edit the two ignored local files:
   `agent-hub/acp/agents.json` (executable paths, default models) and
   `agent-hub/consent.json`. Every example grant is disabled. Set `enabled` and
   `overseerAck` only for agents you will call, and set `limits`, especially
   `writeTrees` (the directories that agent may write to). The example grants
   expire on `2027-01-01`; set your own date. Never commit these files.
   Optionally copy `opencode.example.json` to `opencode.json` if you use OpenCode.

5. **Diagnose.**

   ```bash
   node agent-hub/hub.mjs doctor
   ```

   It reports configuration problems and warnings. Read each finding; do not
   widen a grant just to silence one.

6. **First call.** This makes a real model call and spends that provider's
   allowance:

   ```bash
   node agent-hub/hub.mjs ask opencode "Reply with exactly: HUB_OK" --permission deny --json
   ```

7. **First task.** Queue a bounded change in a Git repository that your grant's
   `writeTrees` covers (use `ROOT/**/.git/agent-worktrees` to allow only the hub's
   task worktrees under `ROOT`), run it, review it and accept it:

   ```bash
   node agent-hub/hubctl/hubctl.mjs tasks add --repo /path/to/repo --agent opencode \
     --title "fix the parser" --prompt-file task.txt --budget 0.5
   node agent-hub/hubctl/hubctl.mjs tasks run --once
   node agent-hub/hubctl/hubctl.mjs tasks list
   node agent-hub/hubctl/hubctl.mjs tasks diff <id> --stat
   node agent-hub/hubctl/hubctl.mjs tasks accept <id> --commit "message"
   ```

   Replace `/path/to/repo` with your repository. Use `tasks reject <id> --reason
   "..."` to send it back. See the [CLI reference](agent-hub/docs/reference/cli.md).

8. **Dashboard.** `node workspaces-panel/tool/cli.mjs build`, then open
   `workspaces-panel/dist/index.html` (see [Workspaces Panel](#workspaces-panel)).

Optional: `node agent-hub/hub.mjs init --workspace --dry-run` shows the MCP launcher
files it would generate for a chat client in the parent folder of the clone.
`npm run smoke` (from `agent-hub/`) tests a fresh install end to end with a fake
agent and no network. The full guide is
[Getting started](agent-hub/docs/getting-started.md).

## Workspaces Panel

[`workspaces-panel/`](workspaces-panel/README.md) scans every Git repository under
your workspace root and generates static pages that open from disk, with no server
or port.

![The Workspaces Panel home: AI usage, repositories and roadmap at a glance](workspaces-panel/assets/panel-home.png)

*The home page, shown with a made-up demo workspace (six sample repos, invented
usage and roadmap). Yours is generated from your own folders.*

Views: **Home** (`workspaces-panel/index.html`, a glance at attention items), **Repositories**
(commit calendar and a table of pending work per repo, with VS Code links),
**AI Usage** (quota windows, tokens by subscription, project and model),
**Roadmap** (rendered read-only from the private `ROADMAP.md`) and **Team** (the
task queue and the agent organisation). The pages are Spanish by default with an
English toggle, and have light and dark themes.

Two commands generate it:

- `node workspaces-panel/tool/cli.mjs build` scans the repos and rewrites `dist/`.
  It is offline and read-only with respect to your repos.
- `node workspaces-panel/tool/cli.mjs refresh` is the one to run day to day: it
  first tidies the hub's closed tasks and clean agent worktrees, then runs
  `costs --write` (updates the local token ledger), then `build`. `--no-tidy` skips
  the tidying.

An optional hourly Windows task runs `refresh`
([`tool/schedule/`](workspaces-panel/tool/schedule/README.md)); on Linux or macOS use
cron or a systemd timer. `sync` (fetch and fast-forward clean repos only) and
`stars` (GitHub stars, network) are separate commands.

## Security and privacy

AgenticHub reduces and records what agents do. It is not a sandbox, and it does not
claim to contain a hostile or compromised agent.

**Public code, private data.** This repository holds code and documentation only.
Machine-specific and personal files are git-ignored:

| Private | Where |
|---|---|
| Roadmap, handoff, journal | `workspaces-panel/working/`, a separate nested repo with a private remote |
| Audit log, task queue, token ledger, task evidence | `workspaces-panel/logs/` |
| Accounts, paths, overrides | `workspaces-panel/local/` |
| Consent grants and agent executables | `agent-hub/consent.json`, `agent-hub/acp/agents.json` |
| Machine-specific MCP servers | `opencode.json` |
| Generated panel | `workspaces-panel/dist/`, `workspaces-panel/index.html` |

A pre-commit hook and CI scan tracked files for credential shapes
(`agent-hub/tools/secret-scan.mjs`). That scan and runtime redaction cover known
token shapes, not every possible secret. The logs, task results and generated pages
can contain file paths, prompts' effects and repository state, so treat them as
sensitive and do not publish them.

**Consent and audit.** The gate checks the exact request (agent, permission level,
tree, budget) before an agent starts, and records denied attempts too. The grant is
a file the owner edits; an agent must never widen its own grant.

**Agent permissions.** Live tests showed agents can write without sending an ACP
permission request, even in `allow-reads`. The hub therefore refuses restricted
(`deny`, `allow-reads`) dispatches for Claude and Codex, and `doctor` warns about
it. Only OpenCode has a verified read-only profile, which removes its mutating
tools; that is not an OS sandbox and does not protect confidentiality. `ask` and
`allow-all` are write-capable within the grant.

**What each boundary is and is not:**

- Preventing writes is not preventing reads. An agent that cannot write can still
  read credentials, other repositories and other tools' memory stores.
- A Git worktree separates edits between agents. It is not an OS security boundary:
  an agent in a worktree runs with your user rights and can reach anything you can.
- `writeTrees` and the tree lock are enforced by the hub's protocol handling.
  Agents started outside the hub are not subject to them.
- A Docker Sandboxes microVM has its own kernel and sees only the mounted folders
  (probe, 2026-12-06: isolation, network and stop checks passed with a shell agent,
  Claude Code and OpenCode). It is optional, Windows-only, and sign-ins live in its
  templates. It does not make the mounted data confidential from the agent inside.
- Network allowlists do not guarantee against exfiltration: an allowed model
  provider or package host can carry data out. The policy used by the author
  accepts network egress for routine work (`hubctl doctor` reports the posture).
  Untrusted work needs a container or VM with a deliberately narrow network.
- Cancellation is a request. If the agent does not acknowledge it
  (`cancelAck: false`), treat its tree as still changing.

**Credentials.** The hub stores no provider credentials; each agent uses its own
sign-in. Do not copy tokens into sandboxes or prompts. `.env*` reads are denied in
the Claude Code and OpenCode configurations used by the author, and a session that
could read secrets should use zero-retention models.

Details and test evidence:
[agent contract](agent-hub/docs/reference/agent-contract.md),
[read-only isolation](agent-hub/docs/read-only-isolation.md),
[Docker Sandboxes probe](agent-hub/docs/benchmarks/sbx-probe-2026-12-06.md).

## Platform support

Windows 11 is the primary platform. The hub's supported deployment is Windows,
because agent credentials and services live there; a WSL chat client must start
the Windows hub process.

| Platform | Evidence |
|---|---|
| Windows 11 | Developed and used daily. **Automated:** CI on `windows-latest` (Node 22) runs the secret scan, hub docs checks, tests and benchmark dry-run, the offline install smoke test and the panel tests. **Manual:** real agent runs, scheduled refresh, Docker Sandboxes, Herdr. |
| Linux | **Automated:** CI on `ubuntu-latest` runs the panel tests, hub tests (without the benchmark dry-run) and the install smoke test. **Manual:** panel tests on Ubuntu with Node 22.14, and the Codex ACP `initialize` handshake. **Limits:** `hubctl search` needs SQLite with FTS5, which the official Node 22 Linux build lacks, so those tests are skipped and the command says so. Real agent delegation on Linux is not claimed: Claude credentials do not carry across from Windows, and the sandbox tooling is Windows-only. Best effort. |
| macOS | **Automated:** same CI jobs as Linux on `macos-latest`. Not run by hand. Best effort. |
| WSL | Supported as a client side only; loopback services bind on Windows. |

CI uses a fake ACP agent, so no platform has automated end-to-end tests with a
real model. Windows-only pieces: the scheduled refresh task, Docker Sandboxes,
`herdr-task.ps1`.

## Documentation

| Topic | Page |
|---|---|
| Index of everything | [agent-hub/docs/README.md](agent-hub/docs/README.md) |
| Architecture | [agent-hub/docs/architecture.md](agent-hub/docs/architecture.md) |
| Getting started | [agent-hub/docs/getting-started.md](agent-hub/docs/getting-started.md) |
| CLI reference (`hubctl`, tasks) | [agent-hub/docs/reference/cli.md](agent-hub/docs/reference/cli.md) |
| Agent contract (consent, audit, locks) | [agent-hub/docs/reference/agent-contract.md](agent-hub/docs/reference/agent-contract.md) |
| Workspace configuration and paths | [agent-hub/docs/reference/workspace-configuration.md](agent-hub/docs/reference/workspace-configuration.md) |
| ACP and MCP references | [acp.md](agent-hub/docs/reference/acp.md), [mcp.md](agent-hub/docs/reference/mcp.md) |
| Security and isolation | [read-only-isolation.md](agent-hub/docs/read-only-isolation.md), [sbx probe](agent-hub/docs/benchmarks/sbx-probe-2026-12-06.md), [tools/sbx](agent-hub/tools/sbx/README.md) |
| Dispatch, routing, operations | [dispatch-playbook.md](agent-hub/docs/dispatch-playbook.md), [routing.md](agent-hub/docs/routing.md), [operations.md](agent-hub/docs/operations.md) |
| Workspaces Panel | [workspaces-panel/README.md](workspaces-panel/README.md) |
| For agents working here | [AGENTS.md](AGENTS.md) (operating contract), [agent-hub/AGENTS.md](agent-hub/AGENTS.md) |

Some design-history documents (for example [harness.md](agent-hub/docs/harness.md))
are written in Spanish.

## Reference setup

This is the author's environment. None of it is a requirement unless the
[stack table](#architecture-and-stack) says so.

- **OS and shells:** Windows 11, PowerShell 7 and Git Bash, with WSL2 as a
  complement.
- **Editor:** VS Code.
- **Agents:** OpenCode (mostly with a DeepSeek model through a flat-rate plan),
  Claude Code, and Codex as an optional third client.
- **Terminal multiplexer:** [Herdr](https://herdr.dev), which shows whether each
  agent is working, waiting or idle (`--herdr` flags).
- **Parallel work:** Git worktrees, managed by the hub's task queue and by
  Worktrunk (`git-wt`) for manual work.
- **Isolation:** Docker Sandboxes (`sbx`), not Docker Desktop.
- **Scheduling:** a Windows scheduled task refreshes the panel hourly.
- **Outside this repo:** a personal knowledge vault for general notes and a
  separate toolbox repository for scripts. Neither is needed to run AgenticHub.

Layout of the repository: [`agent-hub/`](agent-hub/), [`workspaces-panel/`](workspaces-panel/),
and launcher files read by agents and editors (`AGENTS.md`, `CLAUDE.md`, `.mcp.json`,
`opencode.json`, `.claude/`, `.vscode/`).

## For agents

Read [`AGENTS.md`](AGENTS.md): it is the operating contract (what belongs here,
where documentation goes, how to keep the handoff current, and when to stop and
ask).
