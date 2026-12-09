import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";
import { inspectProvider, runProviderSessionAction } from "../../../../../lib/cloud-providers.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function authorized(request, scope, maximum) {
  const { env } = getCloudflareContext();
  if (!await accountSchemaReady(env.DB)) throw Object.assign(new Error("Account service is unavailable."), { status: 503 });
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw Object.assign(new Error("Sign in to Evechain to manage GitHub Codespaces."), { status: 401 });
  await enforceRateLimit(request, env.DB, scope, maximum);
  const credential = await getProviderConnectionCredential(env.DB, env, account.id, "github-codespaces");
  if (!credential) throw Object.assign(new Error("Connect GitHub Codespaces to your Evechain account first."), { status: 409 });
  return { env, account, credential };
}

async function readBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 8192) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  const raw = await request.text();
  if (raw.length > 8192) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  try { return JSON.parse(raw || "{}"); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 }); }
}

export async function GET(request) {
  try {
    const { credential } = await authorized(request, "github-codespaces-list", 20);
    const result = await inspectProvider("github-codespaces", credential);
    return json({
      provider: "github-codespaces",
      account: result.account,
      sandboxes: result.sandboxes || [],
      maxLifetimeHours: 12,
      runtimeWarning: result.runtimeWarning,
      refreshedAt: Date.now()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub Codespaces could not be loaded.";
    return json({ error: message }, error.status || (/Too many requests/i.test(message) ? 429 : 503));
  }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const body = await readBody(request);
    const action = String(body.action || "");
    const { credential } = await authorized(
      request,
      "github-codespaces-mutate",
      action === "createSandbox" ? 3 : 12
    );
    const supported = ["createSandbox", "sandboxStatus", "startSandbox", "resumeSandbox", "pauseSandbox", "stopSandbox", "deleteSandbox"];
    if (!supported.includes(action)) return json({ error: "Choose a supported GitHub Codespaces action." }, 400);

    if (action === "createSandbox") {
      if (body.acknowledgeLifecycle !== true) {
        return json({
          error: "Confirm that you understand GitHub Codespaces is temporary compute with a 12-hour maximum lifetime and GitHub billing before creating it.",
          code: "GITHUB_CODESPACES_LIFECYCLE_ACKNOWLEDGEMENT_REQUIRED",
          created: false
        }, 400);
      }
      if (typeof body.repository !== "string" || body.repository.length > 220 ||
          typeof body.ref !== "string" || body.ref.length > 200) {
        return json({ error: "Enter a GitHub repository and branch/ref.", created: false }, 400);
      }
      const result = await runProviderSessionAction("github-codespaces", credential, action, {
        repository: body.repository,
        ref: body.ref,
        idleTimeoutMinutes: body.idleTimeoutMinutes,
        autoDeployNode: body.autoDeployNode === true
      });
      return json({
        provider: "github-codespaces",
        action,
        accepted: true,
        result,
        created: true,
        maxLifetimeHours: 12
      }, 202);
    }

    if (typeof body.codespaceName !== "string" || body.codespaceName.length > 100) {
      return json({ error: "A valid GitHub Codespace name is required." }, 400);
    }
    if (action === "deleteSandbox" && body.confirmDelete !== true) {
      return json({ error: "Confirm Codespace deletion before continuing.", code: "GITHUB_CODESPACE_DELETE_CONFIRMATION_REQUIRED" }, 400);
    }
    const result = await runProviderSessionAction("github-codespaces", credential, action, body.codespaceName);
    return json({
      provider: "github-codespaces",
      action,
      accepted: true,
      result,
      deleted: action === "deleteSandbox"
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub Codespaces operation failed.";
    return json({ error: message, accepted: false }, error.status || (/Too many requests/i.test(message) ? 429 : 422));
  }
}
