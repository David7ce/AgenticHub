# AgenticHub

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](agent-hub/LICENSE)

AgenticHub is the **control room** for an AI-agent workspace: a local hub that
lets coding agents (Claude Code, OpenCode, Codex) delegate to each other through
one consent gate and an audit log, plus a GTD-style panel with the inventory of
every repository in the workspace, AI usage and the roadmap. It is not a general
notes vault: domain documentation lives in the author's external knowledge vault,
project state lives in each project repository, and scripts live in a toolbox.

## Welcome

Point your coding agents at one folder and keep the whole workspace in view. Day to day it looks like this:

1. **Open a terminal** in your workspace folder (for example `~/Workspaces`, or `D:\Workspaces` on the author's Windows machine) or in any project repo and start Claude Code, OpenCode or Codex.
2. **Describe what you want.** The agent reads [`AGENTS.md`](AGENTS.md), puts the result in the right repo and, if it needs another agent, delegates through the hub's consent gate (everything is logged).
3. **Refresh the panel** with `node workspaces-panel/tool/cli.mjs refresh` (a scheduled task does it hourly) and open `workspaces-panel/index.html`: AI usage, repositories and roadmap at a glance, with tabs for your commit calendar and the state of every repository, the roadmap and the team's task queue, all offline.

![The Workspaces Panel home: AI usage, repositories and roadmap at a glance](workspaces-panel/assets/panel-home.png)

*The home page, shown here with a made-up demo workspace (six sample repos, invented usage and roadmap); yours is generated from your own folders.*

## Stack

Deliberately small and CLI-first. Nothing here needs a server, a database or a build step beyond Node.js.

| Layer | Choice |
|---|---|
| Files | Markdown (notes, roadmap, handoff, journal, prompts); JSON for state and config |
| Dashboard | Web: plain HTML, CSS and JavaScript, generated and opened offline |
| IDE (Integrated Development Environment) | VS Code |
| Source code tracker | Git (GitHub) |
| AI agents | OpenCode (mostly with the latest DeepSeek model) and Claude Code; Codex as an optional third client |
| Agent protocols | ACP between agents, MCP for tools, one consent gate and an audit log (`agent-hub/`) |
| Window CLI | [herdr](https://herdr.dev) (terminal multiplexer that shows which agent is working, waiting or idle) |
| Virtual machine / container | Docker (Docker Sandboxes, `sbx`, for isolated agent runs) |
| Runtime and shell | Node.js 22.13+; on the author's machine PowerShell 7 and Git Bash on Windows 11, with WSL2 as a complement (see [Platform](#platform)) |
| Parallel work | Git worktrees, managed with Worktrunk (`git-wt`) and by the hub's task queue |
| Philosophy | YAGNI + KISS |
| Architecture | `ai-usage`, `repositories`, `roadmap`, `team` (agent queue), `journal` and `handoff`: one generated page per concern, one Markdown file per note, no duplicated state |

This table is the single written source of the stack; the wider picture (inference, multimedia, context and cache) is drawn in
[`workspaces-panel/README.md`](workspaces-panel/README.md#ai-stack).

## Layout

| Path                                 | What it is                                                                                                                          |
|--------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------|
| [`agent-hub/`](agent-hub/)           | Swarm dispatcher, consent gate, MCP server, ACP adapters, routing and audit log                                                     |
| [`workspaces-panel/`](workspaces-panel/) | The workspace dashboard: repositories, AI usage and roadmap                                                                        |
| [`agent-hub/docs/`](agent-hub/docs/) | Hub docs; `docs/reference/` has the agent references and the session-continuity convention                                          |
| [`workspaces-panel/logs/`](workspaces-panel/logs/) | Agent audit log and final task evidence (local, ignored)                                                                  |
| `workspaces-panel/working/`           | The owner's roadmap and `HANDOFF`/`JOURNAL` notes: a **separate private repo**, ignored by this public one                         |
| `workspaces-panel/local/`, `opencode.json` | Machine-specific config (accounts, paths, MCP servers): ignored, with a README or `*.example` to copy from                      |

General documentation, AI working habits and research notes live outside this
repo, in the author's knowledge vault; scripts and installers live in a separate
toolbox repo. Neither is required to run the hub. Design notes for the hub live in
[`agent-hub/docs/`](agent-hub/docs/README.md); the panel is documented in
[`workspaces-panel/README.md`](workspaces-panel/README.md).

## Public code, private data

This repository is public and holds **code and documentation only**. Everything
personal or machine-specific is ignored and never reaches it:

| Private                                                     | Where                          | Why it stays out                                  |
|-------------------------------------------------------------|--------------------------------|---------------------------------------------------|
| Roadmap, `HANDOFF`, `JOURNAL`                               | `workspaces-panel/working/`     | A separate repo with a private remote             |
| AI token ledger (`costs.json`, `COSTS.md`), audit log, task queue | `workspaces-panel/logs/` | Local only: rewritten every hour, never versioned |
| Accounts, workspace paths, overrides, tokens                | `workspaces-panel/local/`      | Per-machine config, read by the panel             |
| Consent grants and agent executables                        | `agent-hub/consent.json`, `agent-hub/acp/agents.json` | Per-machine; `*.example.json` to copy from |
| MCP servers of this machine                                 | `opencode.json`                | Per-machine; `opencode.example.json` to copy from |
| Audit log and the generated panel                           | `workspaces-panel/logs/`, `workspaces-panel/dist/` | Generated from this machine              |

The pre-commit hook and CI scan every tracked file for credentials
(`agent-hub/tools/secret-scan.mjs`); tests that need the private notes are skipped
in a public clone.

## The generated page

`workspaces-panel/dist/index.html` opens offline — no server, no ports —
generated from *this* machine's repositories: a calendar of your commits above
one table with the state of every repo (pending work, VS Code links, your
commits); picking a period on the calendar narrows the table to it. It is
machine-specific and reproducible, so git ignores it; `agent-hub/` never sees it.

Regenerate with `node workspaces-panel/tool/cli.mjs build`. The machine-readable list is
`workspaces-panel/dist/repos.json`. Avatars fall back to a generic mark offline.

## Getting started

Open a terminal here (or in any project repository) and run an AI coding agent —
Claude Code is the reference implementation, not a requirement. Describe what
you want; the agent places the result in the matching project, or in the
author's external notes vault when it is general documentation.

Setting it up on your machine: copy `opencode.example.json` to `opencode.json`,
then follow [Getting started](agent-hub/docs/getting-started.md) for the hub's
consent and agent configuration.

## Platform

Written and used daily on **Windows 11**, which is the only platform covered by the full
test suite and CI. Linux and macOS are **supported on a best-effort basis**: the code avoids
Windows-only assumptions where it can, but the claim is only as good as what has been run.

| Platform | Status |
|---|---|
| Windows 11 | Everything: hub, panel, scheduled refresh (`workspaces-panel/tool/schedule/`, Task Scheduler) |
| Linux | Panel tests pass (checked on Ubuntu with Node 22.14). Hub tests: run in CI; the `hubctl` full-text search needs SQLite built with FTS5, which the official Node 22 Linux build lacks, so its tests are skipped there and the command says so |
| macOS | Not run by hand. CI runs the panel and hub tests there on every push |

Requirements: Node.js **22.13 or newer** (`node:sqlite` is unflagged from there) and Git. The
hub also needs the agent executables you want to delegate to (Claude Code, OpenCode, Codex),
whose adapters have their own platform prerequisites. On Linux and macOS, replace the scheduled
task with a cron job or a systemd timer that runs `node workspaces-panel/tool/cli.mjs refresh`.
See [workspace configuration](agent-hub/docs/reference/workspace-configuration.md); the docs
index ([`agent-hub/docs/`](agent-hub/docs/README.md)) starts with a guide to working with the agents.

## For agents

Read [`AGENTS.md`](AGENTS.md) — it is the operating contract: what belongs in
this control room, where documentation and scripts go, how to keep the handoff
current, and when to stop and ask.

## See it in action

- [`agent-hub/`](agent-hub/) — a working swarm: one prompt fanned out to Claude
  Code, OpenCode and Codex over ACP, with routing, quota failover, a consent
  gate with enforced limits, an MCP server and an audit log.
- `workspaces-panel/` — a live inventory of every repository under your workspace root,
  regenerated from the filesystem rather than hand-maintained.
- Toolbox examples (a separate repo): desktop setup,
  RGB/cooler troubleshooting, OMR and other machine-level work; their
  constraints live with their task docs, not here.
