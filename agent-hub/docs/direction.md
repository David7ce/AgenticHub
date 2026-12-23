# Direction: infrastructure around the harness of the day

STATUS: active, decided 2026-12-22. Supersedes the orchestration goal in
[Target workflow](target-workflow.md). The hub's code is still in place.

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
| Repositories, roadmap, handoff, journal | [Workspaces Panel](../../workspaces-panel/README.md) and the private notes | Kept: the centre |
| Delegate to DeepSeek | [`deepseek` skill](../../.claude/skills/deepseek/SKILL.md) | On trial |
| Limit the delegated agent | [OpenCode permissions](../../.claude/skills/deepseek/permissions.json) | On trial |
| Spend | OpenCode Go plan (flat rate) | Already in place |
| Untrusted work | `sbx` microVMs | Today only through the hub queue; to decide |
| Software integrations (MCP or CLI) | CLI first; [minimum MCP set](mcp-minimum.md) | Proposed |
| Other machines, servers, GPU | SSH and a skill | When there is a machine to use |
| External service keys | A store to be chosen | When a service asks for one |

## The trial

Do two or three real tasks with the skill. If it is as good as the hub for this,
plan the hub's removal in stages. If the shared audit log, spend caps or write lock
are missed, go back to a minimal bridge (ask an agent, check the grant, log it).
Nothing is removed before that plan is agreed.

What the direct path does not give: a common audit log, per-agent grants and caps,
and a lock against two writers in one tree.

## Trial runs

2026-12-23, Fedora 45, OpenCode 2.6.7, the real DeepSeek model:

| Task | Outcome |
|---|---|
| Read-only review of the standard and the roadmap | About 4 minutes; 4 of 5 findings held, 1 was partly wrong |
| Write a test for non-executable git hooks | Worked first time; one check added in review |
| Inside `sbx`: add a shebang check to that test and run the suite | About 3 minutes; the patch was applied after review |
| Read-only review: stale mentions of removed features in the docs | 39 findings; those checked held and were fixed |

## Permission test

2026-12-22, OpenCode 2.6.7 on Linux, with a local fake model that requested the
tool calls, so no real model was involved. The owner's machine runs Windows:
**not tested there**.

| Attempt | Result |
|---|---|
| Read and write inside the project | Allowed |
| Read `.env`, `sub/.env`, `.env.local`; write `.env` | Denied |
| Read `.env.example` | Allowed |
| Read or write outside the project by path | Denied |
| Write `.git/config`, `.claude/`, `opencode.json` | Denied |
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

## Still to define

What happens to `sbx` and which hub parts leave.
