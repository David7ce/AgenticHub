<#
.SYNOPSIS
  Rebuilds the local sbx template for one agent from its source sandbox
  (sbx-claude or sbx-opencode), which holds the owner's sign-in.

.DESCRIPTION
  Copies provision.sh into the source sandbox, runs it (Node from the official
  tarball, python3, cleanup of sessions and history; -Update also runs the
  agent's own updater; -Toolchain android adds JDK 21 and the Android SDK;
  -Gradle pre-fills the wrapper cache), stops the sandbox and saves it as
  agentichub/<agent>:<yyyyMMdd>. The template contains a credential: it stays in
  the local image store. Never push it or use it with --cloud.

.EXAMPLE
  pwsh -NoProfile -File template.ps1 -Agent claude
  pwsh -NoProfile -File template.ps1 -Agent opencode -Update
  pwsh -NoProfile -File template.ps1 -Agent opencode -Toolchain android -Gradle 8.14.3
#>
param(
  [Parameter(Mandatory)][ValidateSet('claude', 'opencode')][string]$Agent,
  [switch]$Update,
  [ValidateSet('android')][string]$Toolchain,
  [ValidatePattern('^\d+(\.\d+){1,2}$')][string[]]$Gradle = @()
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Sbx = Join-Path $env:LOCALAPPDATA 'DockerSandboxes\bin\sbx.exe'
$Source = "sbx-$Agent"
$Provision = Join-Path $PSScriptRoot 'provision.sh'

function Invoke-Sbx {
  # sbx writes progress to stderr; fail on a non-zero exit, not on stderr text.
  $out = @(& $Sbx --no-input @args 2>&1 | ForEach-Object { "$_" })
  if ($LASTEXITCODE -ne 0) { throw "sbx $($args -join ' ') failed ($LASTEXITCODE): $($out -join ' | ')" }
  $out
}

$list = Invoke-Sbx ls
if (-not ($list | Select-String -Pattern "^$Source\s")) {
  throw "source sandbox $Source not found. Create it and sign in first: see tools/sbx/README.md"
}

Invoke-Sbx cp $Provision "${Source}:/tmp/provision.sh" | Out-Null
$envPrefix = ''
if ($Update) { $envPrefix += 'UPDATE_AGENTS=1 ' }
if ($Toolchain) { $envPrefix += "TOOLCHAIN=$Toolchain " }
if ($Gradle.Count) { $envPrefix += "GRADLE_VERSIONS='$($Gradle -join ' ')' " }
Invoke-Sbx exec $Source sh -c "${envPrefix}sh /tmp/provision.sh" | Where-Object { $_ -notmatch 'started$' }

# template save prompts while the sandbox runs; a stopped sandbox saves without asking.
Invoke-Sbx stop $Source | Out-Null
$tag = "agentichub/${Agent}:$(Get-Date -Format 'yyyyMMdd-HHmm')"
Invoke-Sbx template save $Source $tag | Select-Object -Last 1
Write-Output "template: $tag"
