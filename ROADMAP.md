# Roadmap

Open work on AgenticHub itself, under its [direction](agent-hub/docs/direction.md).
It is public and generic. Personal plans, machines and accounts go in the private
notes (`workspaces-panel/working/`).

## Rule for removing code

The goal is to own less, without losing anything that matters.

1. Remove a part only when nothing still wanted depends on it, or its replacement
   has done the same job in a real task.
2. Move what the panel needs out of the hub before removing the hub around it.
3. Tag `main` before the first removal, so anything can be brought back.
4. One part per commit, with the checks passing.

## Next

1. Try the [`deepseek` skill](.claude/skills/deepseek/SKILL.md) on two or three real
   tasks on Linux. It has only run there against a simulated model.
2. Go through the table below and mark what is used.
3. Plan the first removals.

## The hub, part by part

A first proposal. Dependencies not named here are still to be checked.

| Part | Replacement | Proposal |
|---|---|---|
| Delegation to DeepSeek | `deepseek` skill | Remove after the trial |
| Asking other agents, fan-out, routing, jobs, sessions | The harness's subagents and each agent's command line; nothing tried for Codex | Remove if unused |
| Consent grant, spend caps, audit log, write lock | OpenCode permissions cover file access only | Decide after the trial |
| `sbx` sandbox runs (through the task queue) | None | Keep until there is one |
| Task queue | The panel's Team page and refresh use it | Decide with the Team page |
| Codex and Go usage limits (`hubctl usage`) | None; the panel uses it | Move into the panel |
| Brief, wrap, handoff, search | None | Keep |
| Claims and worktrees | Native worktrees in the harnesses; no claim equivalent | Check, then remove |
| Terminal views (desk, lead, line, tail, watch, attach) | The harness's own; the status line imports `line` | Remove if unused |
| Benchmarks and compare | Git history keeps the reports | Remove first |

## Later

- Other machines: laptops, phone, server, GPU.
- Where external service keys are kept, when a service needs one.
