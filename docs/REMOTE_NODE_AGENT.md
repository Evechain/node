# Manual Node Agent Hosting (Advanced)

This guide documents the **manual self-hosting path** for maintainers and experienced operators who intentionally want to install and run the Node Agent on a Linux server themselves.

This is not the intended first-time public onboarding journey. The primary product direction is for a new operator to choose a supported cloud provider in the Evechain portal and let the serverless deployment controller create and configure a VM in that user's own cloud account. The provider bills the user directly. See [CLOUD_PROVISIONING.md](CLOUD_PROVISIONING.md) for that product architecture and its current implementation status.

Use this manual guide only when you specifically want to prepare the Linux host and Node Agent yourself, or need to troubleshoot an already deployed agent. Visitors who came to create a node should not be sent here as a prerequisite.

## Architecture

```text
Static operator portal (Cloudflare Pages, Netlify, GitHub Pages, or another static host)
          |
          | HTTPS + CORS allowlist + short-lived bearer session
          v
Operator-owned Node Agent (Linux host or Linux Docker host)
          |
          +-- Evechain Core binary and verified source checkout
          +-- node identity and encrypted key material
          +-- persistent ledger storage
          +-- P2P networking
          +-- local node API
```

The portal stores only the selected Agent origin in browser local storage. Administrator passwords are sent to the selected Agent over HTTPS. The Agent returns a random session token that the portal keeps in memory only; it is not written to local storage. A page reload requires a new sign-in. Sessions expire after 12 hours and are invalidated when the Agent process restarts.

The Agent does not accept arbitrary cross-origin callers. Operators must explicitly configure every permitted static portal origin using `EVECHAIN_NODE_ALLOWED_ORIGINS`. Wildcards are not supported. Remote portal access uses bearer sessions instead of cross-site cookies, so browser third-party-cookie restrictions do not affect authentication.

## Compatibility and trust boundary

"Bring your own backend" means operators may choose the infrastructure provider on which they run the official compatible Node Agent. It does **not** mean an arbitrary third-party API can provision a Beta node. The remote server must implement this repository's Node Agent API and run the compatible Evechain Core integration.

The operator controls:
- compute, storage, network access, DNS and TLS for their Agent and node;
- node identity generation and private-key custody;
- runtime lifecycle, backups, monitoring and operating costs.

Evechain's shared network governance continues to control:
- canonical Beta genesis and network ID;
- independently published genesis commitment;
- approved bootstrap peers and protocol compatibility;
- quorum-signed NetworkManifest and provider approval.

The Agent continues to fail closed when canonical Beta artifacts are missing or do not verify. A successful Agent connection is not proof that a node has synchronized or been approved as an RPC provider.

## Cloudflare Workers hosting

This repository includes a root-level `wrangler.jsonc` and `worker.mjs` for the Cloudflare Worker named `node`. The name intentionally matches the existing Cloudflare Workers service associated with this repository. The Worker serves only the static portal from `web/`; it does not attempt to run the Node.js Node Agent inside Cloudflare Workers.

Requests to `/api/*` are handled by the Worker and return a clear `NODE_AGENT_REQUIRED` response. The portal must connect to an operator's own compatible Node Agent URL for provisioning and node management. The static files, including `web/_headers`, are uploaded as Worker Static Assets.

The GitHub Actions workflow runs `wrangler deploy --dry-run` against the Wrangler configuration and static asset bundle. This compiles the Worker without deploying it or requiring Cloudflare credentials. Cloudflare Workers Builds performs the actual account deployment when its Git integration is enabled.

## Cloudflare Workers Builds settings

The repository includes a Wrangler entry point and static-asset binding, but Cloudflare Workers Builds also keeps its Git and deployment settings in the Cloudflare account. Those settings are not stored in `wrangler.jsonc` and cannot be changed by a Git commit.

For the existing Worker named `node`, verify its Cloudflare dashboard settings under **Workers & Pages → node → Settings → Build**:

