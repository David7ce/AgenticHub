#!/bin/sh
# Runs INSIDE a Docker Sandboxes VM (Debian, user `agent` with sudo) before
# `sbx template save`. Adds runtimes from official binaries (no npm installs)
# and removes session leftovers. Sign-in files are kept on purpose.
set -eu

ARCH=linux-x64
NODE_MAJOR="${NODE_MAJOR:-24}"

# The sandbox may run its own apt-get right after it starts: wait for its locks.
# DPkg::Lock::Timeout covers only dpkg's locks; `apt-get update` fails at once on
# /var/lib/apt/lists/lock (seen 7 Dec: "held by process 261"), so that case is
# retried every 10 s for up to 5 min.
apt_get() {
  tries=0
  while :; do
    rc=0
    out=$(sudo apt-get -o DPkg::Lock::Timeout=300 "$@" 2>&1) || rc=$?
    printf '%s\n' "$out"
    [ "$rc" -eq 0 ] && return 0
    case "$out" in
      *"Could not get lock"*)
        tries=$((tries + 1))
        [ "$tries" -ge 30 ] && return "$rc"
        echo "apt lock busy, retry $tries/30 in 10 s"
        sleep 10
        ;;
      *) return "$rc" ;;
    esac
  done
}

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
  apt_get update -qq && apt_get install -y -qq python3 >/dev/null
  echo "python3 installed: $(command -v python3)"
fi

