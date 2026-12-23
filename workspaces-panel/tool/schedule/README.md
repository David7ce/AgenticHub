# schedule/

Windows only (Task Scheduler, PowerShell 7). Optional safety net for the
Workspaces panel.

`refresh-task.ps1` registers a per-user task **Workspaces-Refresh** that runs
`node workspaces-panel/tool/cli.mjs refresh` every hour and at logon, with no console
window and no admin rights. Nothing stays resident between runs.

    pwsh -NoProfile -File workspaces-panel/tool/schedule/refresh-task.ps1 -Action install
    pwsh -NoProfile -File workspaces-panel/tool/schedule/refresh-task.ps1 -Action uninstall

Each run appends one line (time, exit code, last output lines) to
`workspaces-panel/logs/refresh.log`, which git ignores and which keeps its last 50 lines. The task does not commit:
the ledger lives in `logs/costs.json`, outside git, so nothing waits for a commit.

Why hourly: the ledger keeps usage per hour, and Claude Code deletes transcripts
older than `cleanupPeriodDays` (14 here). Usage not yet written to the ledger is
lost when its transcript goes.
