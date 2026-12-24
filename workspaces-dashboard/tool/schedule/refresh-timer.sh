#!/bin/sh
# Linux counterpart of refresh-task.ps1: a systemd user timer that runs
# `cli.mjs refresh` every hour. Usage: refresh-timer.sh install | uninstall
set -eu

units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
name=workspaces-refresh
tool=$(cd "$(dirname "$0")/.." && pwd)

case "${1:-}" in
  install)
    node=$(command -v node)
    mkdir -p "$units"
    cat > "$units/$name.service" <<UNIT
[Unit]
Description=Refresh the Workspaces Dashboard

[Service]
Type=oneshot
ExecStart="$node" "$tool/cli.mjs" refresh
TimeoutStartSec=10min
UNIT
    cat > "$units/$name.timer" <<UNIT
[Unit]
Description=Hourly refresh of the Workspaces Dashboard

[Timer]
OnStartupSec=2min
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
UNIT
    systemctl --user daemon-reload
    systemctl --user enable --now "$name.timer"
    echo "installed $name.timer (hourly); log: journalctl --user -u $name"
    ;;
  uninstall)
    systemctl --user disable --now "$name.timer"
    rm -f "$units/$name.service" "$units/$name.timer"
    systemctl --user daemon-reload
    echo "removed $name.timer"
    ;;
  *)
    echo "usage: $0 install | uninstall" >&2
    exit 2
    ;;
esac
