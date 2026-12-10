#!/usr/bin/env bash
set -u
umask 077

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONFIG_DIR="$HOME/.config/evechain-node"
STATE_DIR="$HOME/.local/state/evechain-node"
DATA_DIR="$HOME/.local/share/evechain-node/data"
AGENT_ENV="$CONFIG_DIR/agent.env"
PID_FILE="$STATE_DIR/deployment-agent-supervisor.pid"
LOG_FILE="$STATE_DIR/deployment-agent-supervisor.log"
AGENT_SCRIPT="$SCRIPT_DIR/codespaces-agent.mjs"

mkdir -p "$STATE_DIR" "$CONFIG_DIR"
chmod 0700 "$STATE_DIR" "$CONFIG_DIR"

if [ -s "$PID_FILE" ]; then
  EXISTING_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ "$EXISTING_PID" =~ ^[0-9]+$ ]] && kill -0 "$EXISTING_PID" 2>/dev/null; then
    exit 0
  fi
fi

printf '%s\n' "$$" > "$PID_FILE"
cleanup() {
  rm -f "$PID_FILE"
}
trap cleanup EXIT INT TERM

log() {
  printf '[Evechain deployment supervisor] %s\n' "$*" >> "$LOG_FILE"
}

log "Supervisor started for $WORKSPACE_ROOT."

while true; do
  CODESPACE_NAME="$(printenv CODESPACE_NAME || true)"
  if [ -z "$CODESPACE_NAME" ]; then
    log "Codespaces identity is not available in this lifecycle context yet; retrying."
    sleep 5
    continue
  fi

  if [ ! -s "$AGENT_ENV" ]; then
    log "Waiting for secure Evechain runtime settings before polling the queue."
    sleep 5
    continue
  fi

  if ! command -v node >/dev/null 2>&1; then
    log "Node.js is not available yet; retrying."
    sleep 5
    continue
  fi

  NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || printf '0')"
  if [ "$NODE_MAJOR" -lt 22 ]; then
    log "Node.js 22 or later is required; waiting for the runtime setup."
    sleep 5
    continue
  fi

  log "Starting the outbound Codespaces deployment agent."
  EVECHAIN_NODE_DATA_DIR="$DATA_DIR" node "$AGENT_SCRIPT" >> "$LOG_FILE" 2>&1
  EXIT_CODE=$?
  log "Deployment agent exited with code $EXIT_CODE. Restarting in five seconds."
  sleep 5
done
