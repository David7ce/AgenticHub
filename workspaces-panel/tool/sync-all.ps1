#!/usr/bin/env pwsh
# sync-all: pull every clone (fast-forward only), refresh GitHub stars, regenerate the panel.
# Then prints the hub brief (dirty repos, roadmap projects) so the notes can be checked against it.
# Ends with the hub brief (dirty repos, open roadmap projects) to check the notes against.
# Dirty repos, repos without a remote and repos with unpushed commits are left alone.
# Usage: pwsh workspaces-panel/tool/sync-all.ps1 [-DryRun]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$cli = Join-Path $PSScriptRoot 'cli.mjs'
if ($DryRun) { node $cli sync --dry-run; exit $LASTEXITCODE }
node $cli sync
if (-not $env:GITHUB_TOKEN -and (Get-Command gh -ErrorAction SilentlyContinue)) { $env:GITHUB_TOKEN = (gh auth token) }
node $cli stars --refresh
node $cli refresh
node (Join-Path $PSScriptRoot '../../agent-hub/hubctl/hubctl.mjs') brief

# Quota readings that are written by hand or captured by the status line: show how old each
# one is. The owner updates them when they see fit, so age alone never raises a flag; only a window
# that has already reset does (its percentage no longer applies). Read-only; nothing runs in the background.
Write-Host ''
Write-Host 'Quota readings (local/*-usage.json):'
foreach ($name in 'claude-usage', 'go-usage') {
  $path = Join-Path $PSScriptRoot "../local/$name.json"
  if (-not (Test-Path $path)) { Write-Host ("  {0,-13} missing" -f $name); continue }
  try {
    $reading = Get-Content $path -Raw | ConvertFrom-Json
    $hours = [math]::Round(((Get-Date).ToUniversalTime() - ([datetime]$reading.measuredAt).ToUniversalTime()).TotalHours, 1)
    $windows = ($reading.windows | ForEach-Object { "$($_.label) $($_.usedPercent)%" }) -join ', '
    $reset = @($reading.windows | Where-Object { $_.resetsAt -and ([datetime]$_.resetsAt).ToUniversalTime() -lt (Get-Date).ToUniversalTime() })
    $flag = if ($reset.Count) { "  window reset ($(($reset | ForEach-Object { $_.label }) -join ', ')): reading no longer applies" } else { '' }
    Write-Host ("  {0,-13} {1}  ({2} h old){3}" -f $name, $windows, $hours, $flag)
  } catch {
    Write-Host ("  {0,-13} unreadable: {1}" -f $name, $_.Exception.Message)
  }
}
