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
6. **Install and verify.** The VM installs the pinned Evechain Node Agent and a verified Evechain Core build, retrieves the canonical Beta genesis and approved peers, verifies the independent network ID and commitment, creates a non-signing Full Node identity and starts the runtime.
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
  +-- canonical Beta genesis and peer list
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
- Do not persist provider credentials just to display deployment progress. The node's health should be reported by the Node Agent; provider resource changes that require renewed authorization should ask the user to reconnect.
- Return a provider resource ID and region to the user. The cloud provider remains the billing authority.
- Show that provider usage, bandwidth, disks, public IPv4, backups, taxes and price changes may be billed separately where applicable.
- The user must confirm the plan and estimated price before any billable VM creation.
- Provide an explicit delete/cancel path with a clear warning that deleting the VM may permanently delete its local ledger and identity unless a backup exists.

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

The following are candidate integrations, not a claim that they are already supported:

| Provider | Intended integration | Current repository status |
|---|---|---|
| AWS | EC2 API / narrowly scoped IAM role | Not implemented |
| Microsoft Azure | Azure Compute API / scoped service principal | Not implemented |
| Google Cloud | Compute Engine API / scoped service account | Not implemented |
| Oracle Cloud | OCI Compute API / scoped API key | Not implemented |
| DigitalOcean | Droplet API / scoped OAuth token | Not implemented |
| Hetzner Cloud | Cloud API / project API token | Not implemented |
| Vultr | Instance API / scoped API key | Not implemented |

Do not display a provider as deployable until its adapter and end-to-end acceptance tests are complete. A provider's API authentication must not be confused with a login/password for the VM.

Examples of provider first-boot mechanisms include [DigitalOcean Droplet user data](https://docs.digitalocean.com/products/droplets/how-to/provide-user-data/), [Hetzner server user data](https://docs.hetzner.com/cloud/servers/faq/), and [Google Compute Engine startup scripts](https://docs.cloud.google.com/compute/docs/instances/startup-scripts). AWS and Azure expose their own instance-creation APIs; these require provider-specific permissions and networking configuration.

## VM bootstrap and Beta trust boundary

The bootstrap payload must not choose an arbitrary Core revision or network. It must use deployment-controller pins and verified published artifacts.

Before creating a paid VM, the deployment controller must confirm that all of these values are configured:

- an exact Core commit that passed required CI and node acceptance;
- an exact Node Agent commit or signed release;
- a canonical Beta genesis URL or payload;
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
- `installing_core`
- `verifying_beta_network`
- `creating_node_identity`
- `starting_node`
- `waiting_for_sync`
- `ready`
- `failed`
- `cleanup_required`
- `deleted`

The browser can close and return without losing the deployment. Persist only deployment metadata and non-secret status. Provider credentials must not be persisted in plaintext. The controller must reconcile uncertain provider API outcomes before retrying a create request so a timeout cannot create duplicate billable VMs.

If bootstrap fails after the VM is created, display the exact failed stage, safe diagnostic output, provider resource ID and a one-click cleanup action. Do not report a node as ready merely because a VM exists or its Node Agent responds. Ready requires verified Beta configuration, a running node, live peer connectivity and an explicit synchronization/health result. Provider approval remains a separate governance step.

## Current repository reality

The existing `worker.mjs` is currently a static-asset Worker. Its `/api/*` route returns `NODE_AGENT_REQUIRED`; it does not call a cloud provider.

The existing `lib/node-manager.mjs` is a local Linux controller. It assumes a Core checkout and binary already exist on the same Linux host, validates server-side Beta artifacts, creates the node identity locally and spawns the local node process. It has no AWS, Azure, GCP, Oracle, DigitalOcean, Hetzner or Vultr adapter.

Therefore the current repository does **not yet** provide the intended one-click cloud deployment. The provider-first UI must not pretend it can create a working node until the serverless deployment controller, provider adapters, bootstrap image/script, durable deployment state and Beta release pins are implemented and tested.

## Implementation sequence

1. Replace the manual Node Agent connection as the public first-time entry point with a provider-first deployment wizard. Keep direct Agent connection as an internal/operator recovery path only.
2. Implement the Worker deployment API, protected credential handling, deployment state persistence and provider adapter contract.
3. Select one provider for the first complete end-to-end integration; add provider adapters one at a time with real sandbox-account tests.
4. Produce a reproducible, pinned node bootstrap artifact that contains or fetches a verified Core build and can install the Node Agent without a manual SSH session.
5. Configure automatic HTTPS for the Agent and RPC endpoints, P2P firewall rules, persistent storage and the Node Agent portal origin.
6. Gate VM creation on pinned canonical Beta artifacts and CI/acceptance evidence.
7. Validate the entire flow from a new browser session through provider account authorization, billable resource creation, bootstrap, Core verification, node synchronization, monitoring, failure cleanup and deletion.
8. Expand provider support only after the first provider is reliable.

No task is complete merely because the provider card or deployment form renders. The acceptance test must observe a real provider VM running a real, verified, synchronized Evechain Beta node.
