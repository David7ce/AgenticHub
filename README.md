# AgenticHub — control room for AI agents

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)

> **Direction (2026-12-22):** AgenticHub is moving from orchestration to the
> infrastructure around the current harness. See [Direction](agent-hub/docs/direction.md);
> what follows describes the code as it is.

The [engineering standard](STANDARDS.md) for people and agents, and the
[roadmap](ROADMAP.md).

AgenticHub is a local **control room** for AI coding agents. It lets agents such as
Claude Code, OpenCode and Codex delegate work to each other through one consent
gate and an append-only audit log, queues bounded tasks into isolated Git
worktrees, and shows every repository, AI usage and the roadmap in an offline
dashboard. Local-first and consent-based: nothing runs unless a local grant allows
it, every attempt is logged, and the project runs no server or cloud service.

- [`agent-hub/`](agent-hub/): the backend. ACP dispatcher, consent gate, MCP server,
  routing, task queue and the `hubctl` command-line control room.
- [`workspaces-panel/`](workspaces-panel/): the dashboard. Generated static HTML
  pages with the inventory of every repository under your workspace root.

![AgenticHub in its environment: Git, VS Code (hosting the Claude Code extension and Copilot Chat) and Herdr on the left; the hub with its consent gate, audit log and task queue in the middle; Claude Code, OpenCode and Codex on the right, linked by MCP and ACP; Node.js, the dashboard and Docker Sandboxes below; a band of shells, command-line tools and the Playwright MCP server; Windows, macOS and Linux; and the KISS and YAGNI principles at the bottom.](assets/agentichub-environment.svg)

*Logos belong to their owners and only identify the tools; the hub, the dashboard,
Playwright MCP and the search tools have no logo of their own, so they use generic
glyphs. Tags show what is required, optional, the author's own setup, or supported
on a best-effort basis.*

## Why AgenticHub?

