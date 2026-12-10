#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

BASE_DIR="$HOME/.local/share/evechain-node"
CORE_DIR="$BASE_DIR/core"
AGENT_DIR="$BASE_DIR/agent"
DATA_DIR="$BASE_DIR/data"
BETA_DIR="$BASE_DIR/beta"
LOG_DIR="$BASE_DIR/logs"
BOOTSTRAP_LOG="$LOG_DIR/bootstrap.log"
NODE_API_PORT="${EVECHAIN_NODE_API_PORT:-8081}"

mkdir -p "$BASE_DIR" "$LOG_DIR" "$DATA_DIR"
exec > >(tee -a "$BOOTSTRAP_LOG") 2>&1

log() { printf '[Evechain Daytona] %s\n' "$*"; }

NETWORK_RETRY_ATTEMPTS=10
retry_network() {
  local label="$1"
  shift
  local attempt=1
  local delay=5
  local exit_code=0
  while true; do
    if "$@"; then return 0; else exit_code=$?; fi
    if [ "$attempt" -ge "$NETWORK_RETRY_ATTEMPTS" ]; then
      log "Network operation '$label' failed after $attempt attempts."
      return "$exit_code"
    fi
    local message="Temporary DNS/network failure during $label (attempt $attempt of $NETWORK_RETRY_ATTEMPTS). Eve is retrying automatically."
    log "$message Retrying in $delay seconds."
    post_status running waiting_for_network "$message" || true
    sleep "$delay"
    attempt=$((attempt + 1))
    delay=$((delay * 2))
    [ "$delay" -le 60 ] || delay=60
  done
}

clone_source_once() {
  local url="$1"
  local destination="$2"
  rm -rf "$destination"
  git clone --filter=blob:none "$url" "$destination"
}

clone_source() {
  retry_network "clone $1" clone_source_once "$1" "$2"
}

post_status() {
  local status="$1" stage="$2" message="$3"
  [ -n "${EVECHAIN_BOOTSTRAP_CALLBACK_URL:-}" ] || return 0
  [ -n "${EVECHAIN_BOOTSTRAP_TOKEN:-}" ] || return 0
  local payload
  payload="$(python3 -c 'import json,os,sys; print(json.dumps({"jobId":os.environ.get("EVECHAIN_DEPLOYMENT_ID",""),"status":sys.argv[1],"stage":sys.argv[2],"message":sys.argv[3]}))' "$status" "$stage" "$message")"
  curl --silent --show-error --fail --max-time 12 --retry 2 --retry-all-errors \
    -X POST "$EVECHAIN_BOOTSTRAP_CALLBACK_URL" \
    -H "Authorization: Bearer $EVECHAIN_BOOTSTRAP_TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "$payload" || log "Could not post deployment status '$stage'; the runtime will continue."
}

fail() {
  local message="$1"
  log "ERROR: $message"
  post_status failed bootstrap_failed "$message" || true
  exit 1
}

post_status running preparing_runtime "Daytona accepted the Evechain node process. Preparing the Linux runtime and build dependencies."
log "Preparing an Evechain Core build in the selected Daytona Linux sandbox."

if ! command -v curl >/dev/null 2>&1; then fail "curl is not installed in this Daytona image."; fi
if ! command -v git >/dev/null 2>&1; then fail "Git is not installed in this Daytona image."; fi
if ! command -v python3 >/dev/null 2>&1; then fail "Python 3 is required for safe bootstrap status and network configuration."; fi

