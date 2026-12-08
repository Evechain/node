# Evechain Node website

The public Node Services site uses React through the Next.js App Router. Tailwind CSS 4 is the styling foundation. The Next.js app is deployed to the existing Cloudflare Worker using the OpenNext Cloudflare adapter.

## Frontend stack

- React 19, TypeScript TSX and Next.js 16 App Router for server and client components.
- Tailwind CSS 4 with the official PostCSS integration.
- Radix Slot for composable button rendering.
- Lucide React for interface icons and Simple Icons React for recognizable cloud-provider logos.
- Inter Variable and DM Sans Variable, self-hosted through Fontsource.
- Class Variance Authority for component variants.
- clsx and tailwind-merge for predictable conditional utility classes.
- Reusable primitives live in `app/components/ui`; app-specific React components live in `app/components`.

The visual language is deliberately restrained: neutral surfaces, clear hierarchy, readable typography, modest blue accents, accessible focus states and responsive layouts. Avoid gratuitous gradients, glow effects, neon decoration and visual cards that do not convey useful information.

## Pages

- `/` — public introduction and live deployment availability.
- `/deploy` — account inspection and provider server catalogue for currently implemented providers.
- `/guide` — plain-language onboarding and billing explanation.
- `/status` — live database, Beta bootstrap and VM provisioning state.
- `/console` — React operator console for connecting to an existing Node Agent.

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

The Worker uses D1 through `DB`; Workers Builds previews use the isolated `evechain-node-deployments-preview` database. Do not point preview builds at production records. Apply `migrations/0002_accounts.sql` and `migrations/0003_account_identity_verification.sql` to the target database before enabling account access.

## Evechain portal accounts

All portal pages render only after the server verifies the signed-in account session. Registration and login use PBKDF2-SHA-256 password hashes at 100,000 iterations (the Cloudflare Workers Web Crypto runtime limit), random server-side sessions stored as token hashes in D1, HttpOnly / SameSite=Strict cookies, same-origin request checks and D1-backed rate limits. Every protected provider, deployment and live-status API checks that session again. Email ownership verification and account recovery are not enabled in this portal release; this account is currently scoped to Node Services and is not yet shared single sign-on for all Evechain products.

The Node Agent retains its separate administrator authentication.

## Live updates

An authenticated browser session opens `GET /api/live`, a Server-Sent Events stream. The server sends current deployment capabilities immediately and refreshes the state every five seconds. The browser reconnects if the stream is interrupted.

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
