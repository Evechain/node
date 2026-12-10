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
APP_URL="${EVECHAIN_CODESPACES_APP_URL:-https://node.evechain.org}"

mkdir -p "$STATE_DIR" "$CONFIG_DIR"
chmod 0700 "$STATE_DIR" "$CONFIG_DIR"

log() {
  printf '[Evechain deployment supervisor] %s\n' "$*" >> "$LOG_FILE"
}

if [ -s "$PID_FILE" ]; then
  EXISTING_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ "$EXISTING_PID" =~ ^[0-9]+$ ]] &&
     kill -0 "$EXISTING_PID" 2>/dev/null &&
     [ -r "/proc/$EXISTING_PID/cmdline" ] &&
     tr '\0' ' ' < "/proc/$EXISTING_PID/cmdline" | grep -Fq 'start-codespaces-agent-supervisor.sh'; then
    exit 0
  fi
fi

printf '%s\n' "$$" > "$PID_FILE"
cleanup() {
  rm -f "$PID_FILE"
}
trap cleanup EXIT INT TERM

send_heartbeat() {
  local state="$1"
  local message="$2"
  [ -n "${CODESPACE_NAME:-}" ] || return 0
  local diagnostic_output=""
  if [ "$state" = "agent_restarting" ]; then
    diagnostic_output="$(tail -c 8000 "$LOG_FILE" 2>/dev/null || true)"
  fi
  EVECHAIN_SUPERVISOR_STATE="$state" EVECHAIN_SUPERVISOR_MESSAGE="$message" \
    EVECHAIN_SUPERVISOR_DIAGNOSTIC="$diagnostic_output" \
    EVECHAIN_SUPERVISOR_APP_URL="$APP_URL" node --input-type=module -e '
      const payload = {
        action: "supervisor",
        codespaceName: process.env.CODESPACE_NAME,
        state: process.env.EVECHAIN_SUPERVISOR_STATE,
        message: process.env.EVECHAIN_SUPERVISOR_MESSAGE,
        ...(process.env.EVECHAIN_SUPERVISOR_DIAGNOSTIC
          ? { diagnosticOutput: process.env.EVECHAIN_SUPERVISOR_DIAGNOSTIC }
          : {})
      };
      try {
        const response = await fetch(
          process.env.EVECHAIN_SUPERVISOR_APP_URL + "/api/providers/github-codespaces/agent",
          {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(8000)
          }
        );
        if (!response.ok) process.stderr.write("Supervisor heartbeat HTTP " + response.status + "\n");
      } catch (error) {
        process.stderr.write("Supervisor heartbeat failed: " + String(error?.message || error).slice(0,160) + "\n");
      }
    ' >> "$LOG_FILE" 2>&1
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
    send_heartbeat waiting_config "The supervisor is running and waiting for secure Evechain runtime settings."
    sleep 5
    continue
  fi

  if ! command -v node >/dev/null 2>&1; then
    send_heartbeat runtime_missing "The supervisor is running, but Node.js is not available yet."
    sleep 5
    continue
  fi

  NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || printf '0')"
  if [ "$NODE_MAJOR" -lt 22 ]; then
    send_heartbeat runtime_missing "The supervisor is waiting for Node.js 22 or later."
    sleep 5
    continue
  fi

  send_heartbeat agent_starting "Secure runtime settings are present. Starting the outbound Evechain deployment agent."
  log "Starting the outbound Codespaces deployment agent."
  EVECHAIN_NODE_DATA_DIR="$DATA_DIR" node "$AGENT_SCRIPT" >> "$LOG_FILE" 2>&1 &
  AGENT_PID="$!"

  while kill -0 "$AGENT_PID" 2>/dev/null; do
    send_heartbeat agent_running "The outbound Evechain deployment agent process is running."
    sleep 15
  done

  wait "$AGENT_PID"
  EXIT_CODE="$?"
  send_heartbeat agent_restarting "The deployment agent exited with code $EXIT_CODE. The supervisor is restarting it."
  log "Deployment agent exited with code $EXIT_CODE. Restarting in five seconds."
  sleep 5
done
