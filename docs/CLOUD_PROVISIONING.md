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
- Never store provider credentials in plaintext. When a user explicitly connects a provider account, store its credential only as authenticated ciphertext (AES-GCM) scoped to that Evechain account and provider, keep the encryption key in a Worker secret, and provide an explicit disconnect/credential-rotation control. Do not expose credentials in API responses, logs, analytics or browser storage. The node's health should be reported by the Node Agent; provider resource changes that require renewed authorization should ask the user to reconnect.
- Return a provider resource ID and region to the user. The cloud provider remains the billing authority.
- Show that provider usage, bandwidth, disks, public IPv4, backups, taxes and price changes may be billed separately where applicable.
- The user must confirm the plan and estimated price before any billable VM creation.
- Provide an explicit delete/cancel path with a clear warning that deleting the VM may permanently delete its local ledger and identity unless a backup exists.

## Daytona persistent Linux VM compute

Daytona is integrated as persistent Linux VM compute, not a guaranteed always-on or permanently free VPS. Evechain stores the user's Daytona organization API key in its encrypted provider vault. Grant `write:sandboxes` to create and manage sandbox VMs and `delete:sandboxes` to delete them. Read access to sandboxes is automatically included; Evechain does not request a separate `read:sandboxes` or image permission. Security note: Daytona documents that `write:sandboxes` can allow mounting organization secrets that do not have host allowlists. Use an isolated Daytona organization for Evechain compute or apply restrictive host allowlists to all organization secrets before connecting the key.

Evechain creates Linux VMs from Daytona's published VM snapshots: `daytona-vm-small`, `daytona-vm-medium`, and `daytona-vm-large`. It uses the v2 REST API at `https://app.daytona.io/api`, with `GET /sandbox`, `POST /sandbox`, `GET /sandbox/{id}`, lifecycle POST routes, and `DELETE /sandbox/{id}`. Each VM is created from the selected snapshot with `autoPauseInterval: 60`, pausing after 60 minutes of inactivity. Users can pause/resume to preserve memory and filesystem state, or stop/start to preserve disk while clearing memory. The published $200 free-compute credit for new accounts is a one-time credit, not a monthly allowance. Running VM sandboxes are billed for vCPU, RAM and disk; paused/stopped VMs are not billed for vCPU/RAM, but reserved disk remains billable. Attached volumes may be billed separately. Usage beyond available credit may be billed per second. Evechain requires an explicit billing acknowledgement before creation.

Daytona VM lifecycle management is separate from the generic Evechain node deployment pipeline. The sandbox manager can create, inspect, start, pause, resume, stop, and delete a real Linux VM. It does not claim that Evechain Core, the Node Agent, canonical Beta genesis, RPC, or peer synchronization have been installed. The full node pipeline can only be marked live after those real checks complete.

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

| Provider | Current connection capability | VM creation + Evechain bootstrap |
|---|---|---|
| DigitalOcean | Account, regions, sizes and OS inspection | Not implemented |
| Hetzner Cloud | Account, locations, server types and Ubuntu image inspection | Not implemented |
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

The 20 cloud-provider adapters above currently validate credentials and inspect plans or existing inventory; none currently creates a VM or installs/starts an Evechain node. Hostinger, Contabo, Atlantic.Net, OVHcloud and IONOS expose existing inventory only. Kaggle is a separate temporary notebook runtime and must never be counted as a VPS or persistent Beta node. Do not display any of these integrations as deployable until that provider's create, status, bootstrap and delete operations and real end-to-end acceptance tests are complete. A provider's API authentication must not be confused with permission to create billable infrastructure or with a login/password for the VM.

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
- `installing_dependencies`
- `building_core`
- `installing_node_agent`
- `verifying_beta_network`
- `creating_node_identity`
- `configuring_rpc`
- `starting_node`
- `waiting_for_sync`
- `ready`
- `failed`
- `cleanup_required`
- `deleted`

Each transition must append a deployment event with a user-safe message and timestamp. The workspace polls the account-owned deployment record and displays these events as the installation pipeline. Only the `ready` state, reached after verified network identity, a running RPC endpoint, live peer connectivity and synchronization checks, may be shown as **This node is live**.

The browser can close and return without losing the deployment. Persist deployment metadata and non-secret status. A provider credential is retained only after the user explicitly completes account verification, encrypted at rest with a per-record random IV and account/provider-bound authenticated data; never store or transmit a plaintext copy beyond the request that verifies it. The controller must reconcile uncertain provider API outcomes before retrying a create request so a timeout cannot create duplicate billable VMs.

If bootstrap fails after the VM is created, display the exact failed stage, safe diagnostic output, provider resource ID and a one-click cleanup action. Do not report a node as ready merely because a VM exists or its Node Agent responds. Ready requires verified Beta configuration, a running node, live peer connectivity and an explicit synchronization/health result. Provider approval remains a separate governance step.

## Current repository reality

The repository now includes a provider-inspection API for DigitalOcean, Hetzner Cloud and Vultr. It validates user-supplied API tokens and retrieves provider-sourced regions, machine plans and available Ubuntu images. Tokens are sent only in the HTTPS request and are not written to the deployment database. The Cloudflare D1 database `evechain-node-deployments` has been created in the connected account with deployment, event-history and rate-limit tables. The Worker source and Wrangler configuration now include a D1 binding and provider inspection routes; the updated Worker bundle has passed CI but has not yet been deployed to the live Worker.

The existing `lib/node-manager.mjs` is a local Linux controller. It assumes a Core checkout and binary already exist on the same Linux host, validates server-side Beta artifacts, creates the node identity locally and spawns the local node process. It has no AWS, Azure, GCP, Oracle, DigitalOcean, Hetzner or Vultr adapter.

The repository now provides 20 cloud-provider account/catalogue or inventory adapters and one separate Kaggle notebook adapter, plus the persistent deployment database schema. The cloud APIs are still read-only at this integration layer: the repository does **not yet** create a VM or boot a node on any cloud provider. The Kaggle adapter can list owned notebooks and request temporary notebook sessions, but it cannot provision a persistent server or replace a VPS. Provider-specific create/status/delete operations, the secure deployment lifecycle, cloud-init bootstrap, node identity provisioning, post-create reconciliation and real end-to-end acceptance tests remain unimplemented.

The canonical shared Beta genesis and seed endpoints are also not published. Core's launch procedure requires at least four independently operated signers, a verified shared genesis, an independently pinned commitment, and real public bootstrap peers before another node can safely join Beta. The deployment service must keep paid VM creation disabled until this network launch gate is satisfied. Even after that gate, each provider must separately pass create → bootstrap → verify → health/sync → delete acceptance before its deploy button is enabled.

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
