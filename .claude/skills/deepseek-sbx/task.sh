#!/bin/sh
# One delegated task inside the sbx VM: send the committed files, run DeepSeek,
# bring back a patch and empty the exchange folder. It never applies the patch.
#
#   sh task.sh "Goal: ... Done when: ... Report back: ..."
#
# Run it from the repository. SBX_BOX and SBX_VM override the folder and the VM.
# Exit 0: patch ready to read. 3: the patch touches protected files.
set -eu

task=${1:?usage: task.sh "task text"}
box=${SBX_BOX:-$HOME/Workspaces/sbx-trial}
vm=${SBX_VM:-deepseek-trial}
skill=$(cd "$(dirname "$0")" && pwd)
repo=$(git rev-parse --show-toplevel)
gitdir=$(git -C "$repo" rev-parse --absolute-git-dir)

# On Windows the VM mounts C: at /c, but Git Bash would turn that into C:/ on
# the way to sbx.
guest=$box
if command -v cygpath >/dev/null; then guest=$(cygpath -u "$box"); fi
vmx() { MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' sbx exec "$@"; }

mkdir -p "$box"
if [ -n "$(ls -A "$box")" ]; then
  echo "task.sh: $box is not empty; another task or a leftover. Look before deleting it." >&2
  exit 1
fi
# On Windows a running VM remembers names the host has since deleted, and cannot
# create them again. Stop it; the next `sbx exec` starts it.
if command -v cygpath >/dev/null; then sbx stop "$vm" >/dev/null; fi
# From here on the folder holds only what this run puts there.
out=$(mktemp -d)
# A path that PowerShell and editors can open too, not only Git Bash.
if command -v cygpath >/dev/null; then out=$(cygpath -m "$out"); fi
trap 'chmod -R u+w "$box"; find "$box" -mindepth 1 -delete' EXIT

# The host's git on the exchange folder. Hooks stay off: with a relative
# core.hooksPath, git would run the ones the VM wrote there.
g() {
  GIT_INDEX_FILE="$out/index" git -c core.hooksPath=/dev/null -c core.fsmonitor=false \
    -c core.autocrlf=false -c core.eol=lf \
    --git-dir="$gitdir" --work-tree="$box" "$@"
}

# Not `git archive`: its export-ignore and export-subst rules would show up
# in the patch as changes nobody made.
g read-tree HEAD
g checkout-index -a --prefix="$box/"
vmx "$vm" sh -c 'cd "$1" && git init -q && git add -A &&
  git -c user.name=sbx -c user.email=sbx@invalid commit -qm base' _ "$guest"

status=0
vmx -e OPENCODE_CONFIG_CONTENT="$(cat "$skill/permissions.json")" "$vm" \
  sh -c 'cd "$1" && opencode run --standalone --agent delegado-sbx \
    -m opencode-go/deepseek-v4.1-flash "$2" </dev/null' _ "$guest" "$task" || status=$?
[ "$status" -eq 0 ] || echo "task.sh: the run failed ($status); the patch may be partial." >&2

g read-tree HEAD
g add -A
# Where git ignores the executable bit (Windows), new files lose it; ask the VM.
if [ "$(git -C "$repo" config --bool core.filemode)" = false ]; then
  g diff --cached --name-only --diff-filter=A --no-renames -z HEAD > "$out/added"
  if [ -s "$out/added" ]; then
    MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' xargs -0 sbx exec "$vm" sh -c \
      'cd "$1" && shift && for f; do if [ -x "$f" ]; then printf "%s\0" "$f"; fi; done' _ "$guest" \
      < "$out/added" > "$out/executable"
    g update-index --chmod=+x -z --stdin < "$out/executable"
  fi
fi
g diff --cached --binary --no-renames HEAD > "$out/task.patch"

if [ ! -s "$out/task.patch" ]; then
  echo "No changes."
  exit "$status"
fi
echo "Patch: $out/task.patch"
g diff --cached --stat --no-renames HEAD

# These run code or widen permissions on the host.
protected=$(g diff --cached --name-only --no-renames -z HEAD | tr '\0' '\n' |
  grep -iE '(^|/)(\.githooks|\.vscode|\.claude|\.opencode)/|(^|/)(\.mcp\.json|opencode\.json[^/]*)$' || true)
if [ -n "$protected" ]; then
  printf '\nDO NOT APPLY unless the task asked for these files:\n%s\n' "$protected" >&2
  exit 3
fi
printf '\nRead all of it, then: git -C "%s" apply "%s"\n' "$repo" "$out/task.patch"
exit "$status"
