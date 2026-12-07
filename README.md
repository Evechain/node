# Evechain Node Console

A self-hosted operator console for creating and operating a real Evechain **Beta Full Node**.

The console provides a web interface over a local control service. It provisions a non-signing node identity using the official Evechain Core onboarding script, verifies the canonical Beta genesis and signed discovery manifest with the Core CLI, starts the actual evechain-node run process, and exposes runtime health, synchronization, logs and lifecycle controls.

This is operator software, not a simulated dashboard or a hosted node service.

## Scope

The first release deliberately manages **one non-signing Full Node per Linux host**.

It can:

- Validate the local Core source checkout, compiled node CLI and build provenance.
- Verify the supplied shared Beta genesis with evechain-node verify-genesis.
- Require two distinct public bootstrap multiaddresses containing real Peer IDs.
- Generate a unique encrypted node identity using scripts/provision-independent-rpc-node.sh.
- Start and supervise the real evechain-node run process.
- Keep node storage persistent across controller restarts and host reboots when the controller is installed as a systemd service.
- Report node health, readiness, current height, connected peers, state root and consensus status when the node API provides them.
- Gracefully start, stop and restart the node and inspect its logs.
- Verify a quorum-signed NetworkManifest v2 and install it only when it registers this exact node identity and HTTPS RPC endpoint.

It does **not** create a new public genesis, invent bootstrap peers, change signer membership, create signer keys, enable consensus signing, or claim that an unapproved RPC provider is part of the public discovery set.

## Architecture

~~~~text
Browser
  |
  | same-origin authenticated session
  v
Evechain Node Console (127.0.0.1:8787)
  |
  +-- Core CLI: verify-genesis / verify-manifest
  |
  +-- Core provisioning script:
  |     scripts/provision-independent-rpc-node.sh
  |
  +-- encrypted node identity + protected passphrase file
  |
  +-- evechain-node --config node.toml run
        |
        +-- libp2p P2P listener (public TCP)
        +-- local HTTP/WebSocket API (127.0.0.1 only)
        +-- persistent ledger storage
~~~~

The dashboard server is separate from Evechain Core. Core remains the protocol implementation and source of truth. The console does not implement its own consensus, storage, genesis or signing logic.

## Requirements

Run the console on the Linux host that will run the Evechain node.

- Linux with systemd recommended.
- Node.js 22 or later.
- Git.
- Rust stable toolchain and Cargo, matching the Core repository toolchain.
- A clean, reviewed Evechain/core checkout.
- Docker is not required by this controller; it starts the native Core node binary.
- A public DNS hostname and a reachable TCP P2P port.
- A TLS reverse proxy for the public RPC endpoint (Caddy is used in the example below).
- The canonical shared Beta genesis and at least two real bootstrap peer multiaddresses supplied by the Beta network operators.

**Core release gate:** build only from a Core commit whose GitHub CI, platform checks and four-node acceptance run have passed. A successful local cargo build is not a substitute for those checks. The Core main revision was observed failing Rust compilation and other CI jobs during initial development of this console; do not assume that a newer checkout is ready until its actual checks are green.

## Install

Keep the Core and node-console repositories in separate directories. For example:

~~~~bash
sudo mkdir -p /opt/evechain
sudo chown "$USER":"$USER" /opt/evechain

git clone https://github.com/Evechain/core.git /opt/evechain/core
git clone https://github.com/Evechain/node.git /opt/evechain/node

# Use a dedicated, unprivileged account for the node and control plane.
sudo useradd --system --create-home --home-dir /var/lib/evechain --shell /usr/sbin/nologin evechain

# The service account owns both checkouts and its persistent operator data.
sudo chown -R evechain:evechain /opt/evechain
sudo install -d -o evechain -g evechain -m 0700 /var/lib/evechain-node-console

# Generate the admin password once. The command displays it once only.
sudo -u evechain env EVECHAIN_NODE_DATA_DIR=/var/lib/evechain-node-console \
  npm --prefix /opt/evechain/node run setup-admin
~~~~

setup-admin generates a high-entropy admin password, stores only its scrypt hash under the data directory and displays the password once. Save it in a password manager. Do not paste it into shell scripts, commit it, or share it.

Set the Core checkout path and build the matching node binary:

~~~~bash
export EVECHAIN_CORE_PATH=/opt/evechain/core

# First check the exact Core commit's GitHub Actions and acceptance results.
# Checkout a reviewed, green commit before building.
git -C "$EVECHAIN_CORE_PATH" status --short
git -C "$EVECHAIN_CORE_PATH" rev-parse HEAD