- Repository: `Evechain/node`
- Production branch: `main`
- Root directory: repository root (`/` or blank/default)
- Build command: `npm run build` (optional; this runs the pinned Wrangler dry-run compile)
- Deploy command: `npm run deploy`
- Preview command: `npx wrangler preview` (or the account's supported preview command)
- Confirm the selected Workers Builds API token is active and belongs to the intended account.

The Wrangler config's `name` must remain `node`, matching the connected Cloudflare Worker. If GitHub Actions' `Validate Cloudflare Worker build` succeeds but Cloudflare's separate `Workers Builds: node` check fails, open the exact failed build in Cloudflare's **Deployment → Build history** and inspect its logs. Common account-side causes include an incorrect root directory, a missing/mismatched Wrangler config, an incorrect Worker name, or a stale/expired API token.

Do not put API tokens or other deployment credentials in this repository. GitHub Actions deliberately runs `npm run build` without credentials and does not deploy to the Cloudflare account.

## 1. Host the static portal separately

Publish the contents of the `web/` directory to an HTTPS static host. The included `web/_headers` file supplies browser security headers for static hosts that support the `_headers` convention (including Cloudflare Pages and Netlify).

Suggested Cloudflare Pages settings:
- Framework preset: None
- Build command: leave empty
- Build output directory: `web`
- Root directory: repository root

The static portal does not run Node.js, spawn Core, hold node keys, or provide the node-control API. At first visit, the operator enters their own Agent URL in **Connect to your Node Agent**.

If you self-host the portal and Agent on the same origin, the default origin can be used. For a separate static portal, configure its exact HTTPS origin on each Agent.

## 2. Prepare an operator-owned Linux host

The Node Agent and node runtime currently require Linux. A static host or serverless function is not a node host: it does not provide a durable process, persistent ledger volume and public inbound P2P listener.

Install Node.js 22 or later, Git, Bash, OpenSSL, Rust stable and the system build prerequisites documented by Evechain Core. Clone both repositories:

```bash
sudo mkdir -p /opt/evechain
sudo chown "$USER":"$USER" /opt/evechain
git clone https://github.com/Evechain/core.git /opt/evechain/core
git clone https://github.com/Evechain/node.git /opt/evechain/node
```

Use a reviewed Core commit whose required CI and four-node acceptance checks have passed. Do not assume that the current Core default branch or a release is automatically production-ready.

Build Core using this repository's provenance-checking helper:

```bash
cd /opt/evechain/node
EVECHAIN_CORE_PATH=/opt/evechain/core npm run build:core
```

Create the unprivileged service account and persistent data directory as described in the main README. Configure the canonical Beta genesis, commitment and approved bootstrap peers using `scripts/configure-beta-network.sh`. Do not invent or locally regenerate shared network artifacts.

## 3. Permit the static portal origin

Add the exact portal origin to the protected Agent environment file, for example:

```dotenv
EVECHAIN_NODE_ALLOWED_ORIGINS=https://portal.evechain.org
```

For multiple portals, separate exact origins with commas. Do not include a path or trailing slash. The server rejects non-HTTPS allowlist entries and does not support wildcards.

Keep the Agent bound to loopback behind a TLS reverse proxy. Do not expose port 8787 directly. The reverse proxy should route the Agent hostname to `127.0.0.1:8787`; the RPC hostname should separately route to the node API on `127.0.0.1:8080`. The P2P hostname must resolve directly to the operator host and the selected TCP P2P port must be reachable.

Restart the Agent after changing its environment file. Open the static portal over HTTPS, enter the Agent's HTTPS origin (for example `https://node.operator-domain.tld`), then sign in or complete first-run setup on that Agent.

### Remote API behavior

- The browser first performs a CORS preflight for the authorization header.
- The Agent returns CORS headers only for the same origin or an exact configured portal origin.
- Login, first-run setup and recovery return a random bearer session token.
- Protected API requests send `Authorization: Bearer <session-token>`.
- No cross-site cookie is required. The token is kept in page memory only and is cleared on logout or reload.
- A CORS failure normally means the portal origin is missing from `EVECHAIN_NODE_ALLOWED_ORIGINS`, the Agent URL is wrong, or the TLS/proxy configuration is incomplete.

## 4. Docker deployment on a Linux host

Docker is an alternative packaging option for the same operator-owned Agent; it does not remove the need for a persistent Linux host or a verified Core build. The supplied Compose deployment uses Linux host networking so the Agent and node can keep their loopback API listeners and the P2P listener can bind directly to the host network.

Prepare these host directories:
- `/opt/evechain/core`: verified Core checkout and compiled binary;
- `deploy/beta/`: canonical Beta `genesis.json` and `bootstrap-peers.json`;
- `deploy/data/`: persistent Agent state, private node identity and ledger.

Copy `deploy/node-console.env.docker.example` to `deploy/node-console.env`, fill in the real values supplied by the Beta launch operators, generate the one-time setup token and configure your portal origin. Protect the file:

```bash
chmod 600 deploy/node-console.env
mkdir -p deploy/data deploy/beta
```

The container runs as UID/GID 10001. Ensure the persistent data directory is writable by that account. If needed:

```bash
sudo chown -R 10001:10001 deploy/data
```

Build and start:

```bash
docker compose -f deploy/docker-compose.yml build
docker compose -f deploy/docker-compose.yml up -d
docker compose -f deploy/docker-compose.yml logs -f evechain-node-agent
```

The Compose file uses `network_mode: host`, which is intended for a Linux Docker host. It does not publish ports itself. Keep the Agent and node API on loopback, route HTTPS through a host TLS proxy, and allow the P2P TCP port through the host firewall. Do not use this host-network configuration as-is on Docker Desktop for macOS or Windows.

The host-mounted Core checkout must be readable/executable by the container user and its build provenance record must name the in-container path `/opt/evechain/core/target/release/evechain-node`. The host paths and file permissions must be set before starting the container. Copy the verified `genesis.json` and `bootstrap-peers.json` produced by the Beta network configuration process into `deploy/beta/` (or set `EVECHAIN_BETA_HOST_PATH` to the protected host directory containing them). The mounted directory must contain both files before the Agent can pass network preflight.

After the first administrator is created, remove `EVECHAIN_NODE_SETUP_TOKEN` from `deploy/node-console.env` and recreate the container so the one-time credential is no longer present in its environment.

## 5. Verification

On the Agent host:

```bash
curl -fsS http://127.0.0.1:8787/api/healthz
curl -fsS https://node.operator-domain.tld/api/healthz
```

The static portal's origin must pass a CORS preflight. The integration suite covers:
- a preflight from an explicitly allowlisted portal origin;
- remote login and bearer-authenticated API access;
- rejection of a non-allowlisted origin;
- the existing first-run, local-cookie and logout behavior.

Run repository checks:

```bash
npm run check
npm test
```

A healthy Agent health endpoint only proves the control API is responding. It does not prove that the Evechain node has peer connectivity, synchronized ledger state, or quorum-approved RPC provider registration. Verify those independently through the node status and network acceptance procedures.
