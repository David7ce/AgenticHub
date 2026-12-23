# Removal plan

STATUS: 2026-12-23. Phases 1 and 2 merged into `main`. Phase 3 done. Phases 4 and 5 are not approved. It details the table
in the [roadmap](../../ROADMAP.md), under the [direction](direction.md).

## Size today

`agent-hub` has about 18,700 lines of code and 12,800 of tests (`.mjs`). The goal is
to keep a few commands, roughly 2,000 lines (an estimate, not measured).

## What must keep working

| Function | Today | Note |
|---|---|---|
| Delegation, plain and isolated | `deepseek`, `deepseek-sbx` skills | Tried on Linux only |
| The owner's Windows workflow | `tasks add` and `tasks run --sandbox` | Must move to the skills first |
| Installing and testing an Android app | `hubctl device`, which imports `claim.mjs` | In use; keep |
| Panel: limits, Team page, status line, tidy | `hubctl usage`, `tasks`, `line`, `clean` | Move or retire before their source goes |
| Start and end of a session | `brief`, `wrap`, `search`, `handoff` | `brief` imports doctor, status, spend and Codex limits: it needs trimming |

## Rules

Tag `main` before the first removal. One phase per commit or a few, with `npm run check`,
`npm run smoke` and the panel tests passing. Undo with `git revert`.

## Phases

| Phase | Removes | Starts when | Done when |
|---|---|---|---|
| 1. Benchmarks | `bench/`, `bench` and `compare` commands and tests, the dry-run in `tools/check.mjs`, `--no-bench` and its callers, the benchmark line of `status`. The written reports stay | Approved | Checks and smoke pass; the panel builds |
| 2. Other agents | MCP server, fan-out, routing, sessions, jobs, Codex (off the panel first), `.mcp.json` | No client uses the MCP tools for a week | `brief` still works; no dead imports |
| 3. Untangle what stays | Nothing: trim `brief`, move Go limits into the panel, retire the Team page and terminal views | Phase 2 done | No kept file imports `acp/` except what phase 4 removes |
| 4. Queue and consent | Task queue, consent gate, audit log, worktrees, `sandbox-run.mjs` | The skills have been used on Windows too, and for a few weeks on Linux | A normal week without `hubctl tasks` |
| 5. Tidy | Old docs, diagrams, `package.json`, the README | Phase 4 done | Docs check passes |

Dependencies inside `acp/` for phases 2 and 4 are not mapped file by file yet: that is
the first step of each.

## Phase 2 as done

Removed: `mcp/`, `fanout`, the router and `--agent auto`, `.mcp.json`,
`opencode.example.json`, and the hub dispatch of the music template. **Not removed:**
Codex (limits, spend and panel charts). Taking it out of the panel would also drop the
record of past use, so it goes with phase 3, once decided. The diagrams and the README were
corrected on 2026-12-23, ahead of phase 5.

## Phase 3 as done

Removed: `desk`, `tail`, `watch`, `lead`, `line`, the Herdr tools and the panel's Team
page; `usage` and `limits`, whose Go estimate and Codex reading now live in
`workspaces-panel/tool/usage/allowance.mjs`. `brief` is now uncommitted changes and open
projects: doctor warnings, last runs and spend left it (`doctor`, `status` and `spend`
still show them).

## Codex: removed, and how to bring it back

Removed: the quota reader and the `codex` entry of the registry and consent examples;
its models are `enabled: false` in `models.json`. A machine with its own `agents.json`
keeps delegating until the entry is deleted there.

Kept: the token history (collectors, `spend`, prices) and the Codex account activity in
the panel; the `codex` field of the limits reading and its rendering; the conditional
checks in `doctor` and the per-agent code in `acp/` (which phase 4 would delete).

To bring it back, from tag `antes-de-quitar-codex`: copy the `codex` entries of
`acp/agents.example.json` and `consent.example.json`, set the models to `enabled: true`,
and return `codex: { source, summary }` from `tool/usage/allowance.mjs`.

## On a machine that used the removed parts

On Windows, delete the logon task and any registration of the hub MCP server:
`Unregister-ScheduledTask -TaskName AgenticHub-Herdr -Confirm:$false` and
`claude mcp remove agent-hub` (and its entry in OpenCode's global config, if any).

## What is lost

- Spend caps, expiry and an audit log per delegation. OpenCode Go's flat plan limits spend;
  nothing replaces the log.
- Running a queue of tasks unattended, and calling Codex or Claude from another agent.
- Using the hub from a chat client over MCP.
