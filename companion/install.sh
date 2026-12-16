#!/usr/bin/env sh
# WebIDE Local SSH Companion Bootstrapper (macOS / Linux)
# Auto-detects Node.js >= 18: downloads ~28 KB companion.mjs when available,
# otherwise downloads the standalone zero-dependency native binary.
set -eu

ORIGIN="%ORIGIN%"
ALLOW_ORIGIN="%ALLOW_ORIGIN%"
MODE="%COMP_MODE%"
TOOL="%COMP_TOOL%"
case "$ALLOW_ORIGIN" in "%ALLOW_ORIGIN%"|"") ALLOW_ORIGIN="$ORIGIN" ;; esac
case "$MODE" in sys|ssh) ;; *) MODE="ssh" ;; esac
case "$TOOL" in *[!a-z0-9-]*|"") TOOL="ssh" ;; esac
BIN_BASE="${WEBCODER_BIN_BASE:-https://github.com/joinnymike-gif/webCoder/releases/latest/download}"
DIR="${HOME}/.webcoder"
mkdir -p "$DIR"

stop_old_companion() {
  stopped=0
  if [ -f "${DIR}/companion.pid" ]; then
    old_pid="$(cat "${DIR}/companion.pid" 2>/dev/null || true)"
    case "$old_pid" in
      ''|*[!0-9]*) ;;
      *) if kill -0 "$old_pid" 2>/dev/null; then kill "$old_pid" 2>/dev/null || true; stopped=1; fi ;;
    esac
    rm -f "${DIR}/companion.pid"
  fi
  if command -v pkill >/dev/null 2>&1; then
    pkill -f "${DIR}/companion.mjs" 2>/dev/null && stopped=1 || true
    pkill -f "${DIR}/webide-ssh-bridge" 2>/dev/null && stopped=1 || true
  fi
  [ "$stopped" -eq 1 ] && sleep 1 || true
}

have_node18() {
  command -v node >/dev/null 2>&1 || return 1
  maj="$(node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || echo 0)"
  [ "$maj" -ge 18 ] 2>/dev/null
}

fetch_file() {
  url="$1"; dst="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$dst"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dst" "$url"
  else
    echo "Error: curl or wget is required." >&2
    exit 1
  fi
}

stop_old_companion

if have_node18; then
  echo "[WebIDE] Node.js >= 18 detected — downloading lightweight companion.mjs (~28 KB)..."
  fetch_file "${ORIGIN}/companion/companion.mjs" "${DIR}/companion.mjs"
  if [ "$MODE" = "sys" ]; then
    exec node "${DIR}/companion.mjs" --enable-sys-tools --tool "$TOOL" --origins "$ALLOW_ORIGIN" --webide "$ORIGIN" --open
  else
    exec node "${DIR}/companion.mjs" --enable-ssh --origins "$ALLOW_ORIGIN" --webide "$ORIGIN" --open
  fi
else
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  arch="$(uname -m)"
  case "$os" in
    darwin) goos="darwin" ;;
    linux) goos="linux" ;;
    *) echo "Unsupported OS: $os" >&2; exit 1 ;;
  esac
  case "$arch" in
    arm64|aarch64) goarch="arm64" ;;
    x86_64|amd64) goarch="amd64" ;;
    *) echo "Unsupported arch: $arch" >&2; exit 1 ;;
  esac
  bin_name="webide-ssh-bridge-${goos}-${goarch}"
  dst="${DIR}/webide-ssh-bridge"
  echo "[WebIDE] Node.js not found — downloading standalone ${bin_name}..."
  fetch_file "${BIN_BASE}/${bin_name}" "$dst"
  chmod +x "$dst"
  if [ "$MODE" = "sys" ]; then
    exec "$dst" --enable-sys-tools --tool "$TOOL" --origins "$ALLOW_ORIGIN" --webide "$ORIGIN" --open
  else
    exec "$dst" --origins "$ALLOW_ORIGIN" --webide "$ORIGIN" --open
  fi
fi
