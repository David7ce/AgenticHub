# Docker Sandboxes (`sbx`)

The [`deepseek-sbx` skill](../../../.claude/skills/deepseek-sbx/SKILL.md) runs plain
`sbx` commands and needs no script from this repository. This page keeps the setup and
the traps. The old hub's scripts (logon task, image provisioning and templates) were
deleted; the Git history has them. Older evidence:
[sbx probe](../../docs/benchmarks/sbx-probe-2026-12-06.md).

## One-time setup on Windows

Needs Windows Hypervisor Platform.

```powershell
winget install Docker.sbx
# elevated, then reboot:
dism.exe /Online /Enable-Feature /FeatureName:HypervisorPlatform /All /NoRestart
sbx daemon start --detach
sbx login
sbx policy init balanced
```

## Traps (sbx 0.55.0)

- `sbx daemon status` exits 0 even when the daemon is stopped; read its text.
- `sbx exec` on a stopped sandbox starts it without saying so.
- `template save`, `rm` and `policy rm` prompt; with no terminal they fail.
  Use `--force`, or save from a stopped sandbox.
- The default memory is half the host RAM: always pass `--memory`.
- The image has no `xz`; use `.tar.gz` downloads.
- A saved template holds any sign-in of its sandbox: never push or share it.