if [ "${TOOLCHAIN:-}" = android ]; then
  # JDK and system libraries from Debian's signed apt repository; the Android
  # SDK from Google's repository, each zip checked against the SHA-1 that the
  # repository index lists (the only checksum Google publishes). The SDK is
  # installed under the agent's home directory, so it needs no sudo.
  ANDROID_PLATFORM="${ANDROID_PLATFORM:-36}"
  # Space-separated. AGP 8.13 builds with 35.0.0 and installs it itself if missing.
  ANDROID_BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-36.0.0 35.0.0}"
  SDK="$HOME/android-sdk"
  echo "== jdk 21 (apt)"
  apt_get update -qq
  apt_get install -y -qq openjdk-21-jdk-headless unzip libgl1 >/dev/null
  java -version 2>&1 | head -1

  echo "== android sdk (platform $ANDROID_PLATFORM, build-tools $ANDROID_BUILD_TOOLS)"
  if [ -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
    echo "cmdline-tools already present"
  else
    tmp=$(mktemp -d)
    curl -fsSL https://dl.google.com/android/repository/repository2-3.xml -o "$tmp/repo.xml"
    # Newest stable cmdline-tools archive for Linux: "<sha1> <file name>".
    python3 - "$tmp/repo.xml" > "$tmp/pick" <<'PY'
import sys, xml.etree.ElementTree as ET
root = ET.parse(sys.argv[1]).getroot()
best = None
for pkg in root.iter():
    if not pkg.tag.endswith('remotePackage') or not pkg.get('path', '').startswith('cmdline-tools;'):
        continue
    if 'alpha' in pkg.get('path') or 'beta' in pkg.get('path'):
        continue
    channel = pkg.find('channelRef')
    if channel is not None and channel.get('ref') != 'channel-0':
        continue
    rev = pkg.find('revision')
    version = tuple(int(rev.findtext(k) or 0) for k in ('major', 'minor', 'micro'))
    for archive in pkg.iter('archive'):
        if archive.findtext('host-os') == 'linux':
            url = archive.find('complete/url').text
            sha1 = archive.find('complete/checksum').text
            if best is None or version > best[0]:
                best = (version, sha1, url)
if best is None:
    sys.exit('no linux cmdline-tools in the repository index')
print(best[1], best[2])
PY
    read -r sha1 file < "$tmp/pick"
    curl -fsSL "https://dl.google.com/android/repository/$file" -o "$tmp/$file"
    echo "$sha1  $tmp/$file" | sha1sum -c -
    mkdir -p "$SDK/cmdline-tools"
    unzip -q "$tmp/$file" -d "$tmp/unzipped"
    rm -rf "$SDK/cmdline-tools/latest"
    mv "$tmp/unzipped/cmdline-tools" "$SDK/cmdline-tools/latest"
    rm -rf "$tmp"
  fi
  # sdkmanager verifies each package it downloads against the repository index.
  yes 2>/dev/null | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --licenses >/dev/null || true
  set -- "platform-tools" "platforms;android-$ANDROID_PLATFORM"
  for tools in $ANDROID_BUILD_TOOLS; do set -- "$@" "build-tools;$tools"; done
  "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" "$@" | tail -1
  # sbx sources this file in every shell, including the agent's own.
  sudo sh -c "cat > /etc/sandbox-persistent.d-android.sh" <<EOF
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export ANDROID_HOME=$SDK
export ANDROID_SDK_ROOT=$SDK
EOF
  # Java does not read the system PEM bundle: it needs its own keystore, which
  # must hold the sandbox's HTTPS proxy CA. That CA differs in every sandbox,
  # so the image ships without the keystore and the first shell of each sandbox
  # builds it (update-ca-certificates and its jks-keystore hook, about 1 s).
  sudo sh -c "cat >> /etc/sandbox-persistent.d-android.sh" <<'EOF'
if [ ! -s /etc/ssl/certs/java/cacerts ] && mkdir /tmp/.java-cacerts.lock 2>/dev/null; then
  sudo -n update-ca-certificates -f >/dev/null 2>&1 || true
  rmdir /tmp/.java-cacerts.lock
fi
EOF
  sudo touch /etc/sandbox-persistent.sh
  grep -q sandbox-persistent.d-android /etc/sandbox-persistent.sh ||
    echo '. /etc/sandbox-persistent.d-android.sh' | sudo tee -a /etc/sandbox-persistent.sh >/dev/null
  # Built here with this sandbox's proxy CA, so it must not go into the image.
  sudo rm -f /etc/ssl/certs/java/cacerts
fi

for version in ${GRADLE_VERSIONS:-}; do
  # Pre-fills the Gradle wrapper cache, at the path the wrapper itself computes
  # (base-36 MD5 of the distribution URL), checked against gradle.org's SHA-256.
  echo "== gradle $version (wrapper cache)"
  name="gradle-$version-bin"
  url="https://services.gradle.org/distributions/$name.zip"
  hash=$(python3 -c 'import hashlib,sys
n=int.from_bytes(hashlib.md5(sys.argv[1].encode()).digest(),"big"); s=""
while n: n,r=divmod(n,36); s="0123456789abcdefghijklmnopqrstuvwxyz"[r]+s
print(s or "0")' "$url")
  dir="$HOME/.gradle/wrapper/dists/$name/$hash"
  if [ -f "$dir/$name.zip.ok" ]; then echo "already present"; continue; fi
  mkdir -p "$dir"
  curl -fsSL "$url" -o "$dir/$name.zip"
  echo "$(curl -fsSL "$url.sha256")  $dir/$name.zip" | sha256sum -c -
  unzip -q "$dir/$name.zip" -d "$dir"
  rm "$dir/$name.zip"
  touch "$dir/$name.zip.ok"
done

echo "== cleanup (sessions and history; sign-in kept)"
# Claude keeps its sign-in in ~/.claude/.credentials.json; OpenCode 2.x keeps
# sign-in AND sessions in ~/.local/share/opencode/opencode.db, so that file stays.
rm -rf "$HOME/.claude/projects" "$HOME/.claude/todos" "$HOME/.claude/shell-snapshots" \
       "$HOME/.claude/sessions" "$HOME/.claude/session-env" "$HOME/.claude/history.jsonl" \
       "$HOME/.local/share/opencode/log" \
       "$HOME/.gradle/caches" "$HOME/.gradle/daemon" "$HOME/.kotlin" \
       "$HOME/.bash_history" "$HOME/.python_history" 2>/dev/null || true
sudo apt-get clean >/dev/null 2>&1 || true

echo "== versions"
for t in claude opencode codex node python3 git; do
  if command -v "$t" >/dev/null 2>&1; then printf '%s: %s\n' "$t" "$("$t" --version 2>&1 | head -1)"; fi
done
echo "== done"
