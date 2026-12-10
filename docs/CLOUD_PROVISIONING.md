# Cloud-based Evechain Node Deployment

## Product goal

A person should be able to arrive at the Evechain Node website without owning a server, choose a supported cloud provider, authorize access to their own cloud account, choose a server size and region, and request a fully configured Evechain Beta Full Node.

Evechain does not buy or host a VM for each operator. The VM is created inside the user's cloud account and the provider bills that user directly. Evechain supplies the deployment workflow, verified software, network configuration, and node setup.

The user should not need to install Linux packages, clone repositories, compile Core, configure a reverse proxy, create system services, or manually connect a pre-existing Node Agent.

## Intended operator journey

1. **Choose a cloud provider.** The page lists only providers whose deployment adapter is implemented, tested and enabled in the current environment.
2. **Connect the provider account.** The user grants or supplies the minimum provider permission needed to create the requested VM. The page explains that infrastructure charges are billed by that provider.
3. **Choose a region and server size.** Options are validated against the provider's live catalogue and the node's published minimum hardware requirements. Estimated provider charges are displayed before the user confirms.
4. **Review and confirm.** The user sees the provider, region, server type, storage, network exposure, billing caveat and the exact actions Evechain will perform. No resource is created before explicit confirmation.
5. **Provision automatically.** The deployment controller creates the VM in the user's cloud account and passes a one-time bootstrap payload to the VM's first-boot configuration.
6. **Install and verify.** The VM installs the pinned Evechain Node Agent and a verified Evechain Core build, retrieves the canonical Beta genesis and quorum-signed NetworkManifest v2, verifies the independent network ID, genesis commitment, signed manifest hash and sequence, creates a non-signing Full Node identity and starts the runtime.
7. **Connect the dashboard.** The website discovers the new node, guides the user through first-time administrator setup and displays the node's live health, synchronization and provider-registration status.

The user should only have to choose their provider, approve access, choose the machine and confirm the deployment. All host setup belongs to the deployment workflow.

## Architecture: no Evechain-owned node server

```text
Browser
  |
  | HTTPS: provider choice, temporary authorization, deployment request
  v
Evechain deployment portal
  |
  v
Cloudflare Worker (serverless deployment controller)
  |  - provider adapter
  |  - preflight and pricing/plan validation
  |  - create VM through the user's cloud account
  |  - inject one-time bootstrap configuration
  |
  +-------------------------------+
  |                               |
  v                               v
User's cloud account          Provider billing
  |
  v
User-paid Ubuntu/Debian VM
  |
  +-- Node Agent
  +-- pinned Evechain Core binary
  +-- canonical Beta genesis and quorum-signed NetworkManifest v2
  +-- non-signing node identity
  +-- persistent ledger
  +-- P2P listener and HTTPS RPC
  |
  v
Evechain Beta network
```

