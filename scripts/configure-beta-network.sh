#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
usage() {
  echo "Usage: sudo bash scripts/configure-beta-network.sh <genesis.json> <network-manifest.json> <published-network-id> <published-genesis-commitment> <published-manifest-hash> <published-manifest-sequence>" >&2
  exit 2
}
[[ "$#" -eq 6 ]] || usage
[[ "$EUID" -eq 0 ]] || { echo "Run this helper with sudo." >&2; exit 1; }
source_genesis="$(realpath "$1")"
source_manifest="$(realpath "$2")"
expected_network_id="$3"
expected_commitment="${4,,}"
expected_manifest_hash="${5,,}"
expected_manifest_sequence="$6"
core_path="${EVECHAIN_CORE_PATH:-/opt/evechain/core}"
node_bin="${EVECHAIN_NODE_BIN:-$core_path/target/release/evechain-node}"
env_file="${EVECHAIN_NODE_CONSOLE_ENV_FILE:-/etc/evechain/node-console.env}"
destination="/etc/evechain/beta"
[[ -f "$source_genesis" && ! -L "$1" ]] || { echo "Genesis input must be a regular file." >&2; exit 1; }
[[ -f "$source_manifest" && ! -L "$2" ]] || { echo "Manifest input must be a regular file." >&2; exit 1; }
[[ -s "$source_genesis" && $(stat -c %s "$source_genesis") -le 5242880 ]] || { echo "Genesis file must be non-empty and no larger than 5 MiB." >&2; exit 1; }
[[ -s "$source_manifest" && $(stat -c %s "$source_manifest") -le 2097152 ]] || { echo "Manifest file must be non-empty and no larger than 2 MiB." >&2; exit 1; }
[[ "$expected_network_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$ ]] || { echo "Published network ID is malformed." >&2; exit 1; }
[[ "$expected_commitment" =~ ^[a-f0-9]{64}$ ]] || { echo "Published genesis commitment must be exactly 64 hexadecimal characters." >&2; exit 1; }
[[ "$expected_manifest_hash" =~ ^[a-f0-9]{64}$ ]] || { echo "Published manifest hash must be exactly 64 hexadecimal characters." >&2; exit 1; }
[[ "$expected_manifest_sequence" =~ ^[1-9][0-9]{0,17}$ ]] || { echo "Published manifest sequence must be a positive integer." >&2; exit 1; }
[[ -x "$node_bin" ]] || { echo "evechain-node binary not found or not executable: $node_bin" >&2; exit 1; }
[[ -f "$env_file" && ! -L "$env_file" ]] || { echo "Node Console environment file not found: $env_file. Run setup-first-run.sh first." >&2; exit 1; }
getent group evechain >/dev/null || { echo "The evechain service group does not exist." >&2; exit 1; }
install -d -o root -g evechain -m 0750 "$destination"
genesis_target="$destination/genesis.json"
manifest_target="$destination/network-manifest.json"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp -- "$source_genesis" "$tmp/genesis.json"
cp -- "$source_manifest" "$tmp/network-manifest.json"
chmod 0600 "$tmp/genesis.json" "$tmp/network-manifest.json"
"$node_bin" verify-genesis --genesis-file "$tmp/genesis.json" > "$tmp/genesis-report.json"
"$node_bin" verify-manifest --genesis-file "$tmp/genesis.json" --manifest-file "$tmp/network-manifest.json" > "$tmp/manifest-report.json"
python3 - "$tmp/genesis-report.json" "$tmp/manifest-report.json" "$tmp/network-manifest.json" "$expected_network_id" "$expected_commitment" "$expected_manifest_hash" "$expected_manifest_sequence" <<'PY'
import ipaddress, json, re, sys
genesis_path, report_path, manifest_path, expected_network_id, expected_commitment, expected_hash, expected_sequence = sys.argv[1:]
genesis_report = json.load(open(genesis_path, encoding="utf-8"))
manifest_report = json.load(open(report_path, encoding="utf-8"))
manifest = json.load(open(manifest_path, encoding="utf-8"))
if genesis_report.get("valid") is not True or str(genesis_report.get("profile", "")).upper() != "BETA":
    raise SystemExit("Core did not verify the canonical BETA genesis.")
if genesis_report.get("network_id") != expected_network_id:
    raise SystemExit("Genesis network ID does not match the independent pin.")
if str(genesis_report.get("genesis_commitment", "")).lower() != expected_commitment:
    raise SystemExit("Genesis commitment does not match the independent BLAKE3 pin.")
if int(genesis_report.get("active_signers", 0)) < 4:
    raise SystemExit("Beta genesis must contain at least four active signers.")
if not 6667 <= int(genesis_report.get("quorum_threshold_bps", 0)) <= 10000:
    raise SystemExit("Genesis quorum is outside the supported BFT range.")
if manifest_report.get("valid") is not True:
    raise SystemExit("Core did not verify the quorum-signed NetworkManifest v2.")
if manifest_report.get("network_id") != expected_network_id or str(manifest_report.get("genesis_commitment", "")).lower() != expected_commitment:
    raise SystemExit("Signed manifest is bound to a different Beta network identity.")
if str(manifest_report.get("manifest_hash", "")).lower() != expected_hash:
    raise SystemExit("Core-computed BLAKE3 manifest hash does not match the independent pin.")
if str(manifest_report.get("sequence")) != expected_sequence:
    raise SystemExit("Signed manifest sequence does not match the independent pin.")
if int(manifest_report.get("rpc_provider_count", 0)) < 2 or int(manifest_report.get("bootstrap_peer_count", 0)) < 2:
    raise SystemExit("Signed manifest requires at least two RPC providers and two bootstrap peers.")
if manifest.get("manifest_version") != 2 or str(manifest.get("profile", "")).upper() != "BETA":
    raise SystemExit("Only NetworkManifest v2 for BETA can be installed.")
peers = manifest.get("bootstrap_peers")
if not isinstance(peers, list) or len(peers) < 2:
    raise SystemExit("Signed manifest bootstrap_peers must contain at least two entries.")
seen = set()
for peer in peers:
    if not isinstance(peer, str) or any(ord(ch) < 32 for ch in peer):
        raise SystemExit("Signed bootstrap peers must be non-empty strings.")
    parts = peer.split("/")
    if len(parts) != 7 or parts[0] != "" or any(not x for x in parts[1:]):
        raise SystemExit("Invalid signed bootstrap multiaddress structure.")
    proto = parts[1:]
    if proto[0] not in ("dns4", "ip4") or proto[2] != "tcp" or proto[4] != "p2p":
        raise SystemExit("Signed bootstrap peer must use /dns4|ip4/HOST/tcp/PORT/p2p/PEER_ID.")
    if proto[0] == "dns4":
        host = proto[1].lower()
        if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+", host):
            raise SystemExit("Bootstrap DNS hostname is malformed.")
        if host in ("localhost", "example.com", "example.org", "example.net") or host.endswith((".local", ".localhost", ".internal", ".example", ".test")):
            raise SystemExit("Bootstrap peer uses a reserved DNS hostname.")
    else:
        ip = ipaddress.ip_address(proto[1])
        if not isinstance(ip, ipaddress.IPv4Address) or not ip.is_global:
            raise SystemExit("Bootstrap peer IP must be globally routable IPv4.")
    if not proto[3].isdigit() or not 1 <= int(proto[3]) <= 65535:
        raise SystemExit("Bootstrap peer TCP port is invalid.")
    if not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{20,100}", proto[5]):
        raise SystemExit("Bootstrap peer has no valid base58 Peer ID.")
    if peer in seen:
        raise SystemExit("Signed bootstrap peers contain duplicates.")
    seen.add(peer)
print(json.dumps({"network_id":genesis_report["network_id"],"genesis_commitment":genesis_report["genesis_commitment"],"manifest_hash":manifest_report["manifest_hash"],"manifest_sequence":manifest_report["sequence"],"active_signers":genesis_report["active_signers"],"quorum_threshold_bps":genesis_report["quorum_threshold_bps"],"rpc_providers":manifest_report["rpc_provider_count"],"bootstrap_peers":len(peers)},indent=2))
PY
if [[ -e "$genesis_target" || -e "$manifest_target" ]]; then
  if [[ -f "$genesis_target" && -f "$manifest_target" && ! -L "$genesis_target" && ! -L "$manifest_target" ]] &&
     cmp -s "$tmp/genesis.json" "$genesis_target" && cmp -s "$tmp/network-manifest.json" "$manifest_target"; then
    echo "Identical canonical Beta artifacts are already installed; preserving them."
  else
    echo "Different canonical Beta trust artifacts already exist; refusing to replace network identity." >&2
    exit 1
  fi
else
  install -o root -g evechain -m 0640 "$tmp/genesis.json" "$genesis_target"
  install -o root -g evechain -m 0640 "$tmp/network-manifest.json" "$manifest_target"
fi
env_tmp="$(mktemp "$env_file.XXXXXX")"
awk '
  !/^[[:space:]]*EVECHAIN_BETA_NETWORK_ID=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_GENESIS_FILE=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_GENESIS_COMMITMENT=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_FILE=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_HASH=/ &&
  !/^[[:space:]]*EVECHAIN_BETA_MANIFEST_SEQUENCE=/
' "$env_file" > "$env_tmp"
cat >> "$env_tmp" <<EOF

EVECHAIN_BETA_NETWORK_ID=$expected_network_id
EVECHAIN_BETA_GENESIS_FILE=$genesis_target
EVECHAIN_BETA_GENESIS_COMMITMENT=$expected_commitment
EVECHAIN_BETA_MANIFEST_FILE=$manifest_target
EVECHAIN_BETA_MANIFEST_HASH=$expected_manifest_hash
EVECHAIN_BETA_MANIFEST_SEQUENCE=$expected_manifest_sequence
EOF
chown root:root "$env_tmp"
chmod 0600 "$env_tmp"
mv "$env_tmp" "$env_file"
echo "Canonical Beta genesis and quorum-signed NetworkManifest v2 installed and independently pinned."
echo "Restart Node Console: sudo systemctl restart evechain-node-console"