PRIV=()
if [ "$(id -u)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then PRIV=(sudo -n); fi
fi

install_packages() {
  if ! command -v apt-get >/dev/null 2>&1; then
    log "No apt package manager is available; using the preinstalled sandbox toolchain."
    return 0
  fi
  if [ "$(id -u)" -ne 0 ] && [ "${#PRIV[@]}" -eq 0 ]; then
    log "No passwordless sudo is available. Evechain will use preinstalled build dependencies."
    return 0
  fi
  retry_network "apt package index refresh" "${PRIV[@]}" apt-get update -y ||
    fail "Package indexes could not be refreshed after repeated DNS/network retries."
  retry_network "build dependency installation" "${PRIV[@]}" apt-get install -y --no-install-recommends \
    ca-certificates curl git build-essential pkg-config libssl-dev libclang-dev \
    cmake protobuf-compiler python3 ||
    fail "Build dependencies could not be installed after repeated network retries."
}

NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"; fi
if [ "$NODE_MAJOR" -lt 22 ] && command -v apt-get >/dev/null 2>&1 &&
   { [ "$(id -u)" -eq 0 ] || [ "${#PRIV[@]}" -gt 0 ]; }; then
  log "Installing Node.js 22."
  retry_network "download Node.js setup script" curl --proto '=https' --tlsv1.2 -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/evechain-nodesource.sh ||
    fail "The Node.js setup script could not be downloaded after repeated DNS/network retries."
  retry_network "configure Node.js package source" "${PRIV[@]}" bash /tmp/evechain-nodesource.sh ||
    fail "The Node.js package source could not be configured after repeated DNS/network retries."
  retry_network "install Node.js package" "${PRIV[@]}" apt-get install -y nodejs ||
    fail "Node.js could not be installed after repeated DNS/network retries."
fi
if [ "$NODE_MAJOR" -lt 22 ]; then
  log "Installing a user-local Node.js 22 runtime because this sandbox cannot use system packages."
  case "$(uname -m)" in
    x86_64|amd64) NODE_ARCH=x64 ;;
    aarch64|arm64) NODE_ARCH=arm64 ;;
    *) fail "This temporary runtime architecture is not supported for the Node.js 22 fallback." ;;
  esac
  retry_network "download Node.js release index" curl --proto '=https' --tlsv1.2 -fsSL https://nodejs.org/dist/index.json -o /tmp/evechain-node-index.json ||
    fail "The Node.js release index could not be downloaded after repeated DNS/network retries."
  NODE_VERSION="$(python3 -c 'import json,sys; rows=json.load(open(sys.argv[1])); print(next((row["version"] for row in rows if row["version"].startswith("v22.") and "linux-" + sys.argv[2] in row.get("files", [])), ""))' /tmp/evechain-node-index.json "$NODE_ARCH")"
  [ -n "$NODE_VERSION" ] || fail "Node.js 22 could not be resolved for this temporary runtime."
  NODE_ARCHIVE="node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
  retry_network "download Node.js runtime archive" curl --proto '=https' --tlsv1.2 -fsSL "https://nodejs.org/dist/$NODE_VERSION/$NODE_ARCHIVE" -o "/tmp/$NODE_ARCHIVE" ||
    fail "The Node.js runtime archive could not be downloaded after repeated DNS/network retries."
  mkdir -p "$BASE_DIR/nodejs"
  tar -xJf "/tmp/$NODE_ARCHIVE" -C "$BASE_DIR/nodejs" --strip-components=1
  export PATH="$BASE_DIR/nodejs/bin:$PATH"
  NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
fi
command -v node >/dev/null 2>&1 || fail "This temporary runtime does not include Node.js and could not install a user-local runtime."
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
[ "$NODE_MAJOR" -ge 22 ] || fail "Evechain requires Node.js 22 or later; this runtime is running Node.js $NODE_MAJOR."

if ! command -v cargo >/dev/null 2>&1; then
  log "Installing the Rust stable toolchain."
  retry_network "download Rustup installer" curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs -o /tmp/evechain-rustup.sh ||
    fail "The Rustup installer could not be downloaded after repeated DNS/network retries."
  retry_network "install Rust stable toolchain" sh /tmp/evechain-rustup.sh -y --profile minimal --default-toolchain stable ||
    fail "The Rust stable toolchain could not be installed after repeated DNS/network retries."
  [ ! -f "$HOME/.cargo/env" ] || source "$HOME/.cargo/env"
