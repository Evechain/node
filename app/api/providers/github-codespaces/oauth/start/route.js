import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../../lib/account-auth.mjs";
import { startGitHubCodespacesOAuth } from "../../../../../../lib/github-codespaces.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) {
      return Response.json({ error: "Account service is unavailable." }, { status: 503 });
    }
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return Response.json({ error: "Sign in to Evechain before connecting GitHub Codespaces." }, { status: 401 });
    await enforceRateLimit(request, env.DB, "github-codespaces-oauth-start", 5);
    const result = await startGitHubCodespacesOAuth(env.DB, request, env, account.id);
    return Response.json(
      { authorizationUrl: result.authorizationUrl },
      { headers: { "Cache-Control": "no-store", "Set-Cookie": result.cookie } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub Codespaces authorization could not be started.";
    return Response.json({ error: message }, { status: error.status || 503, headers: { "Cache-Control": "no-store" } });
  }
}
