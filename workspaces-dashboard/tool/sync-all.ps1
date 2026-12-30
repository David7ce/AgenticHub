#!/usr/bin/env pwsh
# sync-all: pull every clone (fast-forward only), update the copies in Code-library/, refresh GitHub stars, regenerate the panel.
# Then prints the brief (dirty repos, roadmap projects) so the notes can be checked against it.
# Ends with the list of uncommitted or unpushed work in every repository.
# Dirty repos, repos without a remote and repos with unpushed commits are left alone.
# Usage: pwsh workspaces-dashboard/tool/sync-all.ps1 [-DryRun]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$cli = Join-Path $PSScriptRoot 'cli.mjs'
$clones = Join-Path $PSScriptRoot 'clones.mjs'
if ($DryRun) { node $cli sync --dry-run; node $clones --dry-run; exit $LASTEXITCODE }
if (-not $env:GITHUB_TOKEN -and (Get-Command gh -ErrorAction SilentlyContinue)) { $env:GITHUB_TOKEN = (gh auth token) }
node $cli stars   # builds the list sync reads; asks only for stars older than their TTL
node $cli sync
node $clones
node $cli refresh
node (Join-Path $PSScriptRoot '../../agent-hub/hubctl/hubctl.mjs') brief

# What still needs a human: uncommitted or unpushed work in any repository, read from the
# list `refresh` has just rebuilt.
Write-Host ''
Write-Host 'Pending (uncommitted or unpushed):'
$repos = Get-Content (Join-Path $PSScriptRoot '../dist/repos.json') -Raw | ConvertFrom-Json
$localOnly = 0   # no remote and nothing else to do: intentional, so only counted
$pending = foreach ($repo in $repos) {
  $why = @()
  if ($repo.dirty) { $why += "uncommitted $($repo.dirty)" }
  if ($repo.ahead) { $why += "unpushed $($repo.ahead)" }
  if ($repo.otherBranches) { $why += "local-only branches $(@($repo.otherBranches).Count)" }
  if ($repo.stashes) { $why += "stashes $($repo.stashes)" }
  if (-not $repo.remote) { if ($why) { $why += 'no remote' } else { $localOnly++ } }
  elseif (-not $repo.hasUpstream) { $why += 'no upstream' }
  if ($why) { "  {0}  [{1}]" -f $repo.local, ($why -join ', ') }
}
if ($pending) { $pending | ForEach-Object { Write-Host $_ }; Write-Host "  $(@($pending).Count) of $(@($repos).Count) repositories need attention." }
else { Write-Host "  nothing: no uncommitted or unpushed work in $(@($repos).Count) repositories." }
if ($localOnly) { Write-Host "  $localOnly repositories are local only (no remote)." }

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
