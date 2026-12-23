---
name: deepseek-sbx
description: Delegate to DeepSeek a task that needs a shell (running tests, installing packages, code from others) inside an sbx microVM, without the hub. Use instead of the deepseek skill when the task has to execute something or the code is not trusted.
---

# Delegate to DeepSeek inside `sbx`

The virtual machine is the limit: inside it DeepSeek has a shell. It sees one exchange
folder, never your checkout, and only a patch comes back.

Run these commands outside Claude Code's `/sandbox` (they need the `sbx` daemon); do
not widen the sandbox for it.

```bash
repo=$(git rev-parse --show-toplevel)
box=$HOME/Workspaces/sbx-trial     # the exchange folder; same path inside the VM
vm=deepseek-trial
SKILL_DIR=$repo/.claude/skills/deepseek-sbx   # or wherever this skill is installed
```

## Set up once

```bash
mkdir -p "$box"
sbx create --name "$vm" --cpus 2 --memory 4g opencode "$box"
sbx exec -it "$vm" opencode        # the owner types /connect and the key, never the agent
```

The image has no Node. If the project needs it, install the official build inside the
VM and check it against `SHASUMS256.txt` (use the `.tar.gz`; there is no `xz`).

## Each task

1. Send a copy of the committed files. The folder must be empty; uncommitted changes
   and ignored files are not sent.

   ```bash
   [ -z "$(ls -A "$box")" ] && git -C "$repo" archive HEAD | tar -x -C "$box"
   sbx exec "$vm" sh -c "cd '$box' && git init -q && git add -A &&
     git -c user.name=sbx -c user.email=sbx@invalid commit -qm base"
   ```

2. Run. Give it a 10-minute timeout. The task must carry the goal, paths, what done
   means and what to report.

   ```bash
   sbx exec -e OPENCODE_CONFIG_CONTENT="$(cat "$SKILL_DIR/permissions.json")" "$vm" \
     sh -c 'cd "$1" && opencode run --standalone --agent delegado-sbx \
       -m opencode-go/deepseek-v4.1-flash "$2" </dev/null' _ "$box" "$task"
   ```

3. Take the changes out as a patch, using **your** repository's git. Never run git, or
   anything else, from inside the exchange folder on the host: the VM wrote it.

   ```bash
   idx=$(mktemp -u)
   g() { GIT_INDEX_FILE=$idx git --git-dir="$repo/.git" --work-tree="$box" "$@"; }
   g read-tree HEAD && g add -A && g diff --cached --binary HEAD > "$idx.patch"
   ```

4. Read the whole patch, then `git -C "$repo" apply "$idx.patch"` and run the tests.
   Ignored files are not in the patch. The VM does not limit what the patch touches:
   list its files with `git apply --numstat "$idx.patch"` and do not apply changes to
   `.githooks/`, `.vscode/`, `.mcp.json`, `.claude/`, `.opencode/` or `opencode.json`
   unless the task asked for them, because they run code or widen permissions on the host.

5. Empty the folder: `find "$box" -mindepth 1 -delete`. When done, `sbx stop "$vm"`.

## What it does not protect

- The VM keeps its state and the OpenCode key between tasks. A task can read that key
  and reach the hosts the network policy allows. For code you really distrust, create a
  new VM and remove it afterwards (`sbx rm`).
- What you send goes to the model provider.
- A patch you apply without reading runs with your permissions.

## Tested

`sbx` 0.57.0 (the Rocky Linux RPM) on Fedora 45, 2026-12-23: OpenCode 2.6.7 inside,
`balanced` network policy, one task that edited a test and ran the suite, about 3
minutes.
