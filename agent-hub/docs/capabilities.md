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
| IDE | VS Code (the panel links to it and falls back to the raw file). The Claude Code extension and GitHub Copilot Chat run there as chat agents outside the hub, so they bypass the consent gate | Optional |
| Terminal | PowerShell 7 or Git Bash on Windows, zsh or bash on macOS and Linux. Herdr is used only by `--herdr` flags | Optional |
| Core MCP (OpenCode) | `agent-hub` and `playwright`: `hubctl doctor` fails when OpenCode does not list them | Checked by `doctor` |
| Other CLIs | `gh`, pnpm, `rg`, `jq`, `fd`, `fzf`, `just`, `uv`, `curl`, FFmpeg. The author's toolbelt; nothing in the hub depends on them | Optional |

## Models (all optional)

The hub never loads or serves a model: the agent clients talk to their providers, and
the hub only routes, gates and logs. Which models sit behind them is your choice.

- **Plans and API keys:** whatever each client signs in to (Claude, ChatGPT, OpenCode Go).
- **OpenRouter:** one key for many models. The registry entry in `models.json` is
  disabled; set `OPENROUTER_API_KEY` and a balance to use it
  ([routing](routing.md)). `tools/vscode-models.mjs` keeps a short curated list of
  OpenRouter ids for VS Code and can check online that each still exists.
- **Local, with llama.cpp:** `llama-server` exposes an OpenAI-compatible endpoint that
  OpenCode can use as a custom provider (see OpenCode's provider documentation). This
  repository has no local-model configuration and no test for it.

Run local models only on a powerful GPU with plenty of RAM, and then use the best
model that fits, so the card is fully used. On a small GPU it is not worth it: the
small models you could fit are far behind the hosted ones. The model file plus its
context cache must fit in VRAM, and whatever spills into system RAM runs much slower.

Open-weight candidates for that case, checked on Hugging Face on 2026-12-09. The list
ages fast; check the model card before downloading.

| Model | Notes |
|---|---|
| [Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B) | Newest Qwen, mixture of experts with about 3B parameters active, Apache-2.0. Official GGUF at [ggml-org/Qwen4-35B-A3B-GGUF](https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF). |
| [Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | Dense, Apache-2.0; a single-GPU choice when quantised. |

Not a local option: Typesafe's **Jev** (System One), announced 2026-12-04, is a hosted
early-access API that returns typed decisions with calibrated probabilities. Its
weights are not published. A community tracker,
[Jev Decision Index](https://huggingface.co/spaces/multimodalart/jev-decision-index),
lists open attempts to reproduce it; it is unofficial and its ranking uses private
tests, so treat it as a lead, not as evidence.

## Design (optional)

For design work with agents, the recommended tool is **Penpot**, not Pen (pen.dev).
Checked on 2026-12-09:

| | Penpot | Pen (pen.dev, formerly Pencil) |
|---|---|---|
| License | Open source, MPL-2.0 | Not established; footer shows an EULA and terms of use |
| Hosting | SaaS or self-hosted | Desktop app, IDE extension, web version; account and sign-in offered |
| Agent access | Official MCP server (`npx @penpot/mcp@stable` locally, or `/mcp/stream` remote). Written steps for Claude Code and Codex; OpenCode only as a video | MCP over stdio to the running app. Claude Code and Codex named; OpenCode not mentioned |
| Cost | Pages say "free and open", "unlimited MCP calls" | Free plan: 5 days a month designing with an agent, one agent at a time; paid plans from $16 per user per month |
| Files | Design tokens, styles and components readable and writable over MCP; how files are versioned is not documented | `.pen` files, described as plain JSON; whether they diff well in Git is unverified |

In the workflow: you write the prompts and directions, the agents draft the roadmap
and the design from them, and you review both. The design lives in Penpot; building
the UI from it is a normal queued task, so it ends in `review` and only you accept it.

Why Penpot: it is open and can be self-hosted, it has no per-day agent limits and it
has a documented MCP path for the same clients used here. Its limits: the MCP server
needs a vision-capable model, agents can run write operations on your file, and the
pages do not label its maturity. Neither tool is wired into the hub; register the
Penpot MCP server in your client like any other (the hub does not gate it).

### Penpot and existing SVG files

**Do not round-trip a repository SVG through Penpot.** Tried on 2026-12-14 with
self-hosted Penpot 2.20 over MCP, on `assets/agentichub-how-it-works.svg`, exporting
with no edits:

- The three text lines containing `·` or `→` disappeared; in a minimal test `ñ` did too.
- Arrowheads, dashed lines, bold, CSS classes, `<title>`, `<desc>` and ARIA were lost.
- Each character became its own `<text>` in a font the file does not embed, and the
  file grew from 14 KB to 350 KB.
- Layout, colors, gradient and `viewBox` held. Imported labels cannot be retyped;
  replacing one left the rest of the export unchanged.

The loss shows up at export: the plugin's `generateMarkup` still had the lines and
arrows. Text created in Penpot kept `·`, `→` and `ñ`.

### OpenPencil

[OpenPencil](https://github.com/open-pencil/open-pencil) (MIT) is a desktop design
app that runs locally. Tried on 2026-12-14 with version 0.18.0 on Windows. Install
the app and the MCP package in the same version, then register it (Claude Code shown):

```powershell
npm install -g @open-pencil/mcp@0.18.0
claude mcp add --scope user open-pencil -e 'OPENPENCIL_MCP_ROOT=C:\path\to\projects' -- cmd /c openpencil-mcp
```

Outside Windows, drop `cmd /c`. The app starts the server on 127.0.0.1 when it opens,
so keep it open while the agent works.

- Creating, editing, undoing, exporting and saving to an open file worked.
- Saving to a new path failed with `forbidden path`: the app only writes files you
  opened or saved from it. Do one "Save as" yourself for a new design.
- `OPENPENCIL_MCP_ROOT` limits the paths the file tools accept. On Windows the
  default is your whole home folder.
- It opens `.pen` files but saves `.fig`, not `.pen`.
- Musical sharp and flat signs rendered as boxes with the Inter font.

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
