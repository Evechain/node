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

All portal pages render only after the server verifies the signed-in account session. Users can sign in with GitHub OAuth, Google OpenID Connect, an email one-time code, a Telegram-verified phone number, or an existing verified email/password credential. GitHub and Google identities are stored separately and linked to an existing Evechain account only when the provider returns that account's verified email address.

Email and phone codes expire after 10 minutes. They have a five-attempt limit, per-IP and per-destination rate limits, and HMAC-SHA-256 hashes using a private Worker secret. Used and locked-out code hashes are cleared. Server-side sessions are random opaque values stored only as SHA-256 hashes in D1 and issued through HttpOnly / SameSite cookies. Password hashes use PBKDF2-SHA-256 at 100,000 iterations because that is the Cloudflare Workers Web Crypto runtime limit. Email-code and phone-code registrations create a passwordless account; the password option remains for existing verified password accounts.

### Cloudflare Worker variables and secrets

Set these in the Cloudflare Worker settings for each environment. Use secrets for credentials and never commit their values to Git.

| Name | Purpose |
|---|---|
| `PUBLIC_APP_URL` | Canonical HTTPS origin, such as `https://node.evechain.org` |
| `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App credentials |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google sign-in OAuth client credentials |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN` | Gmail API sender credentials for `evechainofficial@gmail.com` |
| `TELEGRAM_BOT_TOKEN` | Token created with Telegram BotFather |
| `TELEGRAM_BOT_USERNAME` | Public bot username, without the leading `@` |
| `TELEGRAM_WEBHOOK_SECRET` | Random secret Telegram sends in its webhook request header |
| `ACCOUNT_VERIFICATION_PEPPER` | Random secret with at least 32 characters, used to HMAC one-time codes |

### GitHub and Google sign-in setup

Create a GitHub OAuth App and a Google OAuth client. Register these exact callback URLs for production and the Beta preview:

- GitHub production: `https://node.evechain.org/api/account/oauth/github/callback`
- GitHub Beta preview: `https://beta-updates-node.judeibor234.workers.dev/api/account/oauth/github/callback`
- Google production: `https://node.evechain.org/api/account/oauth/google/callback`
- Google Beta preview: `https://beta-updates-node.judeibor234.workers.dev/api/account/oauth/google/callback`

Set `PUBLIC_APP_URL=https://node.evechain.org` on production and `PUBLIC_APP_URL=https://beta-updates-node.judeibor234.workers.dev` on the branch preview. The OAuth redirect URI must match exactly, including HTTPS and the path. GitHub OAuth Apps support multiple callback URLs; add both URLs to the same app. Google OAuth clients also allow multiple authorized redirect URIs. GitHub requests profile and email access; Google requests only `openid email profile`.

### Email verification from evechainofficial@gmail.com

Enable the Gmail API in a Google Cloud project. Authorize the `evechainofficial@gmail.com` mailbox with these scopes:

- `openid`
- `email`
- `https://www.googleapis.com/auth/gmail.send`

Obtain an OAuth refresh token with offline access while signed in as `evechainofficial@gmail.com`, then save it as `GMAIL_REFRESH_TOKEN` with the matching OAuth client ID and secret. The same Google OAuth client ID and secret can be used for both Google sign-in and the Gmail sender, provided the sender refresh token was granted the Gmail scopes listed above. The Worker checks that the verified Google account email is exactly `evechainofficial@gmail.com` before sending. The Gmail API uses the send-only scope; it does not need permission to read the mailbox. Google classifies `gmail.send` as a sensitive scope, so public release may require OAuth app verification. While an external OAuth app remains in Testing, refresh tokens for this Gmail scope expire after seven days; move the sender app to production and complete any required verification for ongoing operation.

Creating the Gmail mailbox alone does not grant the Worker permission to send from it. Until the Gmail API credentials and refresh token are added, the email-code endpoint will return a clear not-configured response.

### Telegram phone verification without SMS charges

Create an Evechain verification bot with Telegram's BotFather. Add the bot token and username as Worker secrets, then register this webhook URL with Telegram's `setWebhook` method:

`https://node.evechain.org/api/account/telegram/webhook`

Set the webhook's `secret_token` to the same value as `TELEGRAM_WEBHOOK_SECRET`. Telegram sends that value in `X-Telegram-Bot-Api-Secret-Token`, which the Worker checks. See the [Telegram Bot API](https://core.telegram.org/bots/api).

A visitor enters their phone number in international E.164 format, opens a one-time link to the bot, and explicitly shares their own Telegram contact. The bot checks that the shared contact belongs to the Telegram user who opened the link and matches the number entered on Evechain, then sends a six-digit code in that chat.

Telegram does not offer a safe public lookup to determine whether an arbitrary phone number has a Telegram account. The website therefore cannot automatically discover whether a number is on Telegram or WhatsApp; the user confirms by opening the bot and sharing their own contact. This implementation uses Telegram only. It does not send paid SMS or WhatsApp messages and has no paid fallback.

These sign-in methods are for Evechain Node Services; they are not yet shared single sign-on for all Evechain products. Password reset is not provided, but users can sign in using a fresh verified email code. The Node Agent retains its separate administrator authentication.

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