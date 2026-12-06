<#
.SYNOPSIS
  Starts the Docker Sandboxes daemon (sandboxd) at Windows logon, so `sbx`
  sandboxes work without someone running `sbx daemon start` first.

.EXAMPLE
  pwsh -NoProfile -File daemon-task.ps1 -Action install
  pwsh -NoProfile -File daemon-task.ps1 -Action uninstall
  pwsh -NoProfile -File daemon-task.ps1 -Action run      # what the task executes
#>
param(
  [Parameter(Mandatory)][ValidateSet('install', 'uninstall', 'run')][string]$Action
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$TaskName = 'AgenticHub-Sbx-Daemon'
$Sbx = Join-Path $env:LOCALAPPDATA 'DockerSandboxes\bin\sbx.exe'

switch ($Action) {
  'install' {
    if (-not (Test-Path $Sbx)) { throw "sbx not found at $Sbx (winget install Docker.sbx)" }
    $pwsh = (Get-Command pwsh -ErrorAction Stop).Source
    $script = Join-Path $PSScriptRoot 'daemon-task.ps1'
    # conhost --headless: no console window at logon.
    $actionArgs = "--headless `"$pwsh`" -NoProfile -ExecutionPolicy Bypass -File `"$script`" -Action run"
    $taskAction = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $actionArgs
    $logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries `
      -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $logon `
      -Settings $settings -Description 'Starts the Docker Sandboxes daemon (sbx daemon start --detach) at logon.' -Force | Out-Null
    Write-Output "installed $TaskName (at logon)"
  }
  'uninstall' {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "removed $TaskName (the daemon keeps running until 'sbx daemon stop' or logoff)"
  }
  'run' {
    # Idempotent. 'sbx daemon status' exits 0 even when stopped (v0.55.0), so read its text.
    $status = (& $Sbx daemon status 2>&1 | Out-String)
    if ($status -match 'Status:\s+\S+\s+running') { exit 0 }
    & $Sbx daemon start --detach --no-input
    exit $LASTEXITCODE
  }
}
