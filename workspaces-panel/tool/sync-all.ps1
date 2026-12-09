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
