# schedule/

Optional safety net for the Workspaces panel: run `refresh` every hour.

## Linux (systemd user timer)

    sh workspaces-dashboard/tool/schedule/refresh-timer.sh install
    sh workspaces-dashboard/tool/schedule/refresh-timer.sh uninstall

It runs while you are logged in and catches up on a missed hour. The log is in
`journalctl --user -u workspaces-refresh`. Install again after moving the clone or Node.

## Windows (Task Scheduler, PowerShell 7)

`refresh-task.ps1` registers a per-user task **Workspaces-Refresh** that runs
`node workspaces-dashboard/tool/cli.mjs refresh` every hour and at logon, with no console
window and no admin rights. Nothing stays resident between runs.

    pwsh -NoProfile -File workspaces-dashboard/tool/schedule/refresh-task.ps1 -Action install
    pwsh -NoProfile -File workspaces-dashboard/tool/schedule/refresh-task.ps1 -Action uninstall

Each run appends one line (time, exit code, last output lines) to
`workspaces-dashboard/logs/refresh.log`, which git ignores and which keeps its last 50 lines. The task does not commit:
the ledger lives in `logs/costs.json`, outside git, so nothing waits for a commit.

Why hourly: the ledger keeps usage per hour, and Claude Code deletes transcripts
older than `cleanupPeriodDays` (14 here). Usage not yet written to the ledger is
lost when its transcript goes.
