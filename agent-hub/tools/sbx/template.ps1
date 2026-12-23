<#
.SYNOPSIS
  Rebuilds the local sbx template for one agent from its source sandbox
  (sbx-claude or sbx-opencode), which holds the owner's sign-in.

.DESCRIPTION
  Copies provision.sh into the source sandbox, runs it (Node from the official
  tarball, python3, cleanup of sessions and history; -Update also runs the
  agent's own updater; -Toolchain android adds JDK 21 and the Android SDK;
  -Gradle pre-fills the wrapper cache; -WarmRepo runs -WarmTasks once on a
  copy of that repo, in a throwaway sandbox made from the new image, and saves
  that too as <tag>-warm), stops the sandbox and saves it as
  agentichub/<agent>:<yyyyMMdd>. The template contains a credential: it stays in
  the local image store. Never push it or use it with --cloud.

.EXAMPLE
  pwsh -NoProfile -File template.ps1 -Agent claude
  pwsh -NoProfile -File template.ps1 -Agent opencode -Update
  pwsh -NoProfile -File template.ps1 -Agent opencode -Toolchain android -Gradle 8.14.3
  pwsh -NoProfile -File template.ps1 -Agent opencode -Toolchain android -Gradle 8.14.3 `
    -WarmRepo D:\Workspaces\David7ce-user\Eduka\Eduka-music-app `
    -WarmTasks ':app:jvmTest :engine:jvmTest :app:compileDebugKotlinAndroid'
#>
param(
  [Parameter(Mandatory)][ValidateSet('claude', 'opencode')][string]$Agent,
  [switch]$Update,
  [ValidateSet('android')][string]$Toolchain,
  [ValidatePattern('^\d+(\.\d+){1,2}$')][string[]]$Gradle = @(),
  [ValidateScript({ Test-Path (Join-Path $_ 'gradlew') })][string]$WarmRepo,
  [ValidatePattern('^[A-Za-z0-9:._ -]+$')][string]$WarmTasks = 'build',
  [ValidatePattern('^\d+g$')][string]$WarmMemory = '6g'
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
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$tag = "agentichub/${Agent}:$stamp"
Invoke-Sbx template save $Source $tag | Select-Object -Last 1
Write-Output "template: $tag"

if ($WarmRepo) {
  # Fill ~/.gradle with what this repo downloads, so a task's first build
  # compiles instead of downloading. The warm-up runs in a throwaway sandbox
  # made from the image just saved, with room for a full build (the source
  # sandbox has 2 GB), and that sandbox is saved as <stamp>-warm, which sorts
  # after the plain tag, so it lists as the newest. Only the committed files go in
  # (git archive of HEAD, LF line endings); the copy, the Gradle daemons and
  # the Java keystore made with that sandbox's proxy CA are removed first.
  $warmName = "sbx-warm-$Agent"
  $empty = Join-Path ([IO.Path]::GetTempPath()) $warmName
  $tar = Join-Path ([IO.Path]::GetTempPath()) "$warmName.tar"
  New-Item -ItemType Directory -Force $empty | Out-Null
  & git -C $WarmRepo -c core.autocrlf=false archive --format=tar -o $tar HEAD
  if ($LASTEXITCODE -ne 0) { throw "git archive failed for $WarmRepo" }
  try {
    Invoke-Sbx create --name $warmName --cpus 4 --memory $WarmMemory -t $tag --pull never $Agent $empty | Out-Null
    Invoke-Sbx cp $tar "${warmName}:/tmp/warm.tar" | Out-Null
    $script = "set -o pipefail; rm -rf /tmp/warm && mkdir /tmp/warm && tar -xf /tmp/warm.tar -C /tmp/warm && cd /tmp/warm && " +
      "sh gradlew $WarmTasks --no-daemon --console=plain | grep -E '^(BUILD|> Task .*(FAILED|test))|tests? (completed|failed)'; s=`$?; cd /; " +
      "sudo rm -rf /tmp/warm /tmp/warm.tar; rm -rf ~/.gradle/daemon ~/.kotlin; sudo rm -f /etc/ssl/certs/java/cacerts; du -sh ~/.gradle/caches; exit `$s"
    Write-Output "== warm-up ($WarmMemory): $WarmTasks"
    Invoke-Sbx exec $warmName bash -c $script | Where-Object { $_ -notmatch 'started$' }
    Invoke-Sbx stop $warmName | Out-Null
    $warmTag = "agentichub/${Agent}:$stamp-warm"
    Invoke-Sbx template save $warmName $warmTag | Select-Object -Last 1
    Write-Output "template: $warmTag"
  } finally {
    & $Sbx --no-input rm --force $warmName 2>&1 | Out-Null
    Remove-Item -Force $tar -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $empty -ErrorAction SilentlyContinue
  }
}
