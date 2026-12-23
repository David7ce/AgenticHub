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

## Security and efficiency

Instructions and the model's own caution help, but they are not a boundary: what must
not happen is stopped by the harness, the operating system or a container.

- **Two levels, by risk.** Editing code or text: the `deepseek` skill without a
  container, with no shell. Running tests, installing packages or touching code from
  others: inside `sbx`.
- **The main harness is the larger exposure.** It works on the whole machine. Turn on
  Claude Code's `/sandbox` (on Fedora it needs `bubblewrap` and `socat`), do not skip
  permission prompts, and deny reading SSH keys and secret files.
- **Keep a way back.** Work committed and pushed, and a backup of what is not in git.
- **Check the delegation pays off.** Note the time, how much had to be corrected and
  what the main harness spent asking and reviewing.

## Next

1. Try the [`deepseek` skill](.claude/skills/deepseek/SKILL.md) on two or three real
   tasks on Linux. Two done and useful on 2026-12-23 ([results](agent-hub/docs/direction.md#trial-runs));
   decide whether that is enough.
2. Run the same delegation inside `sbx` without the hub, and write it down as a
   skill. `sbx` supports Ubuntu 24.04 or later with KVM on Linux
   ([requirements](https://docs.docker.com/ai/sandboxes/install/)); the hub's runner
   has only been used on Windows. Fedora is
   not officially supported: the Rocky Linux RPM from
   [sbx-releases](https://github.com/docker/sbx-releases/releases) is reported to work
   there, not tried here. Arch has community packages in the
   AUR ([`docker-sbx`](https://aur.archlinux.org/packages/docker-sbx)).
   Check which OpenCode version the sandbox has: the skill's permissions are written
   for OpenCode 2. `sbx` is proprietary and needs a Docker account; Podman is the open
   alternative, with weaker isolation. Set `--memory`.
3. Once both work, plan the removals.
4. Review [`STANDARDS.md`](STANDARDS.md) (a draft) and point each project's `AGENTS.md`
   to it, starting with one.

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
| Usage and limits (`hubctl usage`: Go, Codex, Claude through the hub) | None; the panel uses it | Move the Go limits into the panel |
| Brief, wrap, handoff, search | None | Keep |
| Claims, worktrees and terminal views | The harness's own; the status line imports `line` | Check, then remove |
| Benchmarks and compare | Written reports stay in `agent-hub/docs/benchmarks/` | Remove the code first |

## Removal notes

Checked 2026-12-23. Nothing is removed yet.

- **Benchmarks and compare** (about 1,100 lines): the panel does not run them. To take
  out: `agent-hub/bench/`, the `bench` and `compare` commands and their tests, the
  dry-run in `agent-hub/tools/check.mjs`, the benchmark line of `hubctl status` and the
  CI step name. The `--no-bench` switch then goes too, with its callers: both git hooks,
  `agent-hub/package.json`, the CI workflow and `hub check`. Keep the written reports in `agent-hub/docs/benchmarks/`; the panel's
  usage page links to them.
- **What the panel calls today:** `hubctl usage` (limits), `hubctl tasks` (Team page
  and tidy), `hubctl clean` (tidy), `hubctl line` (status line) and `hubctl brief` (`sync-all.ps1`).

## Later

- Other machines: laptops, phone, server, GPU.
- Where external service keys are kept, when a service needs one.
