---
name: deepseek-sbx
description: Delegate to DeepSeek a task that needs a shell (running tests, installing packages, code from others) inside an sbx microVM, without the hub. Use instead of the deepseek skill when the task has to execute something or the code is not trusted.
---

# Delegate to DeepSeek inside `sbx`

The virtual machine is the limit: inside it DeepSeek has a shell. It sees one exchange
folder, never your checkout, and only a patch comes back.

Run these commands outside Claude Code's `/sandbox` (they need the `sbx` daemon); do
not widen the sandbox for it. The exchange folder is `$HOME/Workspaces/sbx-trial` and
the VM `deepseek-trial`; `SBX_BOX` and `SBX_VM` change them.

## Set up once

```bash
mkdir -p "$HOME/Workspaces/sbx-trial"
sbx create --name deepseek-trial --cpus 2 --memory 4g opencode "$HOME/Workspaces/sbx-trial"
sbx exec -it deepseek-trial opencode        # the owner types /connect and the key, never the agent
```

The image has no Node. If the project needs it, install the official build inside the
VM and check it against `SHASUMS256.txt` (use the `.tar.gz`; there is no `xz`).

## Each task

From the project, with a 10-minute timeout. The task must carry the goal, paths, what
done means and what to report. `SKILL_DIR` is the folder holding this file.

```bash
sh "$SKILL_DIR/task.sh" "Goal: ... Files: ... Done when: ... Report back: ..."
```

[`task.sh`](task.sh) sends a copy of the committed files (not uncommitted or ignored
ones), runs DeepSeek in the VM, writes the changes to a patch and empties the folder.
It does not apply the patch. It never runs anything from the folder on the host: keep
to the script, because plain `git` commands on that folder can run hooks the VM wrote.

1. Read the whole patch, then apply it with the command the script prints and run the tests. Ignored
   files are not in the patch.
2. Exit status 3 means the patch touches `.githooks/`, `.vscode/`, `.mcp.json`,
   `.claude/`, `.opencode/` or `opencode.json`, which run code or widen permissions on
   the host. Do not apply those changes unless the task asked for them.
3. When done for the day, `sbx stop deepseek-trial`.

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

Windows 11, 2026-12-29: `sbx` 0.57.0 from Git Bash, OpenCode 2.7.0 inside. The files
go in and the patch comes back and applies, checked with a fixed edit in place of the
model. With the real model, one task added a test and ran the suite (7 of 7 passed),
under a minute once Node was installed.
