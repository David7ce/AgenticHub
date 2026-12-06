#!/bin/sh
# Runs INSIDE a Docker Sandboxes VM (Debian, user `agent` with sudo) before
# `sbx template save`. Adds runtimes from official binaries (no npm installs)
# and removes session leftovers. Sign-in files are kept on purpose.
set -eu

ARCH=linux-x64
NODE_MAJOR="${NODE_MAJOR:-24}"

if [ "${UPDATE_AGENTS:-0}" = 1 ]; then
  echo "== agent updates (native updaters)"
  if command -v claude >/dev/null 2>&1; then claude update 2>&1 | tail -2; fi
  if command -v opencode >/dev/null 2>&1; then opencode upgrade 2>&1 | tail -2; fi
fi

echo "== node"
if command -v node >/dev/null 2>&1 && node --version | grep -q "^v${NODE_MAJOR}\."; then
  echo "node $(node --version) already present"
else
  base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  tmp=$(mktemp -d)
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file=$(grep -o "node-v[0-9.]*-${ARCH}.tar.gz" "$tmp/SHASUMS256.txt" | head -1)
  [ -n "$file" ] || { echo "no $ARCH tarball listed in $base"; exit 1; }
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c -)
  sudo rm -rf /opt/node
  sudo mkdir -p /opt/node
  sudo tar -xzf "$tmp/$file" -C /opt/node --strip-components=1
  for b in node npm npx corepack; do sudo ln -sf "/opt/node/bin/$b" "/usr/local/bin/$b"; done
  rm -rf "$tmp"
  echo "node $(node --version) installed from $file (sha256 verified)"
fi

echo "== python3"
if command -v python3 >/dev/null 2>&1; then
  echo "python3 present: $(command -v python3)"
else
  sudo apt-get update -qq && sudo apt-get install -y -qq python3 >/dev/null
  echo "python3 installed: $(command -v python3)"
fi

echo "== cleanup (sessions and history; sign-in kept)"
# Claude keeps its sign-in in ~/.claude/.credentials.json; OpenCode 2.x keeps
# sign-in AND sessions in ~/.local/share/opencode/opencode.db, so that file stays.
rm -rf "$HOME/.claude/projects" "$HOME/.claude/todos" "$HOME/.claude/shell-snapshots" \
       "$HOME/.claude/sessions" "$HOME/.claude/session-env" "$HOME/.claude/history.jsonl" \
       "$HOME/.local/share/opencode/log" \
       "$HOME/.bash_history" "$HOME/.python_history" 2>/dev/null || true
sudo apt-get clean >/dev/null 2>&1 || true

echo "== versions"
for t in claude opencode codex node python3 git; do
  if command -v "$t" >/dev/null 2>&1; then printf '%s: %s\n' "$t" "$("$t" --version 2>&1 | head -1)"; fi
done
echo "== done"
