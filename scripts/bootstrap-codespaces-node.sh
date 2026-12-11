#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

ACTION=install
if [ "$#" -gt 0 ]; then ACTION="$1"; fi
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BASE_DIR="$HOME/.local/share/evechain-node"
DATA_DIR="$BASE_DIR/data"
CORE_DIR="$BASE_DIR/core"
CONFIG_DIR="$HOME/.config/evechain-node"
STATE_DIR="$HOME/.local/state/evechain-node"
AGENT_ENV="$CONFIG_DIR/agent.env"
TOKEN_FILE="$CONFIG_DIR/setup-token"
AGENT_PID="$STATE_DIR/agent.pid"
WATCHDOG_PID="$STATE_DIR/watchdog.pid"
JOB_AGENT_PID="$STATE_DIR/deployment-agent.pid"
AGENT_LOG="$STATE_DIR/agent.log"
WATCHDOG_LOG="$STATE_DIR/watchdog.log"
JOB_AGENT_LOG="$STATE_DIR/deployment-agent.log"
PORT=8787

log() { printf '[Evechain Codespaces] %s\n' "$*"; }
fail() { log "ERROR: $*" >&2; exit 1; }

report_stage() {
  [ -n "${EVECHAIN_CODESPACES_JOB_ID:-}" ] || return 0
  node "$NODE_SOURCE/scripts/codespaces-agent.mjs" update \
    "$EVECHAIN_CODESPACES_JOB_ID" "$1" "$2" "$3" || true
}

require_codespaces() {
  CODESPACE_NAME="$(printenv CODESPACE_NAME || true)"
  [ -n "$CODESPACE_NAME" ] || fail "Run this command inside a GitHub Codespace."
  [[ "$CODESPACE_NAME" =~ ^[A-Za-z0-9-]{6,80}$ ]] || fail "Invalid Codespace name."
  DOMAIN="$(printenv GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || true)"
  [ -n "$DOMAIN" ] || DOMAIN=app.github.dev
  [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]{3,160}$ ]] || fail "Invalid forwarded-port domain."
  AGENT_URL="https://$CODESPACE_NAME-$PORT.$DOMAIN"
}

resolve_source() {
  if [ -f "$WORKSPACE_ROOT/server.mjs" ] && [ -f "$WORKSPACE_ROOT/scripts/build-core.mjs" ]; then
    NODE_SOURCE="$WORKSPACE_ROOT"
  else
    NODE_SOURCE="$BASE_DIR/source"
    if [ ! -f "$NODE_SOURCE/server.mjs" ]; then
      mkdir -p "$BASE_DIR"
      git clone --depth 1 https://github.com/Evechain/node.git "$NODE_SOURCE"
    fi
  fi
}

install_tools() {
  if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]; then
    command -v sudo >/dev/null 2>&1 || fail "Node.js 22+ and sudo are required."
    sudo apt-get update -y
    sudo apt-get install -y ca-certificates curl gnupg
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable
  fi
  [ ! -f "$HOME/.cargo/env" ] || source "$HOME/.cargo/env"
  command -v cargo >/dev/null 2>&1 || fail "Rust/Cargo installation failed."
  command -v sudo >/dev/null 2>&1 || fail "sudo is required for native Core build dependencies."
  sudo apt-get update -y
  sudo apt-get install -y --no-install-recommends build-essential pkg-config libssl-dev libclang-dev cmake protobuf-compiler git curl ca-certificates
  rustup component add rustfmt >/dev/null
}

