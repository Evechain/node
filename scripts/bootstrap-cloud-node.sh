#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

CONFIG_FILE="${1:-/root/evechain-deployment.json}"
if [[ ! -f "$CONFIG_FILE" || -L "$CONFIG_FILE" ]]; then
  echo "Missing or unsafe deployment configuration file." >&2
  exit 2
fi

read_config() {
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get(sys.argv[2], ""))' "$CONFIG_FILE" "$1"
}

DEPLOYMENT_ID="$(read_config deploymentId)"
CALLBACK_URL="$(read_config callbackUrl)"
CALLBACK_TOKEN="$(read_config callbackToken)"
ADMIN_SETUP_TOKEN="$(read_config adminSetupToken)"
CORE_COMMIT="$(read_config coreCommit)"
NODE_AGENT_COMMIT="$(read_config nodeAgentCommit)"
BETA_NETWORK_ID="$(read_config betaNetworkId)"
BETA_GENESIS_URL="$(read_config betaGenesisUrl)"
BETA_GENESIS_COMMITMENT="$(read_config betaGenesisCommitment)"
BETA_MANIFEST_URL="$(read_config betaManifestUrl)"
BETA_MANIFEST_HASH="$(read_config betaManifestHash)"
BETA_MANIFEST_SEQUENCE="$(read_config betaManifestSequence)"
PORTAL_ORIGIN="$(read_config portalOrigin)"

