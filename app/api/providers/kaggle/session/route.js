import { getCloudflareContext } from "@opennextjs/cloudflare";
import { runProviderSessionAction } from "../../../../../lib/cloud-providers.mjs";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readLimitedJson(request, limit = 4096) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > limit) {
    throw Object.assign(new Error("Request body is too large."), { status: 413 });
  }
  if (!request.body) throw Object.assign(new Error("Request body is required."), { status: 400 });
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw Object.assign(new Error("Request body is too large."), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 });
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
    if (!account) {
      return Response.json({ error: "Sign in to Evechain to use Kaggle Compute." }, { status: 401 });
    }
    await enforceRateLimit(request, env.DB, "kaggle-session", 12);
    const body = await readLimitedJson(request, 24576);
    const action = body.action;
    const notebook = body.notebook;
    if (!["startSession", "sessionStatus"].includes(action)) {
      return Response.json({ error: "Choose a supported Kaggle session action." }, { status: 400 });
    }
    if (typeof notebook !== "string" || notebook.length < 3 || notebook.length > 512) {
      return Response.json({ error: "Select a valid Kaggle notebook." }, { status: 400 });
    }
    const credentials = await getProviderConnectionCredential(env.DB, env, account.id, "kaggle");
    if (!credentials) {
      return Response.json({ error: "Connect Kaggle in the provider directory before starting a notebook session." }, { status: 409 });
    }
    const result = await runProviderSessionAction("kaggle", credentials, action, notebook);
    return Response.json(result, {
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not complete the Kaggle session request.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : /database.*unavailable/i.test(message) ? 503 : 422);
    return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
