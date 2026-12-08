# Evechain Node website (Next.js)

The public Node Services website uses the Next.js App Router. It is deployed to the existing Cloudflare Worker through the OpenNext Cloudflare adapter.

## Pages

- `/` — public introduction and live deployment availability.
- `/deploy` — account inspection and provider server catalogue for currently implemented providers.
- `/guide` — plain-language onboarding and billing explanation.
- `/status` — live database, Beta bootstrap and VM provisioning state.
- `/console.html` — preserved Node Agent operator console for already-installed agents.

## Development

Requirements: Node.js 22 or later.

```sh
npm install
npm run dev
```

## Cloudflare Worker build

```sh
npm run check
npm test
npm run build:worker
npm run preview
```

The Worker uses the production D1 database through `DB`; Workers Builds previews use the isolated `evechain-node-deployments-preview` database. Do not point preview builds at production records.

## Live updates

The browser opens `GET /api/live`, a Server-Sent Events stream. The server sends the current deployment capabilities immediately and refreshes the state every five seconds. The browser automatically reconnects if the stream is interrupted. The status route reads D1 and the server-side Beta bootstrap configuration for each update.

## Provider account checks

`POST /api/providers/:provider/inspect` calls the real provider API using the token submitted for the selected provider. The API applies a D1-backed rate limit, does not persist or log the token, and returns current regions and machine options. The current account-inspection adapters are DigitalOcean, Hetzner Cloud and Vultr.

## Deployment safety

The deployment API currently fails closed. Account inspection is not VM provisioning. The service must not create a billable VM until:
- the independent signer ceremony publishes the canonical shared Beta genesis and commitment;
- at least two real public bootstrap peers and their Peer IDs are published and verified;
- exact Core and Node Agent releases are pinned;
- provider create, get and delete adapters exist and pass an end-to-end lifecycle test;
- cloud-init installs the pinned software and verifies the network before announcing success.

The source intentionally returns an explicit unavailable response instead of charging a new user's cloud account for a machine that cannot yet join the shared Beta network.
