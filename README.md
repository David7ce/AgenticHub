# AgenticHub — control room for AI coding work

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)

A dashboard for every Git repository you work on, and the place the current coding
harness (today Claude Code) starts from. It does not plan, route or orchestrate
([direction](agent-hub/docs/direction.md)).

## Workspaces Dashboard

[`workspaces-dashboard/`](workspaces-dashboard/README.md) scans every Git repository under
your workspace root and generates pages that open from disk, with no server or port.

Views: **Home**, **Repositories** (commit calendar and pending work per repo),
**AI Usage** (quota windows and tokens by subscription, project and model),
and **Roadmap** (rendered read-only from the private `ROADMAP.md`). The Calendar tab shows pending work and holidays by day, week, month or year. Pages come in Spanish (default), English, Portuguese and French.

- `node workspaces-dashboard/tool/cli.mjs build` scans the repos and rewrites `dist/`.
  Offline, and read-only with respect to your repos.
- `node workspaces-dashboard/tool/cli.mjs status` lists what still needs commit, push or
  pull, fetching only the clones pushed since their last fetch.
- `node workspaces-dashboard/tool/cli.mjs refresh` is the one to run day to day: it
  updates the local token ledger (`costs --write`), then runs `build`.

An optional [hourly schedule](workspaces-dashboard/tool/schedule/README.md) runs `refresh` on
Windows and Linux.

## What else is in here

- [`.claude/skills/`](.claude/skills/): delegation, [without a shell](.claude/skills/deepseek/SKILL.md)
  or [inside a microVM](.claude/skills/deepseek-sbx/SKILL.md),
  and [social media cards](.claude/skills/visual-cards/SKILL.md).
- [`agent-hub/`](agent-hub/README.md): `hubctl brief`, `wrap`, `handoff`, `search`, `device`.
- [`STANDARDS.md`](STANDARDS.md): the engineering standard, and [`REFERENCES.md`](REFERENCES.md):
  where to look things up.

![How AgenticHub works: you talk to the harness of the day, today Claude Code; it reads and updates AgenticHub (panel, skills, permissions) and delegates to DeepSeek through OpenCode with the deepseek skill.](assets/agentichub-how-it-works.svg)

![AgenticHub in its environment: Git, VS Code, AgenticHub with its panel, skills and session commands, Claude Code delegating to OpenCode, Node.js, the dashboard, Docker Sandboxes, command-line tools, model providers and operating systems.](assets/agentichub-environment.svg)

*Logos belong to their owners and only identify the tools.*

**Design principles: KISS and YAGNI.** No npm dependencies, state in plain Markdown and
JSON, and a dashboard that opens from disk with no server.

## Requirements

- **Required:** Node.js 22.13+ and Git.
- **To delegate:** OpenCode 2 with your own OpenCode Go sign-in.
- **Optional:** Docker Sandboxes (`sbx`, tried on Windows and Linux), VS Code.

## Quick start

Full guide for people and agents: [INSTALL.md](INSTALL.md).

```bash
node workspaces-dashboard/tool/cli.mjs init         # first run: your notes and settings
node workspaces-dashboard/tool/cli.mjs build        # then open workspaces-dashboard/index.html
node agent-hub/hubctl/hubctl.mjs brief
(cd agent-hub && npm run check)                 # offline tests and documentation links
```

To use a skill in every project, copy its folder to `~/.claude/skills/`.

## Security and privacy

- **Public code, private data.** Notes, logs, the token ledger and the generated panel are
  git-ignored and stay on your machine.
- **Skill permissions are OpenCode's own rules, not an operating-system sandbox.** For code
  you do not trust, use `deepseek-sbx`.
- **A microVM limits what an agent sees**; it does not keep that data confidential from
  the agent or its model provider.
- **The main harness is not contained by any of this.** Use its own sandbox and
  permission prompts.

## Platforms

Windows 11 and Linux (Fedora KDE) are in daily use. CI runs the tests on Windows, Linux
and macOS; macOS is not run by hand.
