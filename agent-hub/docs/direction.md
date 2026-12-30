# Direction: infrastructure around the harness of the day

STATUS: active, decided 2026-12-22. The orchestration code was removed on 2026-12-23
([record](removal-plan.md)).

## What AgenticHub is

The place the current harness (today Claude Code, with its model) starts from: the
**panel** with repositories, roadmap and handoff, plus the skills, permissions and
connections that harness needs. The harness decides and works; AgenticHub does not
plan, route or orchestrate.

## Rule for adding anything

1. A **skill** explains how to do something.
2. The tool's **own configuration** limits what it can do.
3. **Own code** only when the two above are not enough.

Each addition waits for a real task that needs it.

| Need | How | State |
|---|---|---|
| Repositories, roadmap, handoff, journal | [Workspaces Dashboard](../../workspaces-dashboard/README.md) and the private notes | Kept: the centre |
| Delegate to DeepSeek | [`deepseek` skill](../../.claude/skills/deepseek/SKILL.md) | In use |
| Limit the delegated agent | [OpenCode permissions](../../.claude/skills/deepseek/permissions.json) | In use |
| Spend | OpenCode Go plan (flat rate) | Already in place |
| Untrusted work | [`deepseek-sbx` skill](../../.claude/skills/deepseek-sbx/SKILL.md) | Tried on Linux, not on Windows |
| Software integrations (MCP or CLI) | CLI first; [MCP servers](mcp-minimum.md) | In use per project |
| Other machines, servers, GPU | SSH and a skill | When there is a machine to use |
| External service keys | A store to be chosen | When a service asks for one |

## What the direct path does not give

A common audit log, per-agent grants and spend caps, and a lock against two writers in
one tree. The owner accepted this and removed the hub before trying the skills on
Windows. If one of them is missed, bring back a minimal bridge (ask an agent, check the
grant, log it) from the tag in the [removal record](removal-plan.md).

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
  [trial runs](#trial-runs).

## Trial runs

2026-12-23, Fedora 45, OpenCode 2.6.7, the real DeepSeek model:

| Task | Outcome |
|---|---|
| Read-only review of the standard and the roadmap | About 4 minutes; 4 of 5 findings held, 1 was partly wrong |
| Write a test for non-executable git hooks | Worked first time; one check added in review |
| Inside `sbx`: add a shebang check to that test and run the suite | About 3 minutes; the patch was applied after review |
| Read-only review: stale mentions of removed features in the docs | 39 findings; all but one needed a fix |
| 2026-12-24, inside `sbx`: review the new `task.sh` | About 6 minutes; 4 of 4 findings held, one a hook from the VM running on the host; fixing them took a test each and a few lines |
| 2026-12-29, Windows 11: read-only review of whether `task.sh` runs there | About 4 minutes; 6 findings, the three settings behind the first three confirmed, the other three not tested |
| 2026-12-29, Windows 11, inside `sbx`: add a test to `task.sh`'s suite, run it, create an executable file | 23 seconds; 7 of 7 tests passed and the patch applied cleanly; the new file lost its executable bit. Getting there took four Windows fixes in `task.sh` |

## Permission test

2026-12-22, OpenCode 2.6.7 on Linux, with a local fake model that requested the
tool calls, so no real model was involved. The owner's machine runs Windows:
not tested there then.
On 2026-12-29 the real model repeated part of it on Windows 11: `.env` and
`.env.local`, a file outside the project, `.claude/` and `.git/` were denied; a
normal read and write and `.env.example` were allowed.

| Attempt | Result |
|---|---|
| Read and write inside the project | Allowed |
| Read `.env`, `sub/.env`, `.env.local`; write `.env` | Denied |
| Read `.env.example` | Allowed |
| Read or write outside the project by path | Denied |
| Write `.git/config`, `.claude/`, `opencode.json` | Denied |
| Write `.githooks/`, `.vscode/`, `.mcp.json`, nested `.claude/` (added 2026-12-23) | Denied |
| `shell`, `webfetch`, `grep` | Tool not available |
| Global and project configs that allow everything | Did not override these rules |
| Permissions variable missing | Run fails: `Agent not found` |

Known gaps:

- **Symbolic links** inside the project that point outside are followed, for reading
  and writing. Configuration does not close this; the skill checks for them first.
- `grep` is removed because it returned the contents of `.env` files despite the
  read rules.
- OpenCode still offers a worktree-removal tool (it counts as an edit). It refused
  to remove a worktree made with `git worktree add`; worktrees created by OpenCode
  were not tested.
