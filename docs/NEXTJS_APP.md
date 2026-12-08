# Evechain Node website

The public Node Services site uses React through the Next.js App Router. Tailwind CSS 4 is the styling foundation. The Next.js app is deployed to the existing Cloudflare Worker using the OpenNext Cloudflare adapter.

## Frontend stack

- React 19 and Next.js 16 App Router for server and client components.
- Tailwind CSS 4 with the official PostCSS integration.
- Radix Slot for composable button rendering.
- Lucide React for consistent, tree-shakeable icons.
- Class Variance Authority for component variants.
- clsx and tailwind-merge for predictable conditional utility classes.
- Reusable primitives live in `app/components/ui`; app-specific React components live in `app/components`.

The visual language is deliberately restrained: neutral surfaces, clear hierarchy, readable typography, modest blue accents, accessible focus states and responsive layouts. Avoid gratuitous gradients, glow effects, neon decoration and visual cards that do not convey useful information.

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

The browser opens `GET /api/live`, a Server-Sent Events stream. The server sends current deployment capabilities immediately and refreshes the state every five seconds. The browser reconnects if the stream is interrupted.

## Provider account checks

`POST /api/providers/:provider/inspect` calls the real provider API using the token submitted for the selected provider. The API applies a D1-backed rate limit, does not persist or log the token, and returns current regions and machine options. Current account-inspection adapters are DigitalOcean, Hetzner Cloud and Vultr.

## Deployment safety

The deployment API intentionally fails closed. Account inspection is not VM provisioning. The service must not create a billable VM until:
- the independent signer ceremony publishes the canonical shared Beta genesis and commitment;
- at least two real public bootstrap peers and their Peer IDs are published and verified;
- exact Core and Node Agent releases are pinned;
- provider create, inspect and delete adapters exist and pass an end-to-end lifecycle test;
- cloud-init installs pinned software and verifies the network before announcing success.

The source returns an explicit unavailable response rather than charging a new user's cloud account for a machine that cannot yet join the shared Beta network.
