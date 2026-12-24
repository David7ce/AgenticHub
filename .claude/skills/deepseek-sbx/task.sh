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

mkdir -p "$box"
if [ -n "$(ls -A "$box")" ]; then
  echo "task.sh: $box is not empty; another task or a leftover. Look before deleting it." >&2
  exit 1
fi
# From here on the folder holds only what this run puts there.
out=$(mktemp -d)
trap 'chmod -R u+w "$box"; find "$box" -mindepth 1 -delete' EXIT

# The host's git on the exchange folder. Hooks stay off: with a relative
# core.hooksPath, git would run the ones the VM wrote there.
g() {
  GIT_INDEX_FILE="$out/index" git -c core.hooksPath=/dev/null -c core.fsmonitor=false \
    --git-dir="$gitdir" --work-tree="$box" "$@"
}

# Not `git archive`: its export-ignore and export-subst rules would show up
# in the patch as changes nobody made.
g read-tree HEAD
g checkout-index -a --prefix="$box/"
sbx exec "$vm" sh -c 'cd "$1" && git init -q && git add -A &&
  git -c user.name=sbx -c user.email=sbx@invalid commit -qm base' _ "$box"

status=0
sbx exec -e OPENCODE_CONFIG_CONTENT="$(cat "$skill/permissions.json")" "$vm" \
  sh -c 'cd "$1" && opencode run --standalone --agent delegado-sbx \
    -m opencode-go/deepseek-v4.1-flash "$2" </dev/null' _ "$box" "$task" || status=$?
[ "$status" -eq 0 ] || echo "task.sh: the run failed ($status); the patch may be partial." >&2

g read-tree HEAD
g add -A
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
