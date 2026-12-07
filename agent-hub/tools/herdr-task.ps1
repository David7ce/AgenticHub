<#
.SYNOPSIS
  Brings Herdr and the project lead back at Windows logon.

  Herdr restores its workspaces, tabs and panes after a reboot, but as bare
  shells: the lead (Claude Code) and its `hubctl line` header are gone. The
  logon task starts the headless Herdr server and runs
  `hubctl lead --herdr --restore`, which reruns the lead in its old tab with
  --continue (same conversation) and the header under it. No admin rights.

.EXAMPLE
  pwsh -NoProfile -File herdr-task.ps1 -Action install            # server + lead
  pwsh -NoProfile -File herdr-task.ps1 -Action install -NoLead    # server only
  pwsh -NoProfile -File herdr-task.ps1 -Action uninstall
  pwsh -NoProfile -File herdr-task.ps1 -Action run                # what the task executes
#>
param(
  [Parameter(Mandatory)][ValidateSet('install', 'uninstall', 'run')][string]$Action,
  [switch]$NoLead
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$TaskName = 'AgenticHub-Herdr'
$HubDir = Split-Path $PSScriptRoot -Parent   # agent-hub/

function Test-HerdrServer {
  $status = (& herdr status server 2>&1 | Out-String)
  return $status -match 'Status:\s+running'
}

switch ($Action) {
  'install' {
    $null = Get-Command herdr -ErrorAction Stop
    $pwsh = (Get-Command pwsh -ErrorAction Stop).Source
    $script = Join-Path $PSScriptRoot 'herdr-task.ps1'
    $leadArg = if ($NoLead) { ' -NoLead' } else { '' }
    # conhost --headless: no console window at logon.
    $actionArgs = "--headless `"$pwsh`" -NoProfile -ExecutionPolicy Bypass -File `"$script`" -Action run$leadArg"
    $taskAction = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $actionArgs
    $logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    # Start a minute after logon: the sbx daemon and the network come up first.
    $logon.Delay = 'PT1M'
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries `
      -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $logon -Settings $settings `
      -Description 'Starts the Herdr server and restores the AgenticHub lead tab (hubctl lead --herdr --restore) at logon.' -Force | Out-Null
    Write-Output "installed $TaskName (at logon, +1 min$(if ($NoLead) { ', server only' }))"
  }
  'uninstall' {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "removed $TaskName (Herdr keeps running until 'herdr server stop' or logoff)"
  }
  'run' {
    # Idempotent: a running server is left alone, a running lead too.
    if (-not (Test-HerdrServer)) {
      $herdr = (Get-Command herdr -ErrorAction Stop).Source
      Start-Process -FilePath $herdr -ArgumentList 'server' -WindowStyle Hidden
      $deadline = (Get-Date).AddSeconds(30)
      while (-not (Test-HerdrServer)) {
        if ((Get-Date) -gt $deadline) { throw 'herdr server did not start within 30 s' }
        Start-Sleep -Milliseconds 500
      }
    }
    if ($NoLead) { exit 0 }
    & node (Join-Path $HubDir 'hubctl/hubctl.mjs') lead --herdr --restore
    exit $LASTEXITCODE
  }
}
