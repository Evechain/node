# Evechain Node

The primary product experience is **one-click cloud deployment of an Evechain Beta Full Node**. A new operator should be able to choose a supported provider, authorize their own cloud account, choose a server size and region, and let Evechain provision and configure the node on a VM billed directly to that operator by the selected provider.

Evechain should not require the visitor to already own a Linux server or install the Node Agent manually. The intended serverless deployment controller is the Cloudflare Worker; the actual Node Agent, Evechain Core binary, node identity, persistent ledger and P2P runtime run on the customer's VM.

**Implementation status:** the repository now implements real VM create, inspect and delete adapters for DigitalOcean and Hetzner Cloud, a provider-backed deployment controller, idempotent D1 records, authenticated bootstrap callbacks, and an Ubuntu cloud-init installer that builds the pinned Core binary and installs the Node Agent. The production Worker still needs a release of this source before the live website uses the controller. Only DigitalOcean and Hetzner are public-VM providers; Daytona is a sandbox runtime and Kaggle is a temporary notebook runtime, not a public P2P VPS. A machine can be provisioned while the Beta trust package is pending, but the shared Beta node will not start until the canonical genesis, commitment and seed peers are configured.

See [docs/CLOUD_PROVISIONING.md](docs/CLOUD_PROVISIONING.md) for the product architecture, provider adapter contract, trust boundaries and implementation sequence.

## Existing Node Agent

This repository also contains the Linux Node Agent and local node manager. These are the node-side components that the future cloud deployment flow will install automatically. They can still be run directly by an operator for development, testing or manual self-hosting, but connecting an already-running Agent is not the intended first-time public onboarding flow.

## What the console does

