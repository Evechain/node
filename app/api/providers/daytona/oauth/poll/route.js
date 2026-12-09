import { getCloudflareContext } from "@opennextjs/cloudflare";
import { pollDaytonaDeviceAuthorization } from "../../../../../../lib/daytona-oauth.mjs";
import { enforceRateLimit } from "../../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../../lib/account-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readFlowId(request) {
  let raw;
  try { raw = await request.text(); } catch {
    throw Object.assign(new Error("A Daytona authorization flow ID is required."), { status: 400 });
  }
  if (raw.length > 1024) {
    throw Object.assign(new Error("Request body is too large."), { status: 413 });
  }
  let body;
  try { body = JSON.parse(raw); } catch {
    throw Object.assign(new Error("A Daytona authorization flow ID is required."), { status: 400 });
  }
  const flowId = typeof body?.flowId === "string" ? body.flowId : "";
  if (!/^[0-9a-f-]{36}$/i.test(flowId)) {
    throw Object.assign(new Error("A valid Daytona authorization flow ID is required."), { status: 400 });
  }
  return flowId;
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) {
      return Response.json({ error: "Account service is unavailable." }, { status: 503 });
    }
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) {
      return Response.json({ error: "Sign in to Evechain before completing Daytona sign-in." }, { status: 401 });
    }
    await enforceRateLimit(request, env.DB, "daytona-oauth-poll", 24);
    const flowId = await readFlowId(request);
    const result = await pollDaytonaDeviceAuthorization(env.DB, env, account.id, flowId);
    return Response.json(result, {
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona authorization could not be checked.";
    return Response.json({ error: message }, {
      status: error?.status || (/Too many requests/i.test(message) ? 429 : 503),
      headers: { "Cache-Control": "no-store" }
    });
  }
}
