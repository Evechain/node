# Node Agent HTTP API (version 1)

The browser portal connects to an operator-hosted Node Agent using this HTTP API. The current Agent is the backend in `server.mjs`; the route handlers call the existing authentication and `NodeManager` implementation.

## Connection and authentication

All production portal-to-Agent traffic must use HTTPS. A development exception is allowed for HTTP localhost only.

The operator configures `EVECHAIN_NODE_ALLOWED_ORIGINS` as a comma-separated list of exact HTTPS origins. The Agent:
- permits same-origin requests;
- emits CORS headers only for same-origin or explicitly allowlisted origins;
- handles preflight `OPTIONS` requests for `GET, POST, DELETE`;
- permits only `Content-Type` and `Authorization` request headers;
- does not allow wildcard origins or cross-origin cookies.

Login, first-run setup and recovery return a random 256-bit session token in the JSON field `sessionToken`. Send that token on protected requests:

```http
Authorization: Bearer <sessionToken>
```

Sessions live in Agent memory for up to 12 hours. They are invalidated when the Agent restarts. The portal keeps the token in page memory only; reloads require a new login. Logout revokes the bearer token. Cookie authentication remains available for same-origin compatibility.

## Public routes

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/healthz` | Agent liveness and API version |
| GET | `/api/session` | Authentication and first-run status |
| POST | `/api/setup` | Create the first administrator using the one-time setup token |
| POST | `/api/session` | Authenticate with the administrator password |
| POST | `/api/recover` | Consume a server-issued administrator recovery token |

## Protected routes

All of these routes require an authenticated session. State-changing requests also require a valid `Origin` header and pass the same-origin / allowlisted-origin check.

| Method | Route | Purpose |
|---|---|---|
| DELETE | `/api/session` | Revoke the current session |
| GET | `/api/bootstrap` | Core and canonical Beta network readiness |
| GET | `/api/node` | Node provisioning and runtime status |
| GET | `/api/logs` | Recent node runtime logs |
| GET | `/api/provider-metadata` | Public node identity record |
| POST | `/api/preflight` | Validate operator endpoint and local port configuration |
| POST | `/api/node` | Provision and start the non-signing Beta Full Node |
| POST | `/api/node/action` | Start, stop or restart the node |
| POST | `/api/node/manifest` | Verify and install a quorum-signed NetworkManifest |

## Network trust requirements

The API is not a substitute for Core verification. The Agent loads the canonical Beta network artifacts from protected server-side paths, invokes the installed Core binary to verify genesis and signed manifests, provisions identity locally, and persists node data on the operator host. The browser cannot upload an alternate genesis or choose replacement bootstrap peers.

The Agent currently supports one non-signing Beta Full Node per installation. A different operator can deploy another Agent instance with independent data, identity, ports and infrastructure.