sudo -u evechain env EVECHAIN_CORE_PATH=/opt/evechain/core \
  npm --prefix /opt/evechain/node run build:core
~~~~

The build helper refuses a dirty Core checkout, compiles evechain-node from that exact checkout, checks that the required Beta onboarding CLI commands exist, reads the Core protocol version and records local build provenance beside the binary. The console checks this record and the current Git commit before allowing provisioning.

Start the console:

~~~~bash
sudo -u evechain env EVECHAIN_CORE_PATH=/opt/evechain/core \
EVECHAIN_NODE_DATA_DIR=/var/lib/evechain-node-console \
npm --prefix /opt/evechain/node start
~~~~

Open http://127.0.0.1:8787 on the host.

### Remote administration

The web control plane binds to loopback by default. From your own computer, open an SSH tunnel:

~~~~bash
ssh -L 8787:127.0.0.1:8787 user@YOUR_SERVER
~~~~

Then open http://127.0.0.1:8787 in your browser. Do not expose port 8787 directly to the Internet.

The optional remote bind requires both EVECHAIN_NODE_DASHBOARD_ALLOW_REMOTE=true and an EVECHAIN_NODE_DASHBOARD_PUBLIC_URL beginning with https://. Put the console behind a properly authenticated HTTPS reverse proxy and firewall it to trusted administrators. The console has its own password authentication, same-origin write checks, HttpOnly/SameSite cookies, login throttling and no CORS allowance; these controls do not make an unrestricted public control plane safe.

## Prepare the host network

Choose a public hostname for the node, for example node-west.yourdomain.tld, and a separate HTTPS RPC hostname, for example rpc-west.yourdomain.tld.

Create DNS records pointing to the node host. Permit:

| Port | Protocol | Purpose |
|---|---|---|
| 9000 (or your chosen P2P port) | TCP | Evechain libp2p peer transport |
| 80 | TCP | TLS certificate issuance/renewal for the reverse proxy |
| 443 | TCP | Public HTTPS/WSS RPC |

The node's HTTP API binds to 127.0.0.1 on the selected local API port (default 8080). It is not directly exposed to the Internet.

### Caddy example for the RPC endpoint

Install Caddy on the host and configure the RPC hostname to reverse-proxy to the node's loopback API:

~~~~caddyfile
rpc-west.yourdomain.tld {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8080
}
~~~~

Caddy obtains and renews the HTTPS certificate when DNS and inbound ports are correct. Test the public HTTPS endpoint before or immediately after node startup. The HTTPS URL entered into the console must be the public origin, e.g. https://rpc-west.yourdomain.tld.

The controller sets the node API bind to loopback and marks the API as reverse-proxy TLS terminated. It does not take over an existing Caddy/Nginx installation or modify the host firewall automatically.

## Create a real Beta node

Before opening the wizard, obtain these materials from the canonical Beta network operators:

1. The exact shared genesis.json and its independently verified digest/commitment.
2. At least two distinct public bootstrap peer multiaddresses, each including the real libp2p Peer ID.
3. The permanent Beta network ID and protocol release.
4. A DNS hostname and HTTPS RPC origin configured for this host.

The genesis must be the canonical shared Beta genesis. The console rejects SANDBOX/LIVE profiles and local/lab Beta IDs. Core's verify-genesis must approve the genesis and its active signer set.

In the dashboard:

1. Enter a unique operator ID and node display name.
2. Enter the public P2P hostname and the public HTTPS RPC URL.
3. Choose a public P2P TCP port and a local API port. The local API remains bound to loopback.
4. Upload the canonical shared Beta genesis.
5. Paste at least two approved bootstrap multiaddresses.
6. Enter and confirm a strong node-key passphrase (minimum 20 characters).
7. Run **Validate configuration**. The controller checks the host ports, network inputs, Core build and genesis verification.
8. Review the validation report and warnings, then choose **Create and start node**.

The controller creates a private per-operator directory under the configured data directory, stores the passphrase in an owner-only file, invokes Core's official independent RPC provisioning script and writes the verified runtime configuration. It generates a node identity only; no signer key is created.

The node is then started with the exact shared genesis, the host's own identity, the approved bootstrap peers, a private local API bind and signer mode explicitly disabled.

## Register the node as an approved provider

Starting and synchronizing a node does not automatically make it an approved public RPC provider.

After this node has a stable public node ID, Peer ID and HTTPS URL, send the **public** provider record from the Network Identity page to the Beta network coordinator. Do not send the encrypted key file or passphrase.

