# Getting started

## Requirements and layout

Use Node.js 22+ and Git. The supported agent deployment is Windows, with optional
WSL chat clients. Install and sign in to the agent executables you intend to use;
the hub does not include their credentials. See the [agent integration notes](reference/README.md).

Run all commands below from the `agent-hub/` folder (from the outer AgenticHub root,
prefix paths with `agent-hub/`). The clone can have any name;
no surrounding repository or personal knowledge vault is required.

## Initialize

```bash
node hub.mjs init --dry-run
node hub.mjs init
```

This copies `consent.example.json` to `consent.json`, copies
`acp/agents.example.json` to `acp/agents.json`, and enables the pre-commit hook
when there is no existing hook configuration. Existing files are kept.

Edit the two local files. Grants start disabled: enable and acknowledge only the
agents you intend to call, with an expiry, permission, write-tree and budget/token
limits appropriate for your machine. Configure executable paths in the registry.
Never commit either local file. See the [ACP reference](reference/acp.md) and
[operating contract](reference/agent-contract.md) for the enforced rules.

```bash
node hub.mjs doctor
node hub.mjs ask opencode "Reply with exactly: HUB_OK" --permission deny --json
```

The second command makes a real model call and uses your provider allowance.
Choose another configured agent if needed. `--permission deny` prevents approved
write permissions through the hub; it does not remove the need for a valid grant.
Doctor also checks local optional integrations; investigate each finding rather
than enabling an unrelated integration just to silence it.

## Run your first task

The queue runs a bounded change in its own Git worktree and leaves it for you to
review. The repository must have a first commit and an author identity, and the
agent's grant must allow writing there: a `writeTrees` entry of
`ROOT/**/.git/agent-worktrees` admits only the hub's task worktrees under `ROOT`.

```bash
hub tasks add --repo /path/to/repo --agent opencode \
  --title "fix the parser" --prompt-file task.txt --budget 0.5
hub tasks run --once      # claim -> worktree -> agent -> review
hub tasks list
hub tasks report <id>     # commits, diff, uncommitted files, summary
hub tasks accept <id> --commit "message"
```

`tasks diff <id>` shows only uncommitted changes, so it is empty when the agent
committed; use `report` for the full picture. `accept` tests the worktree,
fast-forwards the main branch to it and stores the evidence; `--commit` commits
uncommitted changes first. It refuses to merge when it finds no test command in the
repository: pass `--cmd "..."` to choose the check (any command that exits 0), or
`--no-verify` to skip it knowingly. To send the work back, run
`tasks reject <id> --reason "..."`. Commands are in the [CLI reference](reference/cli.md).

This sequence was checked end to end twice on 2026-12-09, both times in a throwaway
repository: with the fake ACP agent used by `npm run smoke`, and with a real
OpenCode run (default model, a trivial prompt that creates one file; 10 s, no
cost reported). The real run reached `review`, left the live tree untouched, was
accepted with a `--cmd` check, and wrote one audit line carrying the `taskId`.

## Connect your chat client

To generate launcher files in the **parent folder of this clone**:

```bash
node hub.mjs init --workspace --dry-run
node hub.mjs init --workspace
```

Review the dry-run first: this also creates workspace README and agent instructions
if those files do not exist. Files come from `templates/workspace/`. MCP paths are
generated for this clone's actual location; no particular folder name is required.
Existing files are never overwritten. If your parent folder already has a client
configuration, merge the `agent-hub` entry into it yourself.

Start the client in that parent folder so it can discover its project configuration.
For a client started elsewhere, register `node` with the absolute path to this
clone's `mcp/server.mjs`. See the [MCP reference](reference/mcp.md).

OpenCode on Windows uses `cmd.exe /c node`; native non-Windows generation uses
`node`. A WSL client reaching Windows agents needs a launcher that starts the
Windows Node process, so review the generated command for that host boundary.

## The `hub` command

The rest of the documentation writes `hub <command>`, which works from any
folder. Install it once, after the setup above.

On Windows, save this as `hub.cmd` in a folder on your `PATH` (such as
`%USERPROFILE%\.local\bin`), with the path of your clone. It keeps working when
a Node version manager switches versions:

```bat
@echo off
node "C:\path\to\clone\agent-hub\hub.mjs" %*
```

Elsewhere, run `npm link` in `agent-hub/`. Without either, use
`node <clone>/agent-hub/hub.mjs` instead of `hub`.

## Try an Android build on a phone

An agent in a sandbox cannot reach your phone, so the person at the keyboard (or
the lead session) installs. `hub device` does the repeatable part: it builds the
project, optionally with a task's uncommitted work applied on top, installs the
APK with `adb`, opens the app and reports its version, process and crash log.
Whatever it changed in the project is undone afterwards, also when the build fails.

```powershell
hub device doctor                                  # adb found? which phones are attached
hub device install --repo D:\work\app --task t-20261220-... --bump patch
hub device shot --out shot.png                     # screenshot of the phone
hub device logs                                    # crash buffer
```

The project describes its build in a committed `hub-device.json`: the
`package`, the `build` command, the `apk` path, an optional `testCopy` (a text
edit that adds an application-id suffix, so the build sits beside the store app
instead of replacing it) and an optional `version` (the file and patterns that
`--bump` raises). `hub device --help` lists every field. Signing keys are never read
or copied. A bumped version is only for that install: set the same one when you
accept the task.

## Where local state lives

Configuration stays in this clone. By default, runtime logs and personal state
use a sibling `workspaces-panel/` directory; it does not need to be a separate Git repository.
Answers and inflight records use this clone's ignored `results/` directory.
See [workspace configuration](reference/workspace-configuration.md) for overrides.

## Verify the checkout

```bash
npm test
npm run check
```

These checks use fixtures and make no real model calls. Windows CI runs the full
suite. See [Operations](operations.md) if a configured agent cannot start.


## Test a fresh installation offline

```bash
npm run smoke
```

This creates a local Git snapshot of tracked working-tree files and clones it
into a temporary workspace with spaces in its path and a different clone name.
Untracked and ignored files, including your grants and agent registry, are not
copied. Stage new source files before running it if they belong in the checkout.

The check exercises dry-run initialization, disabled grants, repeat initialization,
permission denial, doctor, a saved CLI answer, and real MCP exchanges through both
generated launcher commands. Only a temporary fake ACP agent is configured; no
provider installation, sign-in, npm download or network connection is needed.
It verifies five audit records, cleared inflight/lock directories and a clean Git
checkout, then removes its temporary workspace.

Windows/Node 22 CI runs this as a separate installation smoke step after the
normal checks. It validates the generated server commands and MCP protocol, not
the Claude/OpenCode application UI or real-provider authentication.
