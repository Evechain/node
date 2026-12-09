import { getCloudflareContext } from "@opennextjs/cloudflare";
import { startDaytonaDeviceAuthorization } from "../../../../../../lib/daytona-oauth.mjs";
import { enforceRateLimit } from "../../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../../lib/account-auth.mjs";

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
    if (!account) {
      return Response.json({ error: "Sign in to Evechain before connecting Daytona." }, { status: 401 });
    }
    await enforceRateLimit(request, env.DB, "daytona-oauth-start", 4);
    const flow = await startDaytonaDeviceAuthorization(env.DB, env, account.id);
    return Response.json(flow, {
      status: 201,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona sign-in could not be started.";
    return Response.json({ error: message }, {
      status: error?.status || (/Too many requests/i.test(message) ? 429 : 503),
      headers: { "Cache-Control": "no-store" }
    });
  }
}