build_core() {
  mkdir -p "$BASE_DIR"
  if [ ! -d "$CORE_DIR/.git" ]; then
    git clone --depth 1 --branch main https://github.com/Evechain/core.git "$CORE_DIR"
  fi
  TRUSTED_CORE_PIN="8ecbb32628cb4b69abbff043da7a252e528210e5"
  CORE_PIN="$(printenv EVECHAIN_CORE_COMMIT || printf '%s' "$TRUSTED_CORE_PIN")"
  [[ "$CORE_PIN" =~ ^[a-f0-9]{40}$ ]] || fail "EVECHAIN_CORE_COMMIT must be a full commit SHA."
  [ "$CORE_PIN" = "$TRUSTED_CORE_PIN" ] || fail "This Beta Node Agent requires the Core commit that enforces quorum-signed NetworkManifest startup: $TRUSTED_CORE_PIN."
  git -C "$CORE_DIR" fetch --depth 1 origin "$CORE_PIN"
  git -C "$CORE_DIR" checkout --detach "$CORE_PIN"
  REVISION="$(git -C "$CORE_DIR" rev-parse HEAD)"
  PROOF="$(node -e 'try { process.stdout.write(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).commit || "") } catch {}' "$CORE_DIR/target/release/evechain-node.build.json")"
  if [ ! -x "$CORE_DIR/target/release/evechain-node" ] || [ "$PROOF" != "$REVISION" ]; then
    log "Building Evechain Core release binary at $REVISION. This may take time on a small Codespace."
    export PATH="$HOME/.cargo/bin:$PATH"
    export CARGO_BUILD_JOBS="$(printenv EVECHAIN_CARGO_BUILD_JOBS || printf '1')"
    EVECHAIN_CORE_PATH="$CORE_DIR" node "$NODE_SOURCE/scripts/build-core.mjs"
  else
    log "Reusing the verified Core build at $REVISION."
  fi
}

prepare_agent_runtime() {
  command -v node >/dev/null 2>&1 || fail "Node.js is missing. Rebuild this workspace with the Evechain Dev Container image."
  NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
  [ "$NODE_MAJOR" -ge 22 ] || fail "Node.js 22 or later is required. Rebuild this workspace with the Evechain Dev Container image."
  command -v git >/dev/null 2>&1 || fail "Git is required by the Evechain Codespaces runtime."
  command -v curl >/dev/null 2>&1 || fail "curl is required by the Evechain Codespaces runtime."
}

