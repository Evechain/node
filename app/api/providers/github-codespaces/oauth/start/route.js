import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../../lib/account-auth.mjs";
import { startGitHubCodespacesOAuth } from "../../../../../../lib/github-codespaces.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function redirectWithCookie(location, cookie) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
  });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function redirectWithError(request, message) {
  const destination = new URL("/deploy", request.url);
  destination.searchParams.set("provider", "github-codespaces");
  destination.searchParams.set("connection_error", String(message || "GitHub connection could not be started.").slice(0, 240));
  destination.hash = "provider-connection";
  return new Response(null, {
    status: 303,
    headers: {
      Location: destination.toString(),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}

// A top-level browser navigation is more reliable than fetching the OAuth URL
// and navigating afterward: the browser receives the state cookie and follows
// the GitHub redirect in one uninterrupted flow.
export async function GET(request) {
  try {
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) {
      return redirectWithError(request, "Evechain account storage is unavailable. Try again shortly.");
    }
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) {
      return redirectWithError(request, "Sign in to Evechain before connecting GitHub Codespaces.");
    }
    await enforceRateLimit(request, env.DB, "github-codespaces-oauth-start", 5);
    const result = await startGitHubCodespacesOAuth(env.DB, request, env, account.id);
    return redirectWithCookie(result.authorizationUrl, result.cookie);
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub Codespaces authorization could not be started.";
    return redirectWithError(request, message);
  }
}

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