fi
[ ! -f "$HOME/.cargo/env" ] || source "$HOME/.cargo/env"
command -v cargo >/dev/null 2>&1 || fail "Rust/Cargo installation did not complete."

install_packages
post_status running fetching_sources "Fetching the pinned Evechain Core and Node Console source revisions."

CORE_COMMIT="${EVECHAIN_CORE_COMMIT:-}"
AGENT_COMMIT="${EVECHAIN_NODE_AGENT_COMMIT:-}"
[[ "$CORE_COMMIT" =~ ^[a-f0-9]{40}$ ]] || fail "The server-side Evechain Core commit pin is invalid."
[[ "$AGENT_COMMIT" =~ ^[a-f0-9]{40}$ ]] || fail "The server-side Node Agent commit pin is invalid."

if [ ! -d "$CORE_DIR/.git" ]; then
  clone_source "https://github.com/Evechain/core.git" "$CORE_DIR" ||
    fail "The pinned Evechain Core repository could not be cloned after repeated DNS/network retries."
fi
retry_network "fetch pinned Evechain Core commit" git -C "$CORE_DIR" fetch --depth 1 origin "$CORE_COMMIT" ||
  fail "The pinned Evechain Core commit could not be fetched after repeated retries."
git -C "$CORE_DIR" checkout --detach "$CORE_COMMIT"

if [ ! -d "$AGENT_DIR/.git" ]; then
  clone_source "https://github.com/Evechain/node.git" "$AGENT_DIR" ||
    fail "The pinned Evechain Node Agent repository could not be cloned after repeated DNS/network retries."
fi
retry_network "fetch pinned Evechain Node Agent commit" git -C "$AGENT_DIR" fetch --depth 1 origin "$AGENT_COMMIT" ||
  fail "The pinned Evechain Node Agent commit could not be fetched after repeated retries."
git -C "$AGENT_DIR" checkout --detach "$AGENT_COMMIT"

post_status running building_core "Compiling the pinned Evechain Core release binary inside the selected temporary runtime."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_BUILD_JOBS="${EVECHAIN_CARGO_BUILD_JOBS:-1}"
export CARGO_NET_RETRY="${EVECHAIN_CARGO_NET_RETRY:-10}"
export CARGO_HTTP_TIMEOUT="${EVECHAIN_CARGO_HTTP_TIMEOUT:-120}"
export CARGO_HTTP_MULTIPLEXING=false
EVECHAIN_CORE_PATH="$CORE_DIR" node "$AGENT_DIR/scripts/build-core.mjs"

BETA_NETWORK_ID="${EVECHAIN_BETA_NETWORK_ID:-}"
BETA_GENESIS_URL="${EVECHAIN_BETA_GENESIS_URL:-}"
BETA_GENESIS_COMMITMENT="${EVECHAIN_BETA_GENESIS_COMMITMENT:-}"
BETA_MANIFEST_URL="${EVECHAIN_BETA_MANIFEST_URL:-}"
BETA_MANIFEST_HASH="${EVECHAIN_BETA_MANIFEST_HASH:-}"
BETA_MANIFEST_SEQUENCE="${EVECHAIN_BETA_MANIFEST_SEQUENCE:-}"
if [ -z "$BETA_NETWORK_ID$BETA_GENESIS_URL$BETA_GENESIS_COMMITMENT$BETA_MANIFEST_URL$BETA_MANIFEST_HASH$BETA_MANIFEST_SEQUENCE" ]; then
  post_status blocked beta_trust_not_configured "Core compiled successfully. Node creation is waiting for the canonical Beta genesis and independently pinned quorum-signed NetworkManifest v2. No local or unsigned peer list was accepted."
  log "Beta activation remains blocked until the complete signed network trust package is configured."
  exit 0
