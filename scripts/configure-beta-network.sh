#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  echo "Usage: sudo bash scripts/configure-beta-network.sh <genesis.json> <bootstrap-peers.json> <published-network-id> <published-genesis-commitment>" >&2
  exit 2
}

[[ "$#" -eq 4 ]] || usage
[[ "$EUID" -eq 0 ]] || { echo "Run this helper with sudo." >&2; exit 1; }

source_genesis="$(realpath "$1")"
source_peers="$(realpath "$2")"
expected_network_id="$3"
expected_commitment="${4,,}"
core_path="${EVECHAIN_CORE_PATH:-/opt/evechain/core}"
node_bin="${EVECHAIN_NODE_BIN:-$core_path/target/release/evechain-node}"
env_file="${EVECHAIN_NODE_CONSOLE_ENV_FILE:-/etc/evechain/node-console.env}"
destination="/etc/evechain/beta"

[[ -f "$source_genesis" && ! -L "$1" ]] || { echo "Genesis input must be a regular file." >&2; exit 1; }
[[ -f "$source_peers" && ! -L "$2" ]] || { echo "Bootstrap peer input must be a regular file." >&2; exit 1; }
[[ "$expected_network_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$ ]] || { echo "Published network ID is malformed." >&2; exit 1; }
[[ "$expected_commitment" =~ ^[a-f0-9]{64}$ ]] || { echo "Published genesis commitment must be exactly 64 hexadecimal characters." >&2; exit 1; }
[[ -x "$node_bin" ]] || { echo "evechain-node binary not found or not executable: $node_bin" >&2; exit 1; }
[[ -f "$env_file" && ! -L "$env_file" ]] || { echo "Node Console environment file not found: $env_file. Run setup-first-run.sh first." >&2; exit 1; }
getent group evechain >/dev/null || { echo "The evechain service group does not exist." >&2; exit 1; }

install -d -o root -g evechain -m 0750 "$destination"
genesis_target="$destination/genesis.json"
peers_target="$destination/bootstrap-peers.json"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp -- "$source_genesis" "$tmp/genesis.json"
cp -- "$source_peers" "$tmp/bootstrap-peers.json"

"$node_bin" verify-genesis --genesis-file "$tmp/genesis.json" > "$tmp/genesis-report.json"

python3 - "$tmp/genesis-report.json" "$tmp/bootstrap-peers.json" "$expected_network_id" "$expected_commitment" <<'PY'
import ipaddress
import json
import re
import sys

report_path, peers_path, expected_network_id, expected_commitment = sys.argv[1:]
report = json.loads(open(report_path, encoding="utf-8").read())
if report.get("valid") is not True:
    raise SystemExit("Core did not verify the supplied genesis.")
if str(report.get("profile", "")).upper() != "BETA":
    raise SystemExit("The supplied genesis is not BETA.")
if report.get("network_id") != expected_network_id:
    raise SystemExit("Genesis network ID does not match the independently published network ID.")
if str(report.get("genesis_commitment", "")).lower() != expected_commitment:
    raise SystemExit("Genesis commitment does not match the independently published BLAKE3 commitment.")
if int(report.get("active_signers", 0)) < 4:
    raise SystemExit("The shared Beta genesis must contain at least four active signers.")
if not 6667 <= int(report.get("quorum_threshold_bps", 0)) <= 10000:
    raise SystemExit("The shared Beta genesis quorum must be in the supported BFT range.")

peers = json.loads(open(peers_path, encoding="utf-8").read())
if not isinstance(peers, list) or len(peers) < 2:
    raise SystemExit("Bootstrap peer file must be a JSON array containing at least two peers.")

seen = set()
for peer in peers:
    if not isinstance(peer, str) or any(ord(ch) < 32 for ch in peer):
        raise SystemExit("Bootstrap peers must be non-empty strings.")
    components = peer.split("/")
    if len(components) != 7 or components[0] != "" or any(not part for part in components[1:]):
        raise SystemExit("Bootstrap peer multiaddresses must have one leading slash and no empty path segments.")
    parts = components[1:]
    if parts[0] not in ("dns4", "ip4") or parts[2] != "tcp" or parts[4] != "p2p":
        raise SystemExit("Invalid peer multiaddress: " + str(peer))
    if parts[0] == "dns4":
        host = parts[1].lower()
        if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+", host) or host in ("localhost", "example.com", "example.org", "example.net") or host.endswith((".local", ".localhost", ".internal", ".example", ".test")):
            raise SystemExit("Bootstrap peer must use a real public DNS hostname.")
    else:
        address = ipaddress.ip_address(parts[1])
        if not isinstance(address, ipaddress.IPv4Address) or not address.is_global:
            raise SystemExit("Bootstrap peer IP must be a globally routable IPv4 address.")
    if not parts[3].isdigit() or not 1 <= int(parts[3]) <= 65535:
        raise SystemExit("Bootstrap peer TCP port is invalid.")
    if not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{20,100}", parts[5]):
        raise SystemExit("Bootstrap peer must include its real base58 Peer ID.")
    if peer in seen:
        raise SystemExit("Bootstrap peer list contains duplicates.")
    seen.add(peer)

print(json.dumps({
    "network_id": report["network_id"],
    "genesis_commitment": report["genesis_commitment"],
    "active_signers": report["active_signers"],
    "quorum_threshold_bps": report["quorum_threshold_bps"],
    "bootstrap_peers": len(peers)
}, indent=2))
PY

if [[ -e "$genesis_target" || -e "$peers_target" ]]; then
  if [[ -f "$genesis_target" && -f "$peers_target" &&
        ! -L "$genesis_target" && ! -L "$peers_target" ]] &&
     cmp -s "$tmp/genesis.json" "$genesis_target" &&
     cmp -s "$tmp/bootstrap-peers.json" "$peers_target"; then
    echo "The identical canonical Beta genesis and peer list are already installed; preserving the original files."
  else
    echo "Different canonical Beta files already exist under $destination. Refusing to replace the network identity." >&2
    exit 1
  fi
else
  install -o root -g evechain -m 0640 "$tmp/genesis.json" "$genesis_target"
  install -o root -g evechain -m 0640 "$tmp/bootstrap-peers.json" "$peers_target"
fi

env_tmp="$(mktemp "$env_file.XXXXXX")"
awk '
  !/^[[:space:]]*EVECHAIN_BETA_NETWORK_ID=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_GENESIS_FILE=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_GENESIS_COMMITMENT=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE=/
' "$env_file" > "$env_tmp"
cat >> "$env_tmp" <<EOF

EVECHAIN_BETA_NETWORK_ID=$expected_network_id
EVECHAIN_BETA_GENESIS_FILE=$genesis_target
EVECHAIN_BETA_GENESIS_COMMITMENT=$expected_commitment
EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE=$peers_target
EOF
chown root:root "$env_tmp"
chmod 0600 "$env_tmp"
mv "$env_tmp" "$env_file"

echo
echo "Canonical Beta network files installed and verified."
echo "Genesis: $genesis_target"
echo "Bootstrap peers: $peers_target"
echo "Environment: $env_file"
echo
echo "Restart the Node Console so it loads the pinned network settings:"
echo "  sudo systemctl restart evechain-node-console"
