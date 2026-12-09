import { getCloudflareContext } from "@opennextjs/cloudflare";
import { inspectProvider, listProviders } from "../../../../../lib/cloud-providers.mjs";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import {
  deleteProviderConnection,
  getProviderConnection,
  getProviderConnectionCredential
} from "../../../../../lib/provider-connections.mjs";
import { getDaytonaApiCredential } from "../../../../../lib/daytona-oauth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

export async function GET(request, { params }) {
  try {
    const { provider } = await params;
    if (!listProviders().some(item => item.id === provider)) return json({ error: "Provider not found." }, 404);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to Evechain to view this provider connection." }, 401);
    await enforceRateLimit(request, env.DB, "provider-connection-read", 10);
    const connection = await getProviderConnection(env.DB, account.id, provider);
    if (!connection) return json({ error: "This provider is not connected to your Evechain account." }, 404);
    const authorization = provider === "daytona"
      ? await getDaytonaApiCredential(env.DB, env, account.id)
      : {
          credential: await getProviderConnectionCredential(env.DB, env, account.id, provider),
          options: {
            apiVersion: connection.apiVersion || undefined,
            ...(provider === "github-codespaces" && connection.accountLabel
              ? { accountLabel: connection.accountLabel }
              : {})
          }
        };
    const result = await inspectProvider(provider, authorization.credential, authorization.options);
    return json({ ...result, connection });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load the saved provider connection.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : /not supported/i.test(message) ? 400 : 503);
    return json({ error: message }, status);
  }
}

export async function DELETE(request, { params }) {
  try {
    requireSameOrigin(request);
    const { provider } = await params;
    if (!listProviders().some(item => item.id === provider)) return json({ error: "Provider not found." }, 404);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to Evechain to disconnect this provider." }, 401);
    await enforceRateLimit(request, env.DB, "provider-connection-delete", 8);
    const disconnected = await deleteProviderConnection(env.DB, account.id, provider);
    return json({ disconnected, provider });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not disconnect this provider.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 400);
    return json({ error: message }, status);
  }
}