fi
[[ "$BETA_NETWORK_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$ ]] || fail "Beta network ID pin is malformed."
[[ "$BETA_GENESIS_COMMITMENT" =~ ^[a-fA-F0-9]{64}$ ]] || fail "Beta genesis commitment pin is malformed."
[[ "$BETA_MANIFEST_HASH" =~ ^[a-fA-F0-9]{64}$ ]] || fail "Beta manifest hash pin is malformed."
[[ "$BETA_MANIFEST_SEQUENCE" =~ ^[1-9][0-9]{0,17}$ ]] || fail "Beta manifest sequence pin is malformed."
[[ "$BETA_GENESIS_URL" == https://* && "$BETA_MANIFEST_URL" == https://* ]] || fail "Beta genesis and manifest URLs must use HTTPS."

post_status running verifying_beta_network "Downloading the pinned Beta genesis and quorum-signed NetworkManifest v2."
mkdir -p "$BETA_DIR"
GENESIS_FILE="$BETA_DIR/genesis.json"
MANIFEST_FILE="$BETA_DIR/network-manifest.json"
retry_network "download pinned Beta genesis" curl --proto '=https' --tlsv1.2 -fsSL --retry 3 --retry-all-errors --max-time 90 "$BETA_GENESIS_URL" -o "$GENESIS_FILE" ||
  fail "The pinned Beta genesis could not be downloaded after repeated retries."
retry_network "download pinned Beta NetworkManifest" curl --proto '=https' --tlsv1.2 -fsSL --retry 3 --retry-all-errors --max-time 90 "$BETA_MANIFEST_URL" -o "$MANIFEST_FILE" ||
  fail "The quorum-signed Beta NetworkManifest could not be downloaded after repeated retries."
chmod 0600 "$GENESIS_FILE" "$MANIFEST_FILE"

export EVECHAIN_CORE_PATH="$CORE_DIR"
export EVECHAIN_NODE_DATA_DIR="$DATA_DIR"
export EVECHAIN_BETA_NETWORK_ID="$BETA_NETWORK_ID"
export EVECHAIN_BETA_GENESIS_FILE="$GENESIS_FILE"
export EVECHAIN_BETA_GENESIS_COMMITMENT="$(printf '%s' "$BETA_GENESIS_COMMITMENT" | tr '[:upper:]' '[:lower:]')"
export EVECHAIN_BETA_MANIFEST_FILE="$MANIFEST_FILE"
export EVECHAIN_BETA_MANIFEST_HASH="$(printf '%s' "$BETA_MANIFEST_HASH" | tr '[:upper:]' '[:lower:]')"
export EVECHAIN_BETA_MANIFEST_SEQUENCE="$BETA_MANIFEST_SEQUENCE"

export EVECHAIN_NODE_PUBLIC_API_URL="$EVECHAIN_NODE_PUBLIC_API_URL"
export EVECHAIN_NODE_API_PORT="$NODE_API_PORT"
export EVECHAIN_NODE_P2P_PORT=9000
export EVECHAIN_NODE_API_LISTEN_HOST=0.0.0.0
export EVECHAIN_NODE_DISABLE_ADVERTISED_P2P=true

post_status running creating_node_identity "Core is verifying the canonical Beta package and creating a non-signing node identity."
node "$AGENT_DIR/scripts/bootstrap-beta-node.mjs" | tee "$LOG_DIR/node-bootstrap.json"

HEALTHY=0
for attempt in $(seq 1 60); do
  if curl --silent --fail --max-time 2 "http://127.0.0.1:$NODE_API_PORT/healthz" >/dev/null 2>&1; then
    HEALTHY=1
    break
  fi
  sleep 2
done
[ "$HEALTHY" -eq 1 ] || fail "The Core node process was created, but its local API health check did not pass."

post_status ready node_running "The Evechain Core node is running in this Daytona sandbox and its API health check passed. Daytona temporary compute can pause or stop, and inbound public P2P is not guaranteed; upgrade to a public VPS for reliable peer reachability."
log "The Core node is running. Daytona may pause or stop this sandbox according to its lifecycle policy."
