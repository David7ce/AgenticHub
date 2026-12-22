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

## What is used

Decided by the owner on 2026-12-22: the dashboard, one main harness (today Claude
Code) driving the work, and DeepSeek through an OpenCode subscription for delegation.
Container isolation must not be lost.

## Next

1. Try the [`deepseek` skill](.claude/skills/deepseek/SKILL.md) on two or three real
   tasks on Linux. It has only run there against a simulated model.
2. Run the same delegation inside `sbx` without the hub, and write it down as a
   skill. `sbx` supports Ubuntu 24.04 or later with KVM on Linux
   ([requirements](https://docs.docker.com/ai/sandboxes/install/)); the hub's runner
   has only been used on Windows. Fedora is
   not officially supported: the Rocky Linux RPM from
   [sbx-releases](https://github.com/docker/sbx-releases/releases) is reported to work
   there, not tried here. Arch has community packages in the
   AUR ([`docker-sbx`](https://aur.archlinux.org/packages/docker-sbx)).
3. Once both work, plan the removals.

## The hub, part by part

Dependencies not named here are still to be checked.

| Part | Replacement | Proposal |
|---|---|---|
| Container isolation (`sbx`, today through the task queue) | A skill that runs `sbx` directly, to be written | Keep; remove the old path only when the new one works |
| Delegation to DeepSeek | `deepseek` skill | Remove after the trial |
| Codex delegation and usage limits | Not used: only DeepSeek is delegated to | Remove, after taking it off the panel |
| Asking other agents, fan-out, routing, jobs, sessions | The harness's subagents | Remove |
| Consent grant, spend caps, audit log, write lock | Sandbox isolation, OpenCode permissions, the flat plan | Remove after the trial |
| Task queue | The panel's Team page and refresh use it | Remove with the Team page, once `sbx` no longer needs it |
| Go usage limits (`hubctl usage`) | None; the panel uses it | Move into the panel |
| Brief, wrap, handoff, search | None | Keep |
| Claims, worktrees and terminal views | The harness's own; the status line imports `line` | Check, then remove |
| Benchmarks and compare | Git history keeps the reports | Remove first |

## Later

- Other machines: laptops, phone, server, GPU.
- Where external service keys are kept, when a service needs one.