[[ "$DEPLOYMENT_ID" =~ ^[a-f0-9-]{36}$ ]] || { echo "Invalid deployment ID." >&2; exit 2; }
[[ "$CALLBACK_URL" == https://* ]] || { echo "Invalid callback URL." >&2; exit 2; }
[[ "$CALLBACK_TOKEN" =~ ^[a-f0-9]{64}$ ]] || { echo "Invalid callback token." >&2; exit 2; }
[[ "$ADMIN_SETUP_TOKEN" =~ ^[a-f0-9]{64}$ ]] || { echo "Invalid administrator setup token." >&2; exit 2; }
[[ "$CORE_COMMIT" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid Core commit pin." >&2; exit 2; }
[[ "$NODE_AGENT_COMMIT" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid Node Agent commit pin." >&2; exit 2; }

exec > >(tee -a /var/log/evechain-bootstrap.log) 2>&1

PUBLIC_IPV4=""
post_status() {
  local status="$1"
  local message="$2"
  local payload
  payload="$(python3 -c 'import json,sys; print(json.dumps({"status":sys.argv[1],"message":sys.argv[2],"publicIpv4":sys.argv[3] or None}))' "$status" "$message" "$PUBLIC_IPV4")"
  curl --silent --show-error --fail --max-time 15 --retry 3 --retry-all-errors \
    -X POST "$CALLBACK_URL" \
    -H "Authorization: Bearer $CALLBACK_TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary "$payload" || echo "Deployment callback failed for status $status."
}

fail_bootstrap() {
  local code="$1"
  local message="$2"
  post_status failed "$message" || true
  logger -t evechain-bootstrap "FAILED [$code]: $message"
  exit 1
}
trap 'rc=$?; if [[ $rc -ne 0 ]]; then post_status failed "Cloud bootstrap exited with code $rc." || true; fi' EXIT

post_status bootstrapping_os "Cloud VM created. Preparing the operating system."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl git build-essential pkg-config libssl-dev libclang-dev \
  cmake protobuf-compiler python3 python3-venv jq ufw gnupg debian-keyring \
  debian-archive-keyring apt-transport-https sudo
post_status installing_dependencies "Installing the pinned Rust and Node.js build toolchains."

curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
node --version
npm --version

if ! id evechain >/dev/null 2>&1; then
  useradd --system --create-home --home-dir /var/lib/evechain --shell /usr/sbin/nologin evechain
fi
install -d -m 0755 /opt/evechain
install -d -o evechain -g evechain -m 0700 /var/lib/evechain-node-console
install -d -m 0750 /etc/evechain/beta

sudo -u evechain env HOME=/var/lib/evechain /bin/bash -lc \
  "curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable && /var/lib/evechain/.cargo/bin/rustup component add rustfmt"

post_status building_core "Fetching pinned Evechain Core and building the production node binary."
git clone --filter=blob:none https://github.com/Evechain/core.git /opt/evechain/core
git -C /opt/evechain/core checkout --detach "$CORE_COMMIT"
git clone --filter=blob:none https://github.com/Evechain/node.git /opt/evechain/node
git -C /opt/evechain/node checkout --detach "$NODE_AGENT_COMMIT"
chown -R evechain:evechain /opt/evechain/core /opt/evechain/node

sudo -u evechain env \
  HOME=/var/lib/evechain \
  PATH="/var/lib/evechain/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
  EVECHAIN_CORE_PATH=/opt/evechain/core \
  /usr/bin/node /opt/evechain/node/scripts/build-core.mjs
test -x /opt/evechain/core/target/release/evechain-node

post_status installing_node_agent "Installing the secured Evechain Node Agent and TLS reverse proxy."
PUBLIC_IPV4="$(curl -4 --silent --show-error --fail --max-time 15 https://api.ipify.org || true)"
[[ "$PUBLIC_IPV4" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || fail_bootstrap PUBLIC_IP_UNAVAILABLE "The provider did not expose a usable public IPv4 address."

cat >/etc/evechain/node-console.env <<EOF
EVECHAIN_NODE_SETUP_TOKEN=$ADMIN_SETUP_TOKEN
EVECHAIN_NODE_DASHBOARD_PUBLIC_URL=https://$PUBLIC_IPV4
EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE=true
EVECHAIN_NODE_ALLOWED_ORIGINS=$PORTAL_ORIGIN
EOF

BETA_CONFIGURED=false
if [[ -n "$BETA_NETWORK_ID$BETA_GENESIS_URL$BETA_GENESIS_COMMITMENT$BETA_MANIFEST_URL$BETA_MANIFEST_HASH$BETA_MANIFEST_SEQUENCE" ]]; then
  [[ "$BETA_NETWORK_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$ ]] || fail_bootstrap BETA_TRUST_CONFIG_INVALID "The Beta network ID pin is malformed."
  [[ "$BETA_GENESIS_COMMITMENT" =~ ^[a-fA-F0-9]{64}$ ]] || fail_bootstrap BETA_TRUST_CONFIG_INVALID "The Beta genesis commitment pin is malformed."
  [[ "$BETA_MANIFEST_HASH" =~ ^[a-fA-F0-9]{64}$ ]] || fail_bootstrap BETA_TRUST_CONFIG_INVALID "The Beta NetworkManifest hash pin is malformed."
  [[ "$BETA_MANIFEST_SEQUENCE" =~ ^[1-9][0-9]{0,17}$ ]] || fail_bootstrap BETA_TRUST_CONFIG_INVALID "The Beta NetworkManifest sequence pin is malformed."
  [[ "$BETA_GENESIS_URL" == https://* && "$BETA_MANIFEST_URL" == https://* ]] || fail_bootstrap BETA_TRUST_CONFIG_INVALID "Beta genesis and manifest artifact URLs must use HTTPS."
  curl --proto '=https' --tlsv1.2 -fsSL --max-time 45 "$BETA_GENESIS_URL" -o /etc/evechain/beta/genesis.json || fail_bootstrap BETA_GENESIS_DOWNLOAD_FAILED "The canonical Beta genesis could not be downloaded."
  curl --proto '=https' --tlsv1.2 -fsSL --max-time 45 "$BETA_MANIFEST_URL" -o /etc/evechain/beta/network-manifest.json || fail_bootstrap BETA_MANIFEST_DOWNLOAD_FAILED "The quorum-signed Beta NetworkManifest could not be downloaded."
  EVECHAIN_CORE_PATH=/opt/evechain/core EVECHAIN_NODE_CONSOLE_ENV_FILE=/etc/evechain/node-console.env \
    bash /opt/evechain/node/scripts/configure-beta-network.sh \
      /etc/evechain/beta/genesis.json /etc/evechain/beta/network-manifest.json \
      "$BETA_NETWORK_ID" "$BETA_GENESIS_COMMITMENT" "$BETA_MANIFEST_HASH" "$BETA_MANIFEST_SEQUENCE" ||
      fail_bootstrap BETA_TRUST_VERIFICATION_FAILED "Core rejected the pinned Beta genesis or quorum-signed NetworkManifest. Node activation remains disabled."
  BETA_CONFIGURED=true
fi
chmod 0600 /etc/evechain/node-console.env

cat >/etc/systemd/system/evechain-node-console.service <<'EOF'
[Unit]
Description=Evechain Node Operator Agent
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=evechain
Group=evechain
WorkingDirectory=/opt/evechain/node
Environment=NODE_ENV=production
Environment=GIT_OPTIONAL_LOCKS=0
EnvironmentFile=/etc/evechain/node-console.env
Environment=EVECHAIN_CORE_PATH=/opt/evechain/core
Environment=EVECHAIN_NODE_DATA_DIR=/var/lib/evechain-node-console
Environment=EVECHAIN_NODE_DASHBOARD_HOST=127.0.0.1
Environment=EVECHAIN_NODE_DASHBOARD_PORT=8787
Environment=EVECHAIN_NODE_DASHBOARD_COOKIE_SECURE=true
ExecStart=/usr/bin/node /opt/evechain/node/server.mjs
Restart=on-failure
RestartSec=3
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadOnlyPaths=/opt/evechain/core /opt/evechain/node
ReadWritePaths=/var/lib/evechain-node-console
LockPersonality=true
RestrictSUIDSGID=true
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
[Install]
WantedBy=multi-user.target
EOF

curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | tee /etc/apt/sources.list.d/caddy-stable.list
apt-get update -y
apt-get install -y caddy

cat >/etc/caddy/Caddyfile <<EOF
{
  email evechainofficial@gmail.com
}

$PUBLIC_IPV4 {
  tls {
    issuer acme {
      profile shortlived
    }
  }
  encode zstd gzip
  reverse_proxy 127.0.0.1:8787
}

$PUBLIC_IPV4:9443 {
  tls {
    issuer acme {
      profile shortlived
    }
  }
  reverse_proxy 127.0.0.1:8080
}
EOF

ufw default deny incoming
ufw default allow outgoing
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 9000/tcp
ufw allow 9443/tcp
ufw --force enable

systemctl daemon-reload
systemctl enable --now evechain-node-console
systemctl enable --now caddy

if [[ "$BETA_CONFIGURED" == "true" && -f /etc/evechain/beta/genesis.json && -f /etc/evechain/beta/network-manifest.json ]]; then
  post_status verifying_beta_network "Verifying the canonical Beta genesis against Core."
  set -a
  # shellcheck disable=SC1091
  source /etc/evechain/node-console.env
  set +a
  /opt/evechain/core/target/release/evechain-node verify-genesis --genesis-file /etc/evechain/beta/genesis.json
  post_status creating_node_identity "Provisioning a non-signing Beta full-node identity."
  sudo -u evechain env \
    EVECHAIN_CORE_PATH=/opt/evechain/core \
    EVECHAIN_NODE_DATA_DIR=/var/lib/evechain-node-console \
    EVECHAIN_NODE_PUBLIC_HOST="$PUBLIC_IPV4" \
    EVECHAIN_NODE_PUBLIC_API_URL="https://$PUBLIC_IPV4:9443" \
    EVECHAIN_DEPLOYMENT_ID="$DEPLOYMENT_ID" \
    EVECHAIN_BETA_NETWORK_ID="$BETA_NETWORK_ID" \
    EVECHAIN_BETA_GENESIS_FILE=/etc/evechain/beta/genesis.json \
    EVECHAIN_BETA_GENESIS_COMMITMENT="$BETA_GENESIS_COMMITMENT" \
    EVECHAIN_BETA_MANIFEST_FILE=/etc/evechain/beta/network-manifest.json \
    EVECHAIN_BETA_MANIFEST_HASH="$BETA_MANIFEST_HASH" \
    EVECHAIN_BETA_MANIFEST_SEQUENCE="$BETA_MANIFEST_SEQUENCE" \
    /usr/bin/node /opt/evechain/node/scripts/bootstrap-beta-node.mjs
  post_status waiting_for_sync "The non-signing Beta node has started. Waiting for its live network health and synchronization."
  sleep 8
  for attempt in $(seq 1 30); do
    if curl --silent --show-error --fail --max-time 15 "https://$PUBLIC_IPV4/api/healthz" >/dev/null; then break; fi
    if [[ "$attempt" -eq 30 ]]; then fail_bootstrap NODE_AGENT_HEALTH_FAILED "The Node Agent health endpoint did not become reachable over HTTPS."; fi
    sleep 10
  done
  post_status waiting_for_sync "Node Agent and Beta node are running. The node is awaiting network synchronization and manifest approval."
else
  curl --silent --show-error --fail --max-time 20 "https://$PUBLIC_IPV4/api/healthz" >/dev/null || \
    fail_bootstrap NODE_AGENT_HEALTH_FAILED "The Node Agent health endpoint did not become reachable over HTTPS."
  post_status waiting_for_beta_trust "The VM, Core binary and Node Agent are ready. Beta activation is waiting for the canonical network trust package."
fi

trap - EXIT
logger -t evechain-bootstrap "Deployment $DEPLOYMENT_ID bootstrap completed. Node Agent: https://$PUBLIC_IPV4"
