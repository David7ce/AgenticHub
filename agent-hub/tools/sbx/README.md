# tools/sbx — Docker Sandboxes for hub agents

Windows only for now (Docker Sandboxes `sbx` ≥ 0.55, Windows Hypervisor
Platform, PowerShell 7). Each sandbox is a Debian microVM with its own kernel;
it sees only the folders mounted into it. Evidence and limits:
[sbx probe](../../docs/benchmarks/sbx-probe-2026-12-06.md). The task queue
uses them with `hubctl tasks run --sandbox` (see
[cli reference](../../docs/reference/cli.md)).

| File | What it does |
|---|---|
| `daemon-task.ps1` | Registers the per-user logon task **AgenticHub-Sbx-Daemon**, which runs `sbx daemon start --detach` unless the daemon is already running. No admin rights. |
| `provision.sh` | Runs inside a sandbox: Node LTS from the official nodejs.org tarball (SHA-256 checked against the `SHASUMS256.txt` file from the same server; no GPG check), `python3` if missing, and removal of sessions and history. `UPDATE_AGENTS=1` first runs `claude update` / `opencode upgrade`. Nothing is installed with npm. Optional: `TOOLCHAIN=android` adds OpenJDK 21 (apt), `unzip`, `libgl1` and the Android SDK (cmdline-tools checked against the SHA-1 in Google's repository index; platform 36 and build-tools 36.0.0 by default) with `JAVA_HOME`/`ANDROID_HOME` in `/etc/sandbox-persistent.sh`. Java needs its own keystore holding the sandbox proxy CA, which differs per sandbox: the image ships without it and the first shell of each sandbox builds it (`update-ca-certificates -f`, about 1 s); `GRADLE_VERSIONS` pre-fills the Gradle wrapper cache (SHA-256 from gradle.org). |
| `template.ps1` | Rebuilds `agentichub/<agent>:<yyyyMMdd-HHmm>` from the source sandbox `sbx-<agent>`. |

## One-time setup

    winget install Docker.sbx
    # elevated, then reboot:
    dism.exe /Online /Enable-Feature /FeatureName:HypervisorPlatform /All /NoRestart
    pwsh -NoProfile -File agent-hub/tools/sbx/daemon-task.ps1 -Action install
    sbx login
    sbx policy init balanced

## Source sandboxes (where the sign-ins live)

`sbx-claude` and `sbx-opencode` exist only to hold the owner's sign-in and
to snapshot templates. The owner signs in once, interactively:

    sbx create --name sbx-claude --cpus 2 --memory 2g claude <folder>
    sbx exec -it sbx-claude claude              # then /login (subscription)
    sbx create --name sbx-opencode --cpus 2 --memory 2g opencode <folder>
    sbx exec -it sbx-opencode opencode auth login

Each agent kit brings the network allow rules its agent needs (for example
`platform.claude.com` for Claude and `opencode.ai` for OpenCode); no extra
rule was needed. The plain `shell` agent has none of them.

## Templates

    pwsh -NoProfile -File agent-hub/tools/sbx/template.ps1 -Agent claude [-Update]
    # Android/Kotlin repos (Eduka): JDK, SDK and Gradle baked in, so a task does not reinstall them
    pwsh -NoProfile -File agent-hub/tools/sbx/template.ps1 -Agent opencode -Toolchain android -Gradle 8.14.3
    sbx template ls
    sbx create --name <name> --cpus 2 --memory 2g -t agentichub/claude:<tag> --pull never claude <worktree>

A template holds a sign-in credential. It stays in the local image store:
never `sbx template save --output` it somewhere shared, push it, or use it with
`--cloud`. Remove old tags with `sbx template rm --force <tag>`.

## Gotchas (sbx 0.55.0)

- `sbx daemon status` exits 0 even when the daemon is stopped; read its text.
- `sbx exec` on a stopped sandbox starts it without saying so.
- `template save`, `rm` and `policy rm` prompt; with no terminal they fail.
  Use `--force`, or save from a stopped sandbox.
- The default memory is half the host RAM: always pass `--memory`.
- The image has no `xz`; use `.tar.gz` downloads.
