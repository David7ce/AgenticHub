# Roadmap

Open work on AgenticHub itself, under its [direction](agent-hub/docs/direction.md).
Items follow [Tasks and roadmaps](STANDARDS.md#tasks-and-roadmaps).
It is public and generic. Personal plans, machines and accounts go in the private
notes (`workspaces-dashboard/working/`).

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
  Claude Code's `/sandbox` (on Fedora it needs `bubblewrap` and `socat`) and do not
  skip permission prompts. This repo's settings deny reading SSH keys and `.env*` files;
  other projects need the same rules.
- **Keep a way back.** Work committed and pushed, and a backup of what is not in git.
- **Check the delegation pays off.** Note the time, how much had to be corrected and
  what the main harness spent asking and reviewing, in the
  [trial runs](agent-hub/docs/direction.md#trial-runs).

## Next

1. Try the [`deepseek`](.claude/skills/deepseek/SKILL.md) and
   [`deepseek-sbx`](.claude/skills/deepseek-sbx/SKILL.md) skills on Windows.
2. Point each project's `AGENTS.md` to [`STANDARDS.md`](STANDARDS.md), starting with one.
3. `sbx` is proprietary and needs a Docker account; Podman is the open alternative, with
   weaker isolation. Keep an eye on it.

The hub was removed on 2026-12-23 ([record](agent-hub/docs/removal-plan.md)).

## Later

- Other machines: laptops, phone, server, GPU.
- Where external service keys are kept, when a service needs one.