write_agent_env() {
  require_codespaces
  mkdir -p "$CONFIG_DIR" "$STATE_DIR" "$DATA_DIR"
  chmod 0700 "$CONFIG_DIR" "$STATE_DIR" "$DATA_DIR"
  SETUP_TOKEN=""
  if [ ! -f "$DATA_DIR/admin.json" ]; then
    if [ ! -s "$TOKEN_FILE" ]; then
      node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))' > "$TOKEN_FILE"
      chmod 0600 "$TOKEN_FILE"
    fi
    SETUP_TOKEN="$(cat "$TOKEN_FILE")"
  else
    rm -f "$TOKEN_FILE"
  fi

  TMP="$AGENT_ENV.tmp"
  : > "$TMP"
  chmod 0600 "$TMP"
  printf 'EVECHAIN_NODE_SETUP_TOKEN=%q\n' "$SETUP_TOKEN" >> "$TMP"
  printf 'EVECHAIN_NODE_DASHBOARD_PUBLIC_URL=%q\n' "$AGENT_URL" >> "$TMP"
  printf 'EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE=true\n' >> "$TMP"
  ORIGINS="$(printenv EVECHAIN_NODE_ALLOWED_ORIGINS || printf 'https://node.evechain.org')"
  printf 'EVECHAIN_NODE_ALLOWED_ORIGINS=%q\n' "$ORIGINS" >> "$TMP"
  printf 'EVECHAIN_NODE_DASHBOARD_HOST=127.0.0.1\n' >> "$TMP"
  printf 'EVECHAIN_NODE_DASHBOARD_PORT=%s\n' "$PORT" >> "$TMP"
  printf 'EVECHAIN_NODE_DATA_DIR=%q\n' "$DATA_DIR" >> "$TMP"
  printf 'EVECHAIN_CORE_PATH=%q\n' "$CORE_DIR" >> "$TMP"

  NETWORK_ID="$(printenv EVECHAIN_BETA_NETWORK_ID || true)"
  GENESIS_URL="$(printenv EVECHAIN_BETA_GENESIS_URL || true)"
  COMMITMENT="$(printenv EVECHAIN_BETA_GENESIS_COMMITMENT || true)"
  MANIFEST_URL="$(printenv EVECHAIN_BETA_MANIFEST_URL || true)"
  MANIFEST_HASH="$(printenv EVECHAIN_BETA_MANIFEST_HASH || true)"
  MANIFEST_SEQUENCE="$(printenv EVECHAIN_BETA_MANIFEST_SEQUENCE || true)"
  if [ -n "$NETWORK_ID$GENESIS_URL$COMMITMENT$MANIFEST_URL$MANIFEST_HASH$MANIFEST_SEQUENCE" ]; then
    [[ "$NETWORK_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$ ]] || fail "Beta network ID pin is malformed."
    [[ "$GENESIS_URL" == https://* && "$MANIFEST_URL" == https://* ]] || fail "Beta genesis and manifest URLs must use HTTPS."
    [[ "$COMMITMENT" =~ ^[a-fA-F0-9]{64}$ ]] || fail "Beta genesis commitment pin is malformed."
    [[ "$MANIFEST_HASH" =~ ^[a-fA-F0-9]{64}$ ]] || fail "Beta manifest hash pin is malformed."
    [[ "$MANIFEST_SEQUENCE" =~ ^[1-9][0-9]{0,17}$ ]] || fail "Beta manifest sequence pin is malformed."
    BETA_DIR="$CONFIG_DIR/beta"
    mkdir -p "$BETA_DIR"
    chmod 0700 "$BETA_DIR"
    curl --proto '=https' --tlsv1.2 -fsSL --max-time 60 "$GENESIS_URL" -o "$BETA_DIR/genesis.json" || fail "Canonical Beta genesis download failed."
    curl --proto '=https' --tlsv1.2 -fsSL --max-time 60 "$MANIFEST_URL" -o "$BETA_DIR/network-manifest.json" || fail "Quorum-signed Beta manifest download failed."
    chmod 0600 "$BETA_DIR/genesis.json" "$BETA_DIR/network-manifest.json"
    COMMITMENT_LOWER="$(printf '%s' "$COMMITMENT" | tr '[:upper:]' '[:lower:]')"
    MANIFEST_HASH_LOWER="$(printf '%s' "$MANIFEST_HASH" | tr '[:upper:]' '[:lower:]')"
    printf 'EVECHAIN_BETA_NETWORK_ID=%q\n' "$NETWORK_ID" >> "$TMP"
    printf 'EVECHAIN_BETA_GENESIS_FILE=%q\n' "$BETA_DIR/genesis.json" >> "$TMP"
    printf 'EVECHAIN_BETA_GENESIS_COMMITMENT=%q\n' "$COMMITMENT_LOWER" >> "$TMP"
    printf 'EVECHAIN_BETA_MANIFEST_FILE=%q\n' "$BETA_DIR/network-manifest.json" >> "$TMP"
    printf 'EVECHAIN_BETA_MANIFEST_HASH=%q\n' "$MANIFEST_HASH_LOWER" >> "$TMP"
    printf 'EVECHAIN_BETA_MANIFEST_SEQUENCE=%q\n' "$MANIFEST_SEQUENCE" >> "$TMP"
    log "Canonical Beta genesis and signed NetworkManifest v2 are pinned; Core verifies both before node creation."
  else
    log "Node Agent will start, but Beta node creation is blocked until the canonical genesis, commitment and signed manifest pins are configured."
  fi
  mv "$TMP" "$AGENT_ENV"
  chmod 0600 "$AGENT_ENV"
  if [ -n "$SETUP_TOKEN" ]; then log "First-run setup token command: cat $TOKEN_FILE"; fi
  log "Node Agent URL: $AGENT_URL"
}

start_agent() {
  if curl --silent --fail --max-time 2 "http://127.0.0.1:$PORT/api/healthz" >/dev/null 2>&1; then return 0; fi
  [ -f "$AGENT_ENV" ] || {
    log "Node Agent settings are missing. Its service will be retried after runtime configuration is restored."
    return 1
  }
  mkdir -p "$STATE_DIR"
  (
    set -a
    # shellcheck disable=SC1090
    source "$AGENT_ENV"
    set +a
    nohup node "$NODE_SOURCE/server.mjs" >> "$AGENT_LOG" 2>&1 < /dev/null &
    printf '%s\n' "$!" > "$AGENT_PID"
  )
  for attempt in $(seq 1 40); do
    if curl --silent --fail --max-time 2 "http://127.0.0.1:$PORT/api/healthz" >/dev/null 2>&1; then
      log "Node Agent health check passed on port $PORT."
      return 0
    fi
    sleep 1
  done
  tail -n 60 "$AGENT_LOG" >&2 || true
  log "Node Agent did not pass its health check. Continuing with the independent Codespaces deployment agent."
  return 1
}

agent_alive() {
  [ -s "$AGENT_PID" ] || return 1
  PID="$(cat "$AGENT_PID")"
  [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null &&
    [ -r "/proc/$PID/cmdline" ] && tr '\0' ' ' < "/proc/$PID/cmdline" | grep -Fq 'server.mjs'
}

deployment_agent_alive() {
  [ -s "$JOB_AGENT_PID" ] || return 1
  PID="$(cat "$JOB_AGENT_PID" 2>/dev/null || true)"
  [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null &&
    [ -r "/proc/$PID/cmdline" ] &&
    tr '\0' ' ' < "/proc/$PID/cmdline" | grep -Fq "$SCRIPT_DIR/codespaces-agent.mjs"
}

watchdog_alive() {
  [ -s "$WATCHDOG_PID" ] || return 1
  PID="$(cat "$WATCHDOG_PID" 2>/dev/null || true)"
  [[ "$PID" =~ ^[0-9]+$ ]] && kill -0 "$PID" 2>/dev/null &&
    [ -r "/proc/$PID/cmdline" ] &&
    tr '\0' ' ' < "/proc/$PID/cmdline" | grep -Fq "$NODE_SOURCE/scripts/bootstrap-codespaces-node.sh watchdog"
}

remove_used_setup_token() {
  if [ -f "$DATA_DIR/admin.json" ] && [ -f "$AGENT_ENV" ] && grep -q '^EVECHAIN_NODE_SETUP_TOKEN=' "$AGENT_ENV"; then
    TMP="$AGENT_ENV.tmp"
    grep -v '^EVECHAIN_NODE_SETUP_TOKEN=' "$AGENT_ENV" > "$TMP"
    chmod 0600 "$TMP"
    mv "$TMP" "$AGENT_ENV"
    rm -f "$TOKEN_FILE"
    log "Administrator is configured. The one-time setup token has been removed from persistent Agent settings without interrupting the session."
  fi
}

node_needs_recovery() {
  STATE_FILE="$DATA_DIR/node/operator-state.json"
  [ -f "$STATE_FILE" ] || return 1
  node -e '
    const fs=require("node:fs");
    try {
      const s=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
      if (!s.desiredRunning || !Number.isInteger(s.pid) || s.pid<2 || !s.binaryPath) process.exit(1);
      try { process.kill(s.pid,0); } catch { process.exit(0); }
      const cmd=fs.readFileSync("/proc/"+s.pid+"/cmdline","utf8").replace(/\0/g," ");
      process.exit(cmd.includes(s.binaryPath) && cmd.includes(" run") ? 1 : 0);
    } catch { process.exit(1); }
  ' "$STATE_FILE"
}

watchdog() {
  while true; do
    remove_used_setup_token
    if ! curl --silent --fail --max-time 2 "http://127.0.0.1:$PORT/api/healthz" >/dev/null 2>&1 || node_needs_recovery; then
      log "Node Agent or desired node process is down. Restarting the controller from saved node state."
      if agent_alive; then kill "$(cat "$AGENT_PID")" 2>/dev/null || true; fi
      sleep 2
      start_agent || true
    fi
    if ! deployment_agent_alive; then
      rm -f "$JOB_AGENT_PID"
      log "Deployment agent is not running. Restarting it automatically."
      start_deployment_agent || true
    fi
    sleep 15
  done
}

start_watchdog() {
  if watchdog_alive; then return 0; fi
  rm -f "$WATCHDOG_PID"
  nohup bash "$NODE_SOURCE/scripts/bootstrap-codespaces-node.sh" watchdog >> "$WATCHDOG_LOG" 2>&1 < /dev/null &
  printf '%s\n' "$!" > "$WATCHDOG_PID"
  log "Evechain runtime watchdog started."
}

start_deployment_agent() {
  if deployment_agent_alive; then
    log "Deployment agent is already running."
    return 0
  fi

  rm -f "$JOB_AGENT_PID"
  # Start even when the initial lifecycle hook lacks GITHUB_USER. The Node
  # agent resolves the public GitHub login from the authenticated Codespaces CLI.
  mkdir -p "$STATE_DIR"
  command -v node >/dev/null 2>&1 || {
    log "Node.js is not available yet. The Codespaces watchdog will retry the deployment agent."
    return 1
  }
  EVECHAIN_NODE_DATA_DIR="$DATA_DIR" nohup node "$SCRIPT_DIR/codespaces-agent.mjs" >> "$JOB_AGENT_LOG" 2>&1 < /dev/null &
  AGENT_LAUNCH_PID="$!"
  printf '%s\n' "$AGENT_LAUNCH_PID" > "$JOB_AGENT_PID.tmp"
  mv "$JOB_AGENT_PID.tmp" "$JOB_AGENT_PID"

  sleep 1
  if deployment_agent_alive; then
    log "Outbound deployment agent is running and resolving its GitHub identity automatically."
    return 0
  fi

  rm -f "$JOB_AGENT_PID"
  log "Deployment agent exited during startup. The watchdog will retry; recent agent output follows:"
  tail -n 40 "$JOB_AGENT_LOG" >&2 || true
  return 1
}

public_ports() {
  require_codespaces
  if ! command -v gh >/dev/null 2>&1; then
    log "GitHub CLI is unavailable. Core and the node can still run locally; set ports 8787, 8080 and 9000 to Public in the Codespaces Ports panel for external access."
    report_stage running port_visibility_manual "GitHub did not expose forwarded ports automatically. The node can start, but set ports 8787, 8080 and 9000 to Public in the Codespaces Ports panel to allow external access."
    return 0
  fi
  if gh codespace ports visibility 8787:public 8080:public 9000:public -c "$CODESPACE_NAME"; then
    mkdir -p "$CONFIG_DIR"
    : > "$CONFIG_DIR/public-network-enabled"
    chmod 0600 "$CONFIG_DIR/public-network-enabled"
    log "Requested Public visibility for Node Agent, RPC and P2P ports. Anyone with the public URLs may reach those forwarded ports."
  else
    log "GitHub did not allow automatic public port visibility. Continue with the local node and change port visibility manually if public peer access is needed."
    report_stage running port_visibility_manual "GitHub did not allow automatic public port visibility. The node will still be created; set ports 8787, 8080 and 9000 to Public in the Codespaces Ports panel if external access is required."
  fi
}


configure_beta_artifacts() {
  local network_id="${EVECHAIN_BETA_NETWORK_ID:-}"
  local genesis_url="${EVECHAIN_BETA_GENESIS_URL:-}"
  local genesis_commitment="${EVECHAIN_BETA_GENESIS_COMMITMENT:-}"
  local manifest_url="${EVECHAIN_BETA_MANIFEST_URL:-}"
  local manifest_hash="${EVECHAIN_BETA_MANIFEST_HASH:-}"
  local manifest_sequence="${EVECHAIN_BETA_MANIFEST_SEQUENCE:-}"
  local manifest_dir="$CONFIG_DIR/beta"
  local temp_dir=""
  local env_tmp="$AGENT_ENV.tmp"

  if [ -z "$manifest_url$manifest_hash$manifest_sequence" ]; then
    return 2
  fi
  if [ -z "$network_id" ] || [ -z "$genesis_url" ] || [ -z "$genesis_commitment" ] ||
     [ -z "$manifest_url" ] || [ -z "$manifest_hash" ] || [ -z "$manifest_sequence" ]; then
    fail "The control plane returned an incomplete Beta trust package. No node was created."
  fi

  [ "$network_id" = "evechain-beta-1" ] ||
    fail "The Beta network ID differs from the immutable canonical genesis pin."
  [[ "$genesis_commitment" =~ ^[a-fA-F0-9]{64}$ ]] ||
    fail "The canonical Beta genesis commitment is malformed."
  [ "${genesis_commitment,,}" = "9fbca912d3d2447df92d852f49e67a6c00bf1eeb58531b4213c1388fc027d3e2" ] ||
    fail "The canonical Beta genesis commitment does not match the pinned Core artifact."
  [[ "$genesis_url" == https://* && "$manifest_url" == https://* ]] ||
    fail "Beta genesis and NetworkManifest artifact URLs must use HTTPS."
  [[ "$manifest_hash" =~ ^[a-fA-F0-9]{64}$ ]] ||
    fail "The quorum-signed Beta manifest hash is malformed."
  [[ "$manifest_sequence" =~ ^[1-9][0-9]{0,17}$ ]] ||
    fail "The quorum-signed Beta manifest sequence must be a positive integer."

  mkdir -p "$manifest_dir"
  chmod 0700 "$manifest_dir"
  temp_dir="$(mktemp -d "$manifest_dir/.bootstrap.XXXXXX")"
  if ! curl --proto '=https' --tlsv1.2 -fsSL --retry 5 --retry-all-errors --retry-delay 3 \
      --connect-timeout 15 --max-time 90 "$genesis_url" -o "$temp_dir/genesis.json"; then
    rm -rf "$temp_dir"
    fail "The pinned canonical Beta genesis could not be downloaded."
  fi
  if ! curl --proto '=https' --tlsv1.2 -fsSL --retry 5 --retry-all-errors --retry-delay 3 \
      --connect-timeout 15 --max-time 90 "$manifest_url" -o "$temp_dir/network-manifest.json"; then
    rm -rf "$temp_dir"
    fail "The quorum-signed Beta NetworkManifest could not be downloaded."
  fi
  [ -s "$temp_dir/genesis.json" ] &&
    [ "$(wc -c < "$temp_dir/genesis.json")" -le 5242880 ] ||
    { rm -rf "$temp_dir"; fail "The canonical Beta genesis is empty or exceeds 5 MiB."; }
  [ -s "$temp_dir/network-manifest.json" ] &&
    [ "$(wc -c < "$temp_dir/network-manifest.json")" -le 2097152 ] ||
    { rm -rf "$temp_dir"; fail "The Beta NetworkManifest is empty or exceeds 2 MiB."; }

  mv "$temp_dir/genesis.json" "$manifest_dir/genesis.json"
  mv "$temp_dir/network-manifest.json" "$manifest_dir/network-manifest.json"
  rmdir "$temp_dir"
  chmod 0600 "$manifest_dir/genesis.json" "$manifest_dir/network-manifest.json"

  awk '
    !/^[[:space:]]*EVECHAIN_BETA_NETWORK_ID=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_GENESIS_FILE=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_GENESIS_COMMITMENT=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_FILE=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_HASH=/ &&
    !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_SEQUENCE=/
  ' "$AGENT_ENV" > "$env_tmp"
  chmod 0600 "$env_tmp"
  printf 'EVECHAIN_BETA_NETWORK_ID=%q\\n' "$network_id" >> "$env_tmp"
  printf 'EVECHAIN_BETA_GENESIS_FILE=%q\\n' "$manifest_dir/genesis.json" >> "$env_tmp"
  printf 'EVECHAIN_BETA_GENESIS_COMMITMENT=%q\\n' "${genesis_commitment,,}" >> "$env_tmp"
  printf 'EVECHAIN_BETA_MANIFEST_FILE=%q\\n' "$manifest_dir/network-manifest.json" >> "$env_tmp"
  printf 'EVECHAIN_BETA_MANIFEST_HASH=%q\\n' "${manifest_hash,,}" >> "$env_tmp"
  printf 'EVECHAIN_BETA_MANIFEST_SEQUENCE=%q\\n' "$manifest_sequence" >> "$env_tmp"
  mv "$env_tmp" "$AGENT_ENV"
  chmod 0600 "$AGENT_ENV"
  log "Eve installed the pinned canonical genesis and signed manifest locally. Core will verify the genesis, manifest hash, signer quorum, sequence and signed peers before creating the node."
  return 0
}

maybe_create_beta_node() {
  [ -f "$AGENT_ENV" ] || return 0
  if ! grep -q '^EVECHAIN_BETA_NETWORK_ID=' "$AGENT_ENV"; then
    log "Beta node creation is blocked because canonical Beta trust material is not configured."
    return 0
  fi
  DOMAIN="$(printenv GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || printf 'app.github.dev')"
  DEPLOYMENT_ID="$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"
  (
    set -a
    # shellcheck disable=SC1090
    source "$AGENT_ENV"
    set +a
    export EVECHAIN_NODE_PUBLIC_HOST="$CODESPACE_NAME-9000.$DOMAIN"
    export EVECHAIN_NODE_PUBLIC_API_URL="https://$CODESPACE_NAME-8080.$DOMAIN"
    export EVECHAIN_DEPLOYMENT_ID="$DEPLOYMENT_ID"
    node "$NODE_SOURCE/scripts/bootstrap-beta-node.mjs"
  )
}

case "$ACTION" in
  install)
    require_codespaces
    start_deployment_agent || true
    resolve_source
    prepare_agent_runtime
    write_agent_env
    start_agent || log "Node Agent is unavailable; continuing with the independent deployment agent."
    start_watchdog
    start_deployment_agent || true
    log "Runtime controller installed. Core compilation and node creation are held until the user selects this Codespace and presses Deploy node in Evechain."
    ;;
  start)
    require_codespaces
    start_deployment_agent || true
    resolve_source
    if [ ! -f "$AGENT_ENV" ]; then exec bash "$NODE_SOURCE/scripts/bootstrap-codespaces-node.sh" install; fi
    remove_used_setup_token
    if [ -f "$CONFIG_DIR/public-network-enabled" ] && command -v gh >/dev/null 2>&1; then
      gh codespace ports visibility 8787:public 8080:public 9000:public -c "$CODESPACE_NAME" || log "Recheck public port visibility in Codespaces."
    fi
    start_agent || log "Node Agent is unavailable; continuing with the independent deployment agent."
    start_watchdog
    start_deployment_agent || true
    ;;
  deploy)
    require_codespaces
    resolve_source
    [ -f "$AGENT_ENV" ] || fail "The Evechain Node Agent configuration is not installed."
    start_agent || log "The local Node Agent is still recovering; continuing with the independent Core deployment."
    report_stage running building_core "Evechain received your request. Installing the build toolchain and compiling the real Core node binary."
    install_tools
    build_core || {
      report_stage running core_build_failed_retryable "The Evechain Core release build failed. Review the Codespace terminal output and retry after correcting the build error."
      exit 1
    }
    CONTROL_PLANE_CONFIG="${EVECHAIN_BETA_CONFIG_FROM_CONTROL_PLANE:-}"
    CONTROL_PLANE_CORE_COMMIT="${EVECHAIN_CORE_COMMIT:-}"
    CONTROL_PLANE_NODE_AGENT_COMMIT="${EVECHAIN_NODE_AGENT_COMMIT:-}"
    CONTROL_PLANE_NETWORK_ID="${EVECHAIN_BETA_NETWORK_ID:-}"
    CONTROL_PLANE_GENESIS_URL="${EVECHAIN_BETA_GENESIS_URL:-}"
    CONTROL_PLANE_GENESIS_COMMITMENT="${EVECHAIN_BETA_GENESIS_COMMITMENT:-}"
    CONTROL_PLANE_MANIFEST_URL="${EVECHAIN_BETA_MANIFEST_URL:-}"
    CONTROL_PLANE_MANIFEST_HASH="${EVECHAIN_BETA_MANIFEST_HASH:-}"
    CONTROL_PLANE_MANIFEST_SEQUENCE="${EVECHAIN_BETA_MANIFEST_SEQUENCE:-}"
    set -a
    # shellcheck disable=SC1090
    source "$AGENT_ENV"
    set +a
    if [ "$CONTROL_PLANE_CONFIG" = "1" ]; then
      export EVECHAIN_CORE_COMMIT="$CONTROL_PLANE_CORE_COMMIT"
      export EVECHAIN_NODE_AGENT_COMMIT="$CONTROL_PLANE_NODE_AGENT_COMMIT"
      export EVECHAIN_BETA_NETWORK_ID="$CONTROL_PLANE_NETWORK_ID"
      export EVECHAIN_BETA_GENESIS_URL="$CONTROL_PLANE_GENESIS_URL"
      export EVECHAIN_BETA_GENESIS_COMMITMENT="$CONTROL_PLANE_GENESIS_COMMITMENT"
      export EVECHAIN_BETA_MANIFEST_URL="$CONTROL_PLANE_MANIFEST_URL"
      export EVECHAIN_BETA_MANIFEST_HASH="$CONTROL_PLANE_MANIFEST_HASH"
      export EVECHAIN_BETA_MANIFEST_SEQUENCE="$CONTROL_PLANE_MANIFEST_SEQUENCE"
      if configure_beta_artifacts; then
        set -a
        # shellcheck disable=SC1090
        source "$AGENT_ENV"
        set +a
      else
        beta_config_result=$?
        if [ "$beta_config_result" -eq 2 ]; then
          report_stage blocked beta_trust_not_configured "The canonical Beta genesis is pinned. Node creation still requires the real quorum-signed NetworkManifest URL, independently pinned BLAKE3 hash and approved sequence. Evechain will not invent RPC endpoints, bootstrap peers or signer signatures."
          exit 0
        fi
        exit "$beta_config_result"
      fi
    fi
    if [ -z "${EVECHAIN_BETA_NETWORK_ID:-}" ] ||
       [ -z "${EVECHAIN_BETA_GENESIS_FILE:-}" ] ||
       [ ! -s "${EVECHAIN_BETA_GENESIS_FILE:-/nonexistent}" ] ||
       ! [[ "${EVECHAIN_BETA_GENESIS_COMMITMENT:-}" =~ ^[a-f0-9]{64}$ ]] ||
       [ -z "${EVECHAIN_BETA_MANIFEST_FILE:-}" ] ||
       [ ! -s "${EVECHAIN_BETA_MANIFEST_FILE:-/nonexistent}" ] ||
       ! [[ "${EVECHAIN_BETA_MANIFEST_HASH:-}" =~ ^[a-f0-9]{64}$ ]] ||
       ! [[ "${EVECHAIN_BETA_MANIFEST_SEQUENCE:-}" =~ ^[1-9][0-9]{0,17}$ ]]; then
      report_stage blocked beta_trust_not_configured "Core compiled successfully, but Beta node creation is blocked until this Codespace has the canonical network ID, genesis commitment, quorum-signed NetworkManifest v2, independently pinned manifest hash and sequence. Evechain will not invent network trust data."
      exit 0
    fi
    report_stage running exposing_network_ports "The pinned Beta genesis and signed manifest are present. Enabling the Agent, RPC and P2P forwarded ports."
    public_ports
    report_stage running verifying_beta_network "Core is verifying the canonical genesis, signer quorum, manifest sequence, manifest hash and signed bootstrap peers."
    if ! maybe_create_beta_node; then
      report_stage running beta_node_creation_failed_retryable "Core built, but the Beta node could not be provisioned. Inspect the Codespace deployment-agent log and Node Agent logs."
      exit 1
    fi
    STATE_FILE="$DATA_DIR/node/operator-state.json"
    if [ ! -s "$STATE_FILE" ]; then
      report_stage running node_state_missing_retryable "The Beta bootstrap finished without writing its node state. No node is reported as deployed."
      exit 1
    fi
    NODE_RUNNING="$(node -e 'try { const s=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); if (s.desiredRunning && Number.isInteger(s.pid) && s.pid>1) process.stdout.write("yes"); } catch {}' "$STATE_FILE")"
    if [ "$NODE_RUNNING" != "yes" ]; then
      report_stage running node_not_running_retryable "The node identity was not left in a running state. Evechain will not mark this deployment as successful."
      exit 1
    fi
    if [ -f "$CONFIG_DIR/public-network-enabled" ]; then
      report_stage running node_process_started "The non-signing Beta node process has started. Evechain is waiting for external peer reachability and synchronization checks."
    else
      report_stage running node_process_started "The non-signing Beta node process has started inside the Codespace. External peer reachability still needs public port visibility; check ports 8787, 8080 and 9000 in the Codespaces Ports panel."
    fi
    ;;
  public-network)
    require_codespaces
    start_deployment_agent || true
    resolve_source
    public_ports
    start_agent || log "Node Agent is unavailable; continuing with the independent deployment agent."
    start_watchdog
    start_deployment_agent || true
    ;;
  watchdog)
    require_codespaces
    resolve_source
    watchdog
    ;;
  *)
    fail "Usage: $0 [install|start|deploy|watchdog|public-network]"
    ;;
esac