Running several coding agents across several repositories raises problems no single
agent solves: **delegation** without two agents editing the same checkout,
**consent** (an explicit, expiring, per-machine grant with limits), **ownership**
(a task has one owner and a state), **evidence** (every attempt is logged and a task
is accepted only with a diff, test run or review), **continuity** (chat history is
not shared between clients, so state lives in plain files) and **visibility** (one
page of what needs attention and what the agents cost). It does not make agents
safe by itself: see [Security](#security-and-privacy).

**Design principles: KISS and YAGNI.** Keep it simple and build nothing before it is
needed. In practice: no npm dependencies, state in plain Markdown and JSON, one SQLite
file for the queue, and a dashboard that opens from disk with no server.

## How it works

The centre is the panel (repositories, roadmap, handoff): the current harness starts
there, does the work and hands bounded tasks to DeepSeek with a skill. AgenticHub
does not plan or route. See [Direction](agent-hub/docs/direction.md).

![How AgenticHub works: you talk to the harness of the day, today Claude Code; it reads and updates AgenticHub (panel, skills, permissions) and delegates to DeepSeek through OpenCode with the deepseek skill; integrations with software and other machines are still to define, and the hub is under review.](assets/agentichub-how-it-works.svg)

### The hub (under review)

Its code is still here and works as before. Not every operation takes every path: direct
calls (`hub ask`, MCP tools) go to the consent gate, while the task queue adds a
worktree, an optional sandbox and a human review step.

![The hub's flow: you reach the hub through a chat client over MCP or the hubctl CLI; direct calls pass optional routing, queued tasks pass the task queue and a git worktree; both pass the consent gate, which logs every attempt, before the hub starts an agent over ACP; the result goes to review and verification and only the owner accepts it. Docker Sandboxes can run the agent in a microVM instead. Apart from that flow, hubctl compare sends one prompt to several models without starting an agent.](assets/agentichub-hub-flow.svg)

- **You direct the work.** The owner writes the prompts and directions. Agents turn
  them into roadmap entries (they keep `ROADMAP.md` current with what you ask for) and
  into queued tasks; the roadmap stays your own Markdown, and the panel only renders it.
- **The UI can be designed the same way.** In Penpot (optional, recommended over
  pen.dev; see [Design](agent-hub/docs/capabilities.md#design-optional)) an agent reads
  and edits the design through MCP, like traditional Figma work in the agentic era.
  Building the UI from that design is then a normal task: queued, reviewed, accepted
  by you.
- Direct calls check the exact request against `consent.json` before any agent
  starts; writing runs also claim a lock on the working tree.
- Queued tasks run in their own worktree and end in `review`, never `done`. Only the
  owner accepts; an agent cannot accept its own work. Rejecting sends the task back to
  the queue with the review appended (not drawn, to keep the diagram readable).
- With `--sandbox` the agent runs in a microVM instead of through `hub-acp`, but the
  grant is checked the same way and an audit line is still written.
- Agents started outside the hub (typing `claude` in a terminal) bypass the gate and
  the tree lock.

### How ACP reaches each agent

The hub is the ACP client. Every agent runs as its own subprocess over stdio, one
session each. ACP does not coordinate several agents, so routing, fan-out and failover
are the hub's own work, and agents never talk to each other directly. The launch
command of each agent is an entry in `agent-hub/acp/agents.json`, and ACP v1 is pinned.

| Agent | Launched as | What that means |
|---|---|---|
| OpenCode | `opencode acp` | Native ACP server, no adapter. |
| Claude Code | `@agentclientprotocol/claude-agent-acp` (via `npx`) | Claude Code is not an ACP server, so the adapter wraps the Claude Agent SDK. Needs your Claude sign-in on the machine that runs the hub. |
| Codex | `@agentclientprotocol/codex-acp` (via `npx`) | Adapter that starts the Codex App Server and reuses your ChatGPT sign-in. |

Details: [ACP transport reference](agent-hub/docs/reference/acp.md).

## Capabilities

Each capability, with its status and limits, is described in
[Capabilities and stack](agent-hub/docs/capabilities.md).

- **Delegation:** `hub ask`, `fanout` and `route` over ACP, also exposed as 15 MCP tools.
- **Consent:** per-agent grants with expiry, permission level, writable trees and spend caps.
- **Task queue:** atomic claims in one SQLite file, one owner and state per task.
- **Worktrees and optional sandboxes:** one checkout per writer; Docker Sandboxes microVMs on Windows.
- **Verification:** the repo's own tests, then an owner `accept` or `reject`.
- **Audit and cost:** one log line per attempt; tokens and list-price estimates, not invoices.
- **Continuity:** `brief`, `wrap` and `handoff`, with the roadmap and journal as private Markdown.
- **Dashboard:** offline pages for repositories, AI usage, roadmap and team.

## Requirements

No external server or database service is required. State is Markdown, JSON and
embedded SQLite; there are no npm dependencies.

- **Required:** Node.js 22.13+, Git, and at least one agent client (Claude Code,
  OpenCode or Codex) that you install and sign in to yourself. The hub stores no
  credentials.
- **Optional:** the dashboard, VS Code, Docker Sandboxes (Windows only), Herdr, Worktrunk.
- **Models (optional):** plans or API keys through your agent clients, OpenRouter, and
  local models with llama.cpp, only worth it on a powerful GPU with plenty of RAM.
  See [Models](agent-hub/docs/capabilities.md#models-all-optional).
- **Design (optional):** Penpot with its MCP server, the open Figma alternative, or [pen.dev](agent-hub/docs/capabilities.md#pendev) `.pen` files, for
  working with agents. See [Design](agent-hub/docs/capabilities.md#design-optional).
- **Core MCP servers (OpenCode):** `hubctl doctor` fails when OpenCode does not list
  both `agent-hub` (this hub) and `playwright`. They are declared in your own
  `opencode.json`, which is git-ignored. Claude Code and other MCP clients can register
  the same stdio hub server.
- **Author's command-line tools (none required):** a shell (PowerShell 7 or Git Bash
  on Windows, zsh or bash on macOS and Linux), GitHub CLI (`gh`), pnpm, `rg`, `jq`,
  `fd`, `fzf`, `just`, `uv`, `curl` and FFmpeg. Nothing in the hub depends on them.
- **In VS Code:** the Claude Code extension and GitHub Copilot Chat run as chat agents
  beside the hub. Agents started that way are not driven by the hub, so they bypass the
  consent gate; to delegate through the hub, register it as an MCP server in the client.
- **Not all clients are equal:** OpenCode is the primary worker; Claude Code works
  through an ACP adapter; Codex is configured and probed but the least exercised;
  Hermes is experimental and disabled. See
  [agent client status](agent-hub/docs/capabilities.md#agent-clients).

## Quick start

A fresh clone does not work out of the box: the hub needs per-machine grants and
agent executables that only you can provide. From the repository root:

```bash
node agent-hub/hub.mjs init --dry-run        # then without --dry-run
# edit agent-hub/consent.json and agent-hub/acp/agents.json (see below)
node agent-hub/hub.mjs doctor
node agent-hub/hub.mjs ask opencode "Reply with exactly: HUB_OK" --permission deny --json
node workspaces-panel/tool/cli.mjs build     # then open workspaces-panel/dist/index.html
```

- `init` copies the example files and never overwrites. Every example grant is
  **disabled**: set `enabled` and `overseerAck` only for agents you will call, an
  expiry (the examples expire on `2027-06-30`) and `limits`, especially `writeTrees`.
  Never commit these files.
- Install and sign in to your agent client first; the hub does not do it.
- If you use OpenCode, copy `opencode.example.json` to `opencode.json` (machine-specific
  MCP servers; git-ignored).
- The `ask` command makes a real model call and spends that provider's allowance.
- Verify the checkout offline, with no model calls: `cd agent-hub && npm test`.
- Then queue a first task, review and accept it:
  [Getting started](agent-hub/docs/getting-started.md#run-your-first-task).

## Workspaces Panel

[`workspaces-panel/`](workspaces-panel/README.md) scans every Git repository under
your workspace root and generates pages that open from disk, with no server or port.

Views: **Home**, **Repositories** (commit calendar and pending work per repo),
**AI Usage** (quota windows and tokens by subscription, project and model),
**Roadmap** (rendered read-only from the private `ROADMAP.md`) and **Team** (the
task queue). Pages are Spanish by default with an English toggle.

- `node workspaces-panel/tool/cli.mjs build` scans the repos and rewrites `dist/`.
  Offline, and read-only with respect to your repos.
- `node workspaces-panel/tool/cli.mjs refresh` is the one to run day to day: it
  tidies the hub's closed tasks and clean agent worktrees (`--no-tidy` skips that),
  updates the local token ledger (`costs --write`), then runs `build`.

An optional hourly Windows task runs `refresh`; elsewhere use cron or a systemd timer.

## Security and privacy

AgenticHub reduces and records what agents do. It is not a sandbox, and it does not
claim to contain a hostile or compromised agent.

- **Public code, private data.** Roadmap and notes, the audit log, task queue, token
  ledger, consent grants, agent paths and the generated panel are git-ignored and
  stay on your machine. Logs and outputs can still contain sensitive content.
- **Consent is enforced by the hub, not the OS.** Agents started outside the hub
  are not subject to it.
- **Preventing writes is not preventing reads.** Claude and Codex have no verified
  read-only mode, so restricted dispatches fail closed; only OpenCode has a
  tool-removal profile, which is not an OS sandbox.
- **A Git worktree is not a security boundary.** An agent runs with your user rights.
- **A Docker Sandboxes microVM** limits what an agent sees to the mounted folders; it
  does not make that data confidential from the agent.
- **Network allowlists do not stop exfiltration** through an allowed provider.
- **Credentials** are never stored by the hub; each agent uses its own sign-in.

Full model and evidence: [Security model](agent-hub/docs/security-model.md).

## Platform support

| Platform | Evidence |
|---|---|
| Windows 11 | Primary. CI on `windows-latest`; real agent runs, scheduled refresh and sandboxes are manual. |
| Linux | CI on `ubuntu-latest` (panel and hub tests, install smoke test). Best effort; `hubctl search` needs SQLite with FTS5, which the official Node 22 Linux build lacks. |
| macOS | CI on `macos-latest`, same jobs as Linux. Not run by hand. Best effort. |

CI uses a fake ACP agent, so no platform has automated tests with a real model.
Details: [Platform support](agent-hub/docs/platform-support.md).

## Documentation

| Topic | Page |
|---|---|
| Index | [agent-hub/docs/README.md](agent-hub/docs/README.md) |
| Architecture | [architecture.md](agent-hub/docs/architecture.md) |
| Getting started, first task | [getting-started.md](agent-hub/docs/getting-started.md) |
| Capabilities and stack | [capabilities.md](agent-hub/docs/capabilities.md) |
| CLI reference | [reference/cli.md](agent-hub/docs/reference/cli.md) |
| Agent contract | [reference/agent-contract.md](agent-hub/docs/reference/agent-contract.md) |
| Workspace configuration | [reference/workspace-configuration.md](agent-hub/docs/reference/workspace-configuration.md) |
| Security and isolation | [security-model.md](agent-hub/docs/security-model.md), [read-only-isolation.md](agent-hub/docs/read-only-isolation.md), [tools/sbx](agent-hub/tools/sbx/README.md) |
| Dispatch and orchestration | [dispatch-playbook.md](agent-hub/docs/dispatch-playbook.md), [routing.md](agent-hub/docs/routing.md), [operations.md](agent-hub/docs/operations.md) |
| Workspaces Panel | [workspaces-panel/README.md](workspaces-panel/README.md) |
| Agents working here | [AGENTS.md](AGENTS.md), [agent-hub/AGENTS.md](agent-hub/AGENTS.md) |

## Reference setup

The author's environment, not a requirement: Windows 11, PowerShell 7 and Git Bash,
VS Code with the Claude Code extension and Copilot Chat, OpenCode, Claude Code and
Codex, Herdr, Worktrunk, Docker Sandboxes, `gh`, pnpm and the Playwright MCP server.
Details in [Platform support](agent-hub/docs/platform-support.md#reference-setup).
