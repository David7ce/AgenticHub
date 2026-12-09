# Platform support

Windows 11 is the primary development and testing platform. The hub's supported
deployment is Windows, because the configured agent credentials and services live
there; a WSL chat client must start the Windows hub process
([Architecture](architecture.md#windows-and-wsl)).

Evidence levels: **automated** (CI, `.github/workflows/checks.yml`), **manual**
(run by hand, not repeated in CI), **best effort** (written to avoid
platform assumptions, not verified).

| Platform | Evidence |
|---|---|
| Windows 11 | **Automated:** `windows-latest`, Node 22: secret scan, hub documentation checks, tests and benchmark dry-run, the offline install smoke test, and the panel tests. **Manual:** real agent runs, the scheduled refresh, Docker Sandboxes, Herdr. |
| Linux | **Automated:** `ubuntu-latest`: panel tests, hub tests (without the benchmark dry-run) and the install smoke test. **Manual:** panel tests on Ubuntu with Node 22.14, and the Codex ACP `initialize` handshake. Real delegation to agents on Linux is not claimed. Best effort. |
| macOS | **Automated:** the same jobs as Linux on `macos-latest`. Not run by hand. Best effort. |
| WSL | Client side only. The loopback services bind on Windows, so `hubctl` should run from a Windows terminal; from WSL it still shows agents, worktrees and the run log. |

## Known limitations

- CI uses a fake ACP agent: no platform has automated end-to-end tests with a real
  model or provider sign-in.
- `hubctl search` needs SQLite with FTS5. The official Node 22 Linux build lacks
  it, so those tests are skipped there and the command says so; the Windows and
  macOS builds have it.
- Claude credentials live in `%USERPROFILE%\.claude`; the WSL-side adapter fails
  with an authentication error.
- Windows-only pieces: the hourly refresh task
  ([`workspaces-panel/tool/schedule/`](../../workspaces-panel/tool/schedule/README.md)),
  Docker Sandboxes ([`tools/sbx`](../tools/sbx/README.md)) and `tools/herdr-task.ps1`.
  On Linux and macOS use cron or a systemd timer for
  `node workspaces-panel/tool/cli.mjs refresh`.
- Not tested: Codex inside Docker Sandboxes; Windows on ARM; Node versions other
  than 22.

## Reference setup

The author's environment, which is not a requirement: Windows 11 with PowerShell 7
and Git Bash (WSL2 as a complement); VS Code, with the Claude Code extension and GitHub Copilot Chat; OpenCode (mostly with a DeepSeek
model on a flat-rate plan), Claude Code and Codex as clients; Herdr for seeing
which agent is working; Git worktrees, managed by the task queue and by Worktrunk
(`git-wt`) for manual work; Docker Sandboxes (`sbx`, not Docker Desktop); and a
Windows scheduled task that refreshes the panel hourly. The command-line side is GitHub CLI (`gh`), pnpm, `rg`, `jq`, `fd`, `fzf`, `just`, `uv`, `curl` and FFmpeg, plus the Playwright MCP server next to the hub's own. None of these is required by the hub, except that `hubctl doctor` expects both MCP servers in OpenCode. A personal knowledge vault
and a separate toolbox repository sit outside this repo; neither is needed to run
AgenticHub.
