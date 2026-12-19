#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_NAME="pantheon-lutris"
PLUGIN_DEST="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
DAEMON_PY="${SRC_DIR}/sidecars/daemon/main.py"
CFG_JSON="${SRC_DIR}/config.json"

set_cfg() {
  local key="$1" val="$2"
  python3 - "$CFG_JSON" "$key" "$val" <<'PY'
import json, sys
path, key, raw = sys.argv[1], sys.argv[2], sys.argv[3]
cfg = json.loads(open(path, encoding="utf-8").read())
if raw in ("true", "false"):
    cfg[key] = (raw == "true")
else:
    cfg[key] = raw
open(path, "w", encoding="utf-8").write(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n")
print(f"Updated {key} = {cfg[key]!r}")
PY
}

cmd="${1:-install}"
case "$cmd" in
  install|--install)
    mkdir -p "$(dirname "$PLUGIN_DEST")"
    ln -sfn "$SRC_DIR" "$PLUGIN_DEST"
    chmod +x "$DAEMON_PY" "${SRC_DIR}/install.sh"
    echo "Installed symlink: ${PLUGIN_DEST} -> ${SRC_DIR}"
    python3 "$DAEMON_PY" --once || true
    ;;
  uninstall|--uninstall)
    python3 "$DAEMON_PY" --remove || true
    if [[ -L "$PLUGIN_DEST" || -d "$PLUGIN_DEST" ]]; then
      rm -rf "$PLUGIN_DEST"
      echo "Removed ${PLUGIN_DEST}"
    fi
    ;;
  enable|--enable)
    set_cfg enabled true
    python3 "$DAEMON_PY" --once || true
    ;;
  disable|--disable)
    set_cfg enabled false
    python3 "$DAEMON_PY" --remove || true
    ;;
  dark|--dark)
    set_cfg mode dark
    python3 "$DAEMON_PY" --once || true
    ;;
  light|--light)
    set_cfg mode light
    python3 "$DAEMON_PY" --once || true
    ;;
  auto|--auto)
    set_cfg mode auto
    python3 "$DAEMON_PY" --once || true
    ;;
  steel|--steel)
    set_cfg accent steel
    python3 "$DAEMON_PY" --once || true
    ;;
  blueberry|--blueberry)
    set_cfg accent blueberry
    python3 "$DAEMON_PY" --once || true
    ;;
  zh-on|--zh-on)
    set_cfg zhCN true
    python3 "$DAEMON_PY" --once || true
    ;;
  zh-off|--zh-off)
    set_cfg zhCN false
    python3 "$DAEMON_PY" --once || true
    ;;
  reload|--reload|once|--once)
    python3 "$DAEMON_PY" --once
    ;;
  remove|--remove)
    python3 "$DAEMON_PY" --remove
    ;;
  status|--status)
    python3 "$DAEMON_PY" --status
    ;;
  *)
    echo "Usage: $0 [install|uninstall|enable|disable|dark|light|auto|steel|blueberry|reload|remove|status]"
    exit 1
    ;;
esac