The authorized signers must assemble and sign a new NetworkManifest v2 that registers this exact tuple:

- HTTPS RPC URL.
- Operator ID.
- Node ID.
- Peer ID.

The manifest must verify against the canonical genesis, active signer set and genesis quorum and include at least two distinct bootstrap peers and the required independent RPC providers.

When the quorum-signed file is returned, open **Operations → Register this RPC provider**, select the manifest and choose **Verify and install manifest**. The controller runs Core's verify-manifest command and independently checks that the manifest registers this exact URL/operator/node/peer identity. It refuses a manifest for another node, genesis or signer set. The verified manifest is supplied through EVECHAIN_NETWORK_MANIFEST_FILE on the node's next start.

Until this is completed, the dashboard will show **Registration pending**. Direct P2P connectivity using the configured bootstrap peers may work, but do not advertise the node as an approved provider.

## Operate the node

The Overview page reads the local node API and displays the reported runtime status, height, peer count, node identity, network ID, protocol and genesis commitment.

The Operations page provides:

- Start.
- Graceful stop (SIGTERM; no automatic force-kill).
- Restart.
- Recent node logs.
- Signed manifest verification and installation.

A node process is detached from the dashboard process. Restarting the web controller does not stop an operating node. When the controller starts, it checks its saved desired state and resumes a previously running node if its PID is no longer alive. Install the controller as a systemd service if automatic recovery after host reboot is required.

A successful /healthz response is not proof of synchronization or finality. Compare the node's /v1/network/status height and state root with trusted independent peers at the same finalized height. Also inspect /readyz, /v1/consensus/status and /v1/ledger/proofs.

## Run the console under systemd

Copy systemd/evechain-node-console.service to /etc/systemd/system/, adjust the User, Group, Core path and Node installation path, then:

~~~~bash
sudo systemctl daemon-reload
sudo systemctl enable --now evechain-node-console
sudo systemctl status evechain-node-console
~~~~

The example unit uses KillMode=process so restarting the dashboard does not inadvertently terminate the separately supervised node process. Use the dashboard's graceful Stop control before planned maintenance. The service writes operator state under /var/lib/evechain-node-console; keep that directory persistent and protected.

## Data and key custody

The default data directory is ./data in this repository. Set EVECHAIN_NODE_DATA_DIR to a persistent absolute path for service installations.

Private material is kept outside Git:

~~~~text
data/
├── admin.json
└── node/
    └── <operator-id>/
        ├── node-passphrase                 # PRIVATE, mode 0600
        ├── operator-state.json             # PRIVATE paths and runtime state
        ├── genesis.json                    # public network artifact
        ├── node.toml
        ├── node.log
        ├── ledger/                         # persistent Evechain storage
        ├── network-manifest.json           # public, only after approval
        └── identity/
            ├── node-identity.json          # encrypted private key envelope
            ├── node-public.json            # public metadata
            └── provider-public.json        # safe-to-share provider record
~~~~

The node key is encrypted, but the passphrase file is a secret that unlocks it. Restrict the data directory and its backups to the node operator. Back up the encrypted identity, passphrase and ledger using a consistent, access-controlled procedure. Keep recovery copies separate from the server. The console deliberately does not expose private key download or export endpoints.

Do not delete the ledger directory or use a destructive volume cleanup as a routine troubleshooting step. Follow Core's node recovery guide for WAL or checkpoint problems.

## Security boundaries and current limitations

- Linux only; the node controller and Evechain node must run on the same host.
- One node per console installation; use a separate host and console for another independently operated provider.
- BETA profile only.
- Full Node role only; consensus signing is hard-disabled.
- The console does not create a genesis, create signers, change membership, run governance transitions, or configure Live.
- The console does not create DNS records or install/modify the host's TLS reverse proxy or firewall.
- A signed NetworkManifest v2 is an operator-governed approval artifact; the console cannot sign it on behalf of network signers.
- Network operation depends on real bootstrap peers, a valid canonical genesis, a compatible Core build and reachable infrastructure.

The dashboard is an administrative control plane. Keep it on loopback or behind a private authenticated HTTPS access layer. Do not expose its control API directly to the public Internet.

## Development

~~~~bash
npm test
npm run check
~~~~

The project uses Node.js built-ins and has no runtime npm dependencies. Tests cover input validation and public peer-address constraints. A real network acceptance test still requires the canonical Beta genesis, independent peers and a compatible Core binary.