Cloudflare Worker is the control plane, not the node host. Workers can execute API requests and use protected bindings/secrets, while the actual node requires a durable Linux VM, persistent storage and public P2P connectivity. See the [Cloudflare Workers secrets documentation](https://developers.cloudflare.com/workers/configuration/secrets/) and [storage product guidance](https://developers.cloudflare.com/workers/platform/storage-options/).

## Credential and billing rules

- Provider credentials are sent only to the deployment controller over HTTPS and are used only for the requested provider operation.
- Never write provider secrets to console logs, analytics, a URL, browser local storage, build artifacts or Git.
- Prefer a provider's delegated authorization or narrowly scoped token. Never request root-account passwords.
- Never store provider credentials in plaintext. When a user explicitly connects a provider account, store its credential only as authenticated ciphertext (AES-GCM) scoped to that Evechain account and provider, keep the encryption key in a Worker secret, and provide an explicit disconnect/credential-rotation control. Do not expose credentials in API responses, logs, analytics or browser storage. The node's health should be reported by the Node Agent; provider resource changes that require renewed authorization should ask the user to reconnect.
- Return a provider resource ID and region to the user. The cloud provider remains the billing authority.
- Show that provider usage, bandwidth, disks, public IPv4, backups, taxes and price changes may be billed separately where applicable.
- The user must confirm the plan and estimated price before any billable VM creation.
- Provide an explicit delete/cancel path with a clear warning that deleting the VM may permanently delete its local ledger and identity unless a backup exists.

## Daytona persistent Linux compute

Evechain follows the API generation explicitly selected for the saved Daytona connection. Legacy/manual organization API keys continue to use Daytona v0; the preferred browser/device sign-in path uses Daytona v2 project-scoped tokens. That guide documents the API key as `DAYTONA_API_KEY`, the API base as `https://app.daytona.io/api`, and `DAYTONA_TARGET` as `us` or `eu`. The v0 adapter sends `Authorization: Bearer <API_KEY>`; it does not send a JWT or require `X-Daytona-Organization-ID` for normal API-key calls. It first calls `GET /organizations` to discover the organizations available to the key, then calls `GET /api-keys/current` with the selected organization ID header shown in Daytona's API-key documentation. The same organization is reused to inspect sandbox-class availability and snapshots.

For the documented v0 API key, grant `write:sandboxes` to create and modify sandboxes and `delete:sandboxes` to delete them. The linked v0 scope table does not list separate `read:sandboxes`, `read:snapshots` or `read:regions` scopes, so Evechain does not ask users to add them. The current-key response uses the v0 `ApiKeyList` shape: `name`, masked `value`, `createdAt`, `permissions`, `lastUsedAt`, `expiresAt` and `userId`. Evechain never reads or stores the masked `value` as an authentication secret.

Daytona v2 also supports Evechain's preferred browser/device sign-in. After the OIDC device flow returns a signed-in user session, Evechain calls `POST https://api.daytona.com/auth/token` with the selected `project_id`. Daytona returns a short-lived project-scoped access token (normally five minutes) that carries the user's own permissions in that project. Evechain encrypts the OIDC access/refresh session in the existing provider vault, refreshes it when required, and exchanges a fresh project token for sandbox requests. This path does not create or store a permanent project API key and does not require `write:project_api_keys`. Users can still choose the manual API-key fallback.

Daytona v2 is also available for manually entered project API keys. It uses `https://api.daytona.com`, the v2 project API routes and project permissions. A `dtn_` key is routed to v2 by default because it is a project key. Daytona's project-key creation form enables `Also allow this key on Daytona v0` by default (the API field is `sync_to_v0`, default `true`); a user may select v0 in Evechain when that compatibility setting remains enabled. Evechain stores the selected API generation with the encrypted provider credential and reuses it for saved-connection checks, catalogue reads and all sandbox lifecycle operations. This prevents a credential from being verified against one API and later used against the other.

Daytona compute is persistent sandbox infrastructure, not a guarantee of a permanently free public VPS. Evechain requires explicit billing acknowledgement before creating a sandbox. The v0 sandbox lifecycle uses the v0 `/sandbox` routes and the documented region target; v2 uses its project sandbox routes. Usage is billed by Daytona under the connected organization or project. Daytona's billing and quota information should be read from the provider's live account rather than represented as a guaranteed free VPS allowance.

Daytona sandbox lifecycle management is separate from the generic Evechain node deployment pipeline. The sandbox manager can create, inspect, start, pause, resume, stop, and delete a real Linux sandbox. It does not claim that Evechain Core, the Node Agent, canonical Beta genesis, quorum-signed NetworkManifest v2, public inbound P2P, RPC, or peer synchronization have been installed. The full node pipeline can only be marked live after those real checks complete.
## GitHub Codespaces node deployment

Evechain does not create a Codespace for the user. The user starts exactly one Codespace from the `Evechain/node` repository on the `main` branch in GitHub. The saved GitHub Codespaces OAuth connection is then used to verify the GitHub account and list its existing workspaces on the Deploy page. The user selects one running Codespace and explicitly presses **Deploy node on GitHub Codespaces**. Account connection, Codespace discovery and deployment are separate operations; no Core build or node provisioning starts before that explicit deployment action.

The selected repository's `.devcontainer/devcontainer.json` installs the runtime controller using `postCreateCommand` and restores it using `postStartCommand`. The install hook checks the Node.js 22 runtime, starts the Node Agent on loopback port 8787, creates a one-time administrator setup token, and starts a watchdog plus an outbound deployment poller. It deliberately does **not** install the Rust build toolchain, compile Core or create a node. Native dependencies and Rust are installed only after the user presses Deploy. Existing Codespaces created before this Dev Container configuration was added must be rebuilt once so the lifecycle hooks are installed.

When the user presses Deploy, the Cloudflare Worker verifies the selected CodeSpace is active and belongs to the connected GitHub account, then stores one account-scoped deployment job in D1. Only one deployment job may be queued or running for an Evechain account at a time. The outbound CodeSpace agent polls for a job, and the Worker validates the GitHub user identity against the saved encrypted OAuth connection and re-reads the exact CodeSpace through GitHub's Codespaces API before returning or accepting job state. The user's encrypted OAuth credential stays in the Worker; it is never copied into the Codespace. The Codespace agent receives the job and invokes `scripts/bootstrap-codespaces-node.sh deploy`.

The explicit deploy action installs any missing build dependencies and compiles the real release-mode `evechain-node` binary from the Evechain Core checkout using the repository's build-provenance check. Codespaces uses the exact Core revision that enforces mandatory quorum-signed Beta manifest startup. The optional `EVECHAIN_CORE_COMMIT` setting is accepted only when it matches the supported trusted revision; other revisions fail before node creation. This build step only begins after the user presses Deploy.

A shared Beta node is provisioned only when the Codespace has all canonical Beta secrets: `EVECHAIN_BETA_NETWORK_ID`, `EVECHAIN_BETA_GENESIS_URL`, `EVECHAIN_BETA_GENESIS_COMMITMENT` and `EVECHAIN_BETA_BOOTSTRAP_PEERS` (a JSON array of approved peer multiaddresses). The bootstrap downloads the canonical genesis and quorum-signed NetworkManifest v2 over HTTPS into a private Agent directory. Core verifies the manifest's Ed25519 signer quorum, expiry, genesis/protocol identity, signer epoch and signed bootstrap peers; Node independently compares the Core-computed genesis commitment and manifest hash/sequence to the secret pins before creating a non-signing full-node identity. If these trust inputs are absent or fail verification, the job is reported as **blocked** after the Core build; Evechain does not invent genesis files, IDs, commitments, signer sets or peers.

The bootstrap requests Public visibility for forwarded ports 8787 (Node Agent), 8080 (node API/RPC) and 9000 (P2P). GitHub's Codespaces token or organization policy may prevent an automatic visibility change; in that case the node can still run locally, but the user must set the required ports to Public in the Codespaces Ports panel for external access. A public forwarded URL is accessible to anyone who obtains it. Public forwarding is not proof that inbound P2P TCP is reachable, so Evechain must keep peer connectivity and synchronization distinct from the process-started state.

The Node Agent persists node data and desired-running state inside the Codespace. While the Codespace is running, a watchdog restarts the Agent controller if it exits; when GitHub starts the Codespace again, the Dev Container's resume hook restarts the controller and the Node Manager restores a node that was configured to run. This recovery is bounded by the Codespace lifecycle: GitHub stops idle workspaces and enforces a maximum 12-hour active lifetime. Evechain cannot run the node while GitHub has stopped the workspace, guarantee when GitHub will restart it, or preserve local node data if the user deletes the Codespace. Codespaces are temporary node-execution environments, not persistent VPS hosts or eligible always-on production infrastructure.


## Provider adapter contract

Each supported adapter must implement the same operations:

- `validateCredentials(credentials)`: verify the submitted authorization without creating a resource.
- `listRegions(credentials)`: fetch selectable provider regions.
- `listPlans(credentials, region)`: fetch available machine types and price information.
- `estimate(credentials, region, plan, storage)`: calculate a provider-sourced estimate where the provider exposes pricing; clearly label anything that is not a complete total.
- `createServer(credentials, request, bootstrapPayload)`: create the VM, apply network rules and submit first-boot configuration.
- `getServer(credentials, resourceId)`: retrieve status and public IP.
- `deleteServer(credentials, resourceId)`: delete only the resource Evechain created, after explicit confirmation.

Adapters must validate provider identifiers server-side rather than trusting arbitrary plan, region, image or firewall IDs from the browser. Each adapter must have request limits, timeouts, safe error mapping, idempotency/retry behavior, and mocked tests.

### Provider support policy

The following is the actual provider support matrix. A provider is listed as deployable only when its server create, read and delete methods are implemented. A live provider credential with write permission is still required.

| Provider | Current connection capability | VM creation + Evechain bootstrap |
|---|---|---|
| DigitalOcean | Account, live regions and priced Droplet sizes | Implemented: create Droplet with Ubuntu 24.04 cloud-init, read live status/IP, delete recorded Droplet |
| Hetzner Cloud | Account, live locations and priced server types | Implemented: create Ubuntu 24.04 server with cloud-init, read live status/IP, delete recorded server |
| Vultr | Account, regions, plans and OS inspection | Not implemented |
| Akamai Cloud (Linode) | Account, regions and instance type inspection | Not implemented |
| UpCloud | Account, zones and server plan inspection | Not implemented |
| Scaleway | Account, zones and server type inspection | Not implemented |
| Gcore Cloud | Project, KVM region and instance flavour inspection | Not implemented |
| Cherry Servers | Team, regions and virtual plan inspection | Not implemented |
| Leaseweb | Public Cloud regions and instance type inspection | Not implemented |
| Hostinger VPS | Existing VPS inventory only; no public plan catalogue | Not implemented |
| Kamatera | Account, existing servers and configuration options | Not implemented |
| Contabo | Existing VPS inventory only; no public plan catalogue | Not implemented |
| Exoscale | Account, zones and instance type inspection | Not implemented |
| Atlantic.Net | Existing server inventory only; no public plan catalogue | Not implemented |
| OVHcloud VPS | Existing VPS inventory only; no public plan catalogue | Not implemented |
| IONOS Cloud | Existing server inventory only; no public plan catalogue | Not implemented |
| AWS EC2 | STS identity, regions and EC2 instance type inspection | Not implemented |
| Google Cloud | Service-account validation, zones and machine type inspection | Not implemented |
| Oracle Cloud Infrastructure | API signing validation, availability domains and compute shapes | Not implemented |
| Microsoft Azure | Service-principal validation, regions and Resource SKU inspection | Not implemented |
| Kaggle Compute | Owned notebook listing and temporary notebook session controls; not a VM provider | Not applicable; cannot host a persistent VPS node |

DigitalOcean and Hetzner Cloud now have real VM create, inspect and delete operations in `lib/cloud-providers.mjs`. Their create methods pass a pinned cloud-init bootstrap into the provider's actual server-creation request. The other cloud-provider adapters in this repository still expose account/catalogue inspection only. Hostinger, Contabo, Atlantic.Net, OVHcloud and IONOS expose existing inventory only. Daytona is a separate persistent-sandbox runtime and Kaggle is a temporary notebook runtime; neither is a public VPS with a guaranteed inbound P2P listener and neither is enabled for full-node deployment. A provider token that can inspect an account is not sufficient: DigitalOcean needs Droplet create/delete permission and Hetzner needs server write permission.

Examples of provider first-boot mechanisms include [DigitalOcean Droplet user data](https://docs.digitalocean.com/products/droplets/how-to/provide-user-data/), [Hetzner server user data](https://docs.hetzner.com/cloud/servers/faq/), and [Google Compute Engine startup scripts](https://docs.cloud.google.com/compute/docs/instances/startup-scripts). AWS and Azure expose their own instance-creation APIs; these require provider-specific permissions and networking configuration.

## VM bootstrap and Beta trust boundary

The bootstrap payload must not choose an arbitrary Core revision or network. It must use deployment-controller pins and verified published artifacts.

Before a VM can activate a shared Beta node, the deployment controller and the host must confirm that all of these values are configured:

- an exact Core commit that passed required CI and node acceptance;
- an exact Node Agent commit or signed release;
- a canonical Beta genesis URL or payload;\n- a quorum-signed NetworkManifest v2 URL;\n- its independently published Core-computed BLAKE3 hash and monotonic sequence;
- the independently published Beta network ID;
- the independently published BLAKE3 commitment for that exact genesis;
- at least two approved public bootstrap peer multiaddresses with real Peer IDs;
- a compatible protocol version and supported runtime image.

The new VM repeats the verification locally using Evechain Core. The node must not start if the protocol, genesis, network ID, commitment, active signer set or approved peer list fails validation. Never accept a genesis file, peer list, signer set or network ID invented by the browser.

The resulting node is a **non-signing Beta Full Node**. It must not create signer keys, vote/support governance, modify signer membership, generate a replacement genesis, or claim RPC-provider approval before a valid quorum-signed NetworkManifest registers that exact public node identity.

## Deployment lifecycle and recovery

A deployment has explicit states:

- `validating_request`
- `authorizing_provider`
- `creating_server`
- `server_created`
- `bootstrapping_os`
- `installing_dependencies`
- `building_core`
- `installing_node_agent`
- `verifying_beta_network`
- `creating_node_identity`
- `configuring_rpc`
- `starting_node`
- `waiting_for_beta_trust`
- `waiting_for_sync`
- `ready`
- `failed`
- `cleanup_required`
- `deleted`

Each transition must append a deployment event with a user-safe message and timestamp. The workspace polls the account-owned deployment record and displays these events as the installation pipeline. Only the `ready` state, reached after verified network identity, a running RPC endpoint, live peer connectivity and synchronization checks, may be shown as **This node is live**.

The browser can close and return without losing the deployment. Persist deployment metadata and non-secret status. A provider credential is retained only after the user explicitly completes account verification, encrypted at rest with a per-record random IV and account/provider-bound authenticated data; never store or transmit a plaintext copy beyond the request that verifies it. The controller must reconcile uncertain provider API outcomes before retrying a create request so a timeout cannot create duplicate billable VMs.

If bootstrap fails after the VM is created, display the exact failed stage, safe diagnostic output, provider resource ID and a one-click cleanup action. Do not report a node as ready merely because a VM exists or its Node Agent responds. Ready requires verified Beta configuration, a running node, live peer connectivity and an explicit synchronization/health result. Provider approval remains a separate governance step.

## Current repository reality

The repository now implements a provider-backed deployment controller in `app/api/deployments/route.js` and server lifecycle reconciliation/deletion in `app/api/deployments/[id]/route.js`. DigitalOcean and Hetzner Cloud are the first real VM providers. The controller requests a fresh provider catalogue, filters plans to at least 4 vCPU, 8 GB RAM and 80 GB storage with a provider-sourced price, revalidates the selected region and plan server-side, requires explicit billing acknowledgement, and writes an account-owned idempotent D1 deployment record before asking the provider to create the VM. The production and preview D1 databases have migration `0006_deployment_idempotency.sql` applied.

The create request sends a cloud-init script containing only a one-time deployment callback token, a one-time administrator setup token, exact Core/Node Agent commit pins, and the optional server-side Beta trust package. Provider credentials stay in the encrypted account vault and are never placed in cloud-init. The host installs Ubuntu dependencies, Node.js and Rust, clones the pinned repositories, compiles Core as the unprivileged `evechain` service account, installs the Node Agent, configures Caddy HTTPS, opens the P2P port, and reports real bootstrap stages through an authenticated callback. The Agent creates a non-signing Beta node only when the canonical Beta trust material is actually present and passes Core verification; otherwise the host remains in `waiting_for_beta_trust`.

The controller now performs actual resource reads when a deployment is opened and has an account-authorized delete path for the exact provider resource ID recorded by Evechain. Creation requests use a per-account idempotency key to prevent double submits. Uncertain provider create outcomes are marked `cleanup_required`, not automatically retried, because the provider may have created a billable machine even if the response was lost. The one-time administrator setup token is returned only in the successful create response.

The remaining limitation is live account acceptance: no DigitalOcean or Hetzner account is currently connected to the Evechain account observed during implementation (the connected resources were Daytona and Kaggle), so a paid VM has not been created in this session. The source has been committed to `Evechain/node` `main`; its production Cloudflare Worker must be rebuilt and deployed before the public website serves this version.

The canonical shared Beta genesis, commitment, operator signatures and seed endpoints are still not published. Core's launch procedure requires at least four independently operated signers, a verified shared genesis, an independently pinned commitment, and real public bootstrap peers before another node can safely join Beta. A paid VM may be created for installing the Node Agent and Core while this trust package is pending, but the shared Beta runtime stays stopped and the deployment is not marked `ready`. A node becomes ready only after real node startup, health/peer synchronization and the required network-manifest approval checks.

## Implementation sequence

1. Replace the manual Node Agent connection as the public first-time entry point with a provider-first deployment wizard. Keep direct Agent connection as an internal/operator recovery path only.
2. Implement the Worker deployment API, protected credential handling, deployment state persistence and provider adapter contract.
3. Select one provider for the first complete end-to-end integration; add provider adapters one at a time with real sandbox-account tests.
4. Produce a reproducible, pinned node bootstrap artifact that contains or fetches a verified Core build and can install the Node Agent without a manual SSH session.
5. Configure automatic HTTPS for the Agent and RPC endpoints, P2P firewall rules, persistent storage and the Node Agent portal origin.
6. Gate VM creation on pinned canonical Beta genesis, quorum-signed NetworkManifest v2, and CI/acceptance evidence.
7. Validate the entire flow from a new browser session through provider account authorization, billable resource creation, bootstrap, Core verification, node synchronization, monitoring, failure cleanup and deletion.
8. Expand provider support only after the first provider is reliable.

No task is complete merely because the provider card or deployment form renders. The acceptance test must observe a real provider VM running a real, verified, synchronized Evechain Beta node.