- First-run administrator setup with a one-time bootstrap token and a password hash stored using scrypt.
- Validates the local Core source checkout, node binary, protocol version, CLI capabilities and build provenance.
- Verifies the server-pinned shared Beta genesis with Core's \`verify-genesis\` command.
- Checks the independently published network ID and BLAKE3 genesis commitment against that Core verification.
- Loads the approved bootstrap peer list from protected server-side files. A browser cannot submit or replace canonical network identity artifacts.
- Provisions an encrypted non-signing node identity with Core's \`scripts/provision-independent-rpc-node.sh\`.
- Starts the real \`evechain-node\` runtime with signer mode disabled and persistent ledger storage.
- Displays local node status, readiness, height, peer count, state root, public identity and runtime logs when those values are exposed by Core.
- Starts, gracefully stops and restarts the node.
- Verifies a quorum-signed NetworkManifest v2 and installs it only when it registers this exact RPC URL, operator ID, node ID and Peer ID.

It does not invent a network ID or peers, create signer keys, enable consensus signing, change signer membership, approve its own provider record, or launch Live.

## Deployment model

The Node Agent is a Linux API service, not a static website. The React/Next.js portal lives in the `app/` directory and is hosted separately on the Evechain Cloudflare Worker. The Agent exposes its authenticated API for the portal to connect to.

~~~~text
Browser
  |
  | HTTPS: https://node.evechain.org
  v
Caddy reverse proxy
  |
  +---- 127.0.0.1:8787
  |       Evechain Node Console
  |         |
  |         +-- first-run administrator / authenticated operator UI
  |         +-- Core verify-genesis / verify-manifest
  |         +-- independent RPC identity provisioning
  |         +-- real node process lifecycle
  |
  +---- 127.0.0.1:8080
          Evechain node HTTP/WebSocket API

Public P2P:
  p2p.node.evechain.org:9000/tcp
          |
          +-- evechain-node libp2p listener

Persistent host storage:
  /var/lib/evechain-node-console/
  /etc/evechain/beta/
  /opt/evechain/core/
~~~~

A static host cannot run the node process or maintain its ledger. The target deployment flow uses the Cloudflare Worker as a serverless control plane to create the user's VM through that provider's API, then the VM runs the Node Agent and node runtime. Manual self-hosting of the Agent remains available for maintainers and operators who explicitly choose that route; it is not the primary newcomer onboarding path.

For the remote portal model, use the HTTPS Evechain Node Services portal and configure the Agent's protected environment file with the exact portal origin:

~~~~dotenv
EVECHAIN_NODE_ALLOWED_ORIGINS=https://portal.evechain.org
~~~~

The Agent uses an explicit CORS origin allowlist and short-lived bearer sessions; it does not rely on cross-site cookies. Wildcards are not accepted. The portal stores only the Agent origin in browser local storage and keeps the session token in page memory. After a page reload, the operator signs in again.

The browser portal can be shared, but the Node Agent, Core binary, node identity, ledger and P2P runtime belong to each operator. "Bring your own backend" means choosing where to run the official compatible Agent; an arbitrary third-party API cannot replace the Agent's Core and network verification.

See [docs/REMOTE_NODE_AGENT.md](docs/REMOTE_NODE_AGENT.md) for static portal, generic Linux and Docker deployment instructions. The supplied Linux Docker Compose configuration uses host networking so the loopback node API and public P2P listener retain the intended network boundaries.

## Requirements

Use a dedicated Linux VPS or physical server with persistent storage. The same host runs the console backend and the node it operates.

- Linux; Ubuntu 24.04 LTS or Debian 12 is a suitable starting point.
- Node.js 22 or later.
- Rust stable toolchain and Cargo as required by the selected Core revision.
- Git, Python 3, OpenSSL, and systemd.
- Evechain Core source checkout and a compiled compatible \`evechain-node\` binary.
- A public IPv4 address. The cloud installer configures short-lived HTTPS certificates for the assigned IP; operators may later attach a DNS hostname.
- Caddy or another maintained HTTPS reverse proxy.
- A persistent filesystem for the operator state, encrypted key, passphrase file and ledger.
- The canonical Beta genesis, independently published commitment and real approved bootstrap peers from the Beta launch operators.

Open inbound TCP ports 80 and 443 for the reverse proxy and TCP 9000 (or the selected P2P port) for libp2p. The node API and operator control API stay bound to loopback.

## Install on the Linux node host

The examples below use these paths:

- Core: \`/opt/evechain/core\`
- Console: \`/opt/evechain/node\`
- Private operator state: \`/var/lib/evechain-node-console\`
- Canonical Beta artifacts: \`/etc/evechain/beta\`

Create the service account and clone both repositories:

~~~~bash
sudo mkdir -p /opt/evechain
sudo chown "$USER":"$USER" /opt/evechain

git clone https://github.com/Evechain/core.git /opt/evechain/core
git clone https://github.com/Evechain/node.git /opt/evechain/node

sudo useradd --system --create-home --home-dir /var/lib/evechain --shell /usr/sbin/nologin evechain
sudo chown -R evechain:evechain /opt/evechain
sudo install -d -o evechain -g evechain -m 0700 /var/lib/evechain-node-console
~~~~

If the service account or repositories already exist, do not recreate or overwrite them. Confirm the ownership and paths first.

### Select and build a verified Core revision

The default Beta deployment pin is Core commit \`8ecbb32628cb4b69abbff043da7a252e528210e5\`, which adds a mandatory quorum-signed NetworkManifest v2 check to BETA startup and rejects unsigned peer overrides. The Node Agent also refuses other Core revisions for Beta operation. This security pin does not replace release acceptance: require the Rust, cross-platform, SDK and four-node acceptance workflows to pass before treating the revision as production-ready. Do not override it with an older Core SHA.

Check the exact source revision:

~~~~bash
git -C /opt/evechain/core status --short
git -C /opt/evechain/core rev-parse HEAD
~~~~

Build as the unprivileged Evechain service account:

~~~~bash
sudo -u evechain env EVECHAIN_CORE_PATH=/opt/evechain/core \
  npm --prefix /opt/evechain/node run build:core
~~~~

The build helper refuses a dirty Core worktree. It builds \`evechain-node\`, confirms that the required \`init-key\`, \`verify-genesis\` and \`verify-manifest\` CLI commands exist, and records the exact Core commit and protocol version beside the binary. The running console checks that the source revision still matches this build record.

A local build alone does not make a failed Core CI revision safe to deploy.

## Configure the dashboard hostname and HTTPS

Use these DNS names on the Linux node host:

| Hostname | Purpose | DNS mode |
|---|---|---|
| \`node.evechain.org\` | Operator dashboard | DNS-only recommended |
| \`rpc.node.evechain.org\` | Public HTTPS node API | DNS-only recommended |
| \`p2p.node.evechain.org\` | Direct libp2p TCP endpoint | DNS-only; raw TCP |

All records must resolve to the public IP of the Linux host. The P2P hostname must not be behind an HTTP-only proxy. If using Cloudflare, keep the P2P record DNS-only unless the account has an explicitly configured TCP proxy product for the selected port.

Install Caddy on the host. The supplied \`deploy/Caddyfile.node-console.example\` routes:

- \`node.evechain.org\` to \`127.0.0.1:8787\`.
- \`rpc.node.evechain.org\` to \`127.0.0.1:8080\`.

The node API listener is never bound directly to a public interface. Caddy obtains and renews the HTTPS certificates when the DNS records and inbound ports are correctly configured.

The public RPC URL entered in the wizard is \`https://rpc.node.evechain.org\`. Core's NetworkManifest v2 requires a public HTTPS origin and does not accept an arbitrary path prefix.

## Create the first administrator

The old login-only deployment required the server administrator to run a password-generation command before anyone could sign in. The first-run flow now provides a dedicated setup screen, protected by a random one-time token.

After cloning the repositories and creating the \`evechain\` service account, run:

~~~~bash
sudo bash /opt/evechain/node/scripts/setup-first-run.sh node.evechain.org
~~~~

For an existing installation that stored its admin record under a non-default data directory, pass that exact directory as the second argument, for example `/opt/evechain/node/data`. The helper checks that directory before issuing a setup token. If an admin record already exists there, it preserves the record, configures the dashboard environment and does not create another first-run token. Use the same directory argument with the recovery helper when resetting that administrator.

The helper creates \`/etc/evechain/node-console.env\` with mode \`0600\`, generates a 256-bit random setup token, and prints the token once. It also configures the dashboard's public HTTPS URL and secure-cookie setting. It does not create an administrator password.

Do not share or commit the token. The systemd service reads this protected environment file. On the first visit to \`https://node.evechain.org\`, the UI presents **Create your administrator**. Paste the one-time token, choose an administrator password of at least 20 characters, and confirm it.

After the administrator is created, remove the setup token from the server environment file and restart the service:

~~~~bash
sudo sed -i '/^EVECHAIN_NODE_SETUP_TOKEN=/d' /etc/evechain/node-console.env
sudo systemctl restart evechain-node-console
~~~~

The restart clears the in-memory browser session; sign in again with the administrator password you created. The password is stored only as a scrypt hash in \`/var/lib/evechain-node-console/admin.json\`. The setup endpoint refuses to create a second administrator.

If the setup screen says the backend is unavailable, the domain is not reaching the Node Console service. Check the Caddy routing and the service status rather than guessing an admin password.

### Recover access when an administrator already exists

If this host already has an `admin.json` record but the original password is unknown, the login screen can show **Forgot administrator password?** only after the server operator issues a fresh recovery token:

~~~~bash
sudo bash /opt/evechain/node/scripts/issue-admin-recovery-token.sh
~~~~

The helper writes a new random token into the protected system environment file and restarts the running console. Enter the token through the recovery form and choose a new administrator password. The same token is recorded as consumed and cannot be reused.

After recovery, remove the token and restart the service:

~~~~bash
sudo sed -i '/^EVECHAIN_NODE_ADMIN_RECOVERY_TOKEN=/d' /etc/evechain/node-console.env
sudo systemctl restart evechain-node-console
~~~~

This recovery process requires root access to the Linux host. A browser user cannot issue their own recovery token or reset an administrator without the operator's involvement.

## Install and start the services

Install the supplied systemd unit and Caddy site:

~~~~bash
sudo cp /opt/evechain/node/systemd/evechain-node-console.service /etc/systemd/system/
sudo install -d -m 0755 /etc/caddy/Caddyfile.d
sudo cp /opt/evechain/node/deploy/Caddyfile.node-console.example /etc/caddy/Caddyfile.d/evechain-node.caddy
~~~~

Ensure the main Caddy file imports the site directory. Add this line at top level if it is not already present:

~~~~caddyfile
import /etc/caddy/Caddyfile.d/*.caddy
~~~~

Validate and start the services:

~~~~bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now evechain-node-console
sudo systemctl enable --now caddy
sudo systemctl status evechain-node-console
~~~~

Verify that the backend is running and that the public domain reaches it:

~~~~bash
curl -fsS http://127.0.0.1:8787/api/healthz
curl -fsS https://node.evechain.org/api/healthz
curl -fsS https://node.evechain.org/api/session
~~~~

These endpoints must return JSON. `/api/session` should report `adminConfigured` and `setupEnabled`; it must not return your website's HTML page. If the public request returns HTML or 404 while the local request works, the domain is still routed to static hosting instead of the Node Console service.

The console binds to \`127.0.0.1:8787\`. Keep port 8787 private. Caddy exposes only the HTTPS dashboard and the separate HTTPS node API. The unit uses a persistent state directory and runs under the unprivileged \`evechain\` account.

For routine remote administration, open \`https://node.evechain.org\`. Do not expose the Node Console port directly or enable its remote bind as a shortcut.

## Configure the canonical Beta network

**Only configure Beta after the independent launch ceremony has produced and published the canonical artifacts.** A local test genesis or the four-node CI fixture is not the public Beta network.

Obtain these items directly from the authorized Beta launch operators:

1. The canonical shared `genesis.json`.
2. The permanent published Beta network ID.
3. The independently published BLAKE3 commitment for that exact genesis.
4. The quorum-signed NetworkManifest v2 for that genesis, plus its Core-computed BLAKE3 manifest hash and approved sequence.

The manifest must meet Core's signer quorum, bind to the exact genesis identity and protocol, and contain at least two independent public RPC providers and two approved bootstrap peers. The signed `bootstrap_peers` array is the only bootstrap-peer source accepted by the Node Agent. Do not create an unsigned peer list, infer Peer IDs from hostnames, or edit the signed manifest.

Run the installer with the independently published pins:

~~~~bash
sudo bash /opt/evechain/node/scripts/configure-beta-network.sh \\
  /secure/path/genesis.json \\
  /secure/path/network-manifest.json \\
  <published-beta-network-id> \\
  <published-64-character-genesis-commitment> \\
  <published-64-character-manifest-hash> \\
  <published-manifest-sequence>
~~~~

The installer runs Core's `verify-genesis` and `verify-manifest` commands, verifies the signer quorum, compares the Core-computed genesis commitment and manifest hash to the independent pins, checks the sequence and signed peer structures, and installs read-only service-readable files under `/etc/evechain/beta`. It writes the identity, manifest path, hash and sequence to `/etc/evechain/node-console.env` with restrictive permissions. It refuses to replace a different installed genesis or manifest.

The Overview and Create Node pages report **Shared Beta configuration verified** only after Core verifies both artifacts. This confirms cryptographic network identity and manifest authenticity; it does not prove live peer reachability, ledger synchronization, or RPC-provider approval. A missing, expired, mismatched or invalid manifest blocks startup and node creation.

## Create a node from the dashboard

Once Core and the canonical Beta network show as ready, open \`https://node.evechain.org\` and sign in.

The operator workflow should require only:

1. A unique operator ID and a display name.
2. The public P2P hostname (pre-filled as \`p2p.node.evechain.org\`).
3. The public HTTPS RPC origin (pre-filled as \`https://rpc.node.evechain.org\`).
4. The P2P and local API ports (defaults: 9000 and 8080).
5. A strong node-key passphrase, entered twice.

Choose **Validate configuration**. The backend checks the Core build, server-pinned genesis and commitment, approved peer list and local port availability. Review the verified network identity and warnings, then choose **Create and start node**.

The controller provisions a non-signing encrypted node identity using Core's independent RPC provisioning script, writes the runtime configuration, creates persistent ledger storage and starts the real \`evechain-node\` process. It does not create a signer key. The node is a Full Node and consensus signing is explicitly disabled.

## Register the node as an approved RPC provider

A running and synchronized node is not automatically an approved public RPC provider.

After the node has a stable public Node ID, Peer ID and HTTPS RPC URL, share only the **public provider record** from the Network Identity page with the authorized Beta coordinator. Never send the encrypted node key or passphrase.

The signer quorum approves NetworkManifest v2 updates. Upload the next signed sequence in **Operations → Signed network manifest**; the Node Agent checks the sequence and previous-manifest hash against its persisted trust anchor, then verifies it against the canonical genesis. A manifest is usable for network discovery even when this node is not one of its approved RPC providers. The console marks **Manifest approved** only when the manifest also registers this exact HTTPS URL, operator ID, Node ID and Peer ID.

Until that approval is complete, the console shows **Registration pending**. Do not advertise the node as an approved RPC provider before the manifest is accepted.

## Operate and monitor

The Overview page displays the runtime state, local readiness, observed ledger height, peer count, node identity, network ID, protocol version and genesis commitment when returned by the node API.

The Operations page provides Start, graceful Stop, Restart, recent logs and signed manifest installation. Node data remains on the host when the dashboard process restarts.

A successful \`/healthz\` response is not proof of synchronization or finality. Compare height and state root with trusted independent peers at the same finalized height. Review \`/readyz\`, \`/v1/network/status\`, \`/v1/consensus/status\` and the ledger proof endpoints. Follow Core's node recovery guide for storage or WAL issues. Do not delete the ledger directory as a routine troubleshooting action.

## Data and key custody

Private material is stored outside Git under \`/var/lib/evechain-node-console\`. The identity key is encrypted, but its passphrase file can unlock it. Protect the complete data directory and its backups as secrets.

The canonical network artifacts are stored separately under \`/etc/evechain/beta\`. Their content is public, but their ownership and permissions prevent a dashboard user or other system account from replacing the pinned trust inputs.

Back up the encrypted identity, passphrase and persistent ledger using a consistent, access-controlled procedure. The console deliberately provides no private-key export endpoint.

## Current limits and launch gate

- Linux only for the Node Agent and node runtime; the static portal can be hosted separately.
- One non-signing Full Node per console installation.
- BETA only. No Live configuration or credentials are created.
- The console cannot create a genesis, create signers, change signer membership or complete governance transitions.
- The console does not create DNS records, change a cloud firewall, purchase a VPS or sign a NetworkManifest on behalf of the network operators.
- Real P2P, synchronization and provider approval require live independent network infrastructure and quorum authorization.
- Core's decentralisation stage gates must be closed with real deployment evidence before this can be described as a fully decentralized or production-ready network.

## Development and checks

~~~~bash
npm run check
npm test
~~~~

The Node Agent uses Node.js built-ins and has no runtime npm dependencies. CI checks syntax and unit tests on Ubuntu, Windows and macOS, plus a Linux HTTP integration test for first-run admin creation, login, API authorization and logout. The node manager itself currently targets Linux, which is where the actual node must run.
