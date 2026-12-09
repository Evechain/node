import { getCloudflareContext } from "@opennextjs/cloudflare";
import { runProviderSessionAction, inspectProvider } from "../../../../../lib/cloud-providers.mjs";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnection, getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function readLimitedJson(request, limit = 4096) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > limit) {
    throw Object.assign(new Error("Request body is too large."), { status: 413 });
  }
  const raw = await request.text();
  if (raw.length > limit) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  try { return JSON.parse(raw || "{}"); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 }); }
}

async function getDaytonaAccount(request) {
  const { env } = getCloudflareContext();
  if (!await accountSchemaReady(env.DB)) {
    throw Object.assign(new Error("Account service is unavailable."), { status: 503 });
  }
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw Object.assign(new Error("Sign in to Evechain to manage Daytona sandboxes."), { status: 401 });
  const connection = await getProviderConnection(env.DB, account.id, "daytona");
  const credentials = await getProviderConnectionCredential(env.DB, env, account.id, "daytona");
  if (!credentials) throw Object.assign(new Error("Connect and verify your Daytona account first."), { status: 409 });
  return { env, account, credentials, apiVersion: connection?.apiVersion || (credentials.startsWith("dtn_") ? "v2" : "v0") };
}

export async function GET(request) {
  try {
    const { env, credentials, apiVersion } = await getDaytonaAccount(request);
    await enforceRateLimit(request, env.DB, "daytona-sandbox-list", 20);
    const result = await inspectProvider("daytona", credentials, { apiVersion });
    return json({
      provider: "daytona",
      sandboxes: Array.isArray(result.sandboxes) ? result.sandboxes : [],
      snapshots: Array.isArray(result.snapshots) ? result.snapshots : [],
      plans: Array.isArray(result.plans) ? result.plans : [],
      apiVersion: result.apiVersion || "v0",
      sandboxCatalogError: [
        result.sandboxCatalogError,
        result.sandboxClassAvailabilityError,
        result.snapshotCatalogError
      ].filter(Boolean).join(" ") || null,
      imageCatalogError: result.imageCatalogError || null,
      canCreateSandbox: result.canCreateSandbox ?? result.createAllowed ?? null,
      canDeleteSandbox: result.canDeleteSandbox ??
        (result.apiVersion === "v2" && Array.isArray(result.projectPermissions)
          ? result.projectPermissions.includes("delete:sandboxes")
          : null),
      permissions: result.permissions || result.projectPermissions || [],
      account: result.account,
      refreshedAt: Date.now()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona sandboxes could not be loaded.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 503);
    return json({ error: message }, status);
  }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env, credentials, apiVersion } = await getDaytonaAccount(request);
    const body = await readLimitedJson(request);
    const action = String(body.action || "");
    const supported = ["createSandbox", "sandboxStatus", "startSandbox", "resumeSandbox", "pauseSandbox", "stopSandbox", "deleteSandbox"];
    if (!supported.includes(action)) return json({ error: "Choose a supported Daytona sandbox action." }, 400);

    if (action === "createSandbox" && body.acknowledgeUsageBilling !== true) {
      return json({
        error: "Confirm that you understand Daytona's one-time Starter credits and possible pay-as-you-go charges before creating compute.",
        code: "DAYTONA_BILLING_ACKNOWLEDGEMENT_REQUIRED",
        created: false,
        chargesIncurred: false
      }, 400);
    }
    if (action === "deleteSandbox" && body.confirmDelete !== true) {
      return json({ error: "Confirm sandbox deletion before continuing.", code: "DAYTONA_DELETE_CONFIRMATION_REQUIRED" }, 400);
    }
    if (action !== "createSandbox" && typeof body.sandboxId !== "string") {
      return json({ error: "A Daytona sandbox ID is required." }, 400);
    }

    await enforceRateLimit(request, env.DB, "daytona-sandbox-mutate", action === "createSandbox" ? 3 : 12);
    if (action === "createSandbox" &&
        (typeof body.snapshot !== "string" || body.snapshot.length > 160 ||
         typeof body.target !== "string" || body.target.length > 80)) {
      return json({ error: "Select a Daytona Linux VM snapshot and its available region." }, 400);
    }
    const argument = action === "createSandbox"
      ? { snapshot: body.snapshot, target: body.target }
      : body.sandboxId;
    const result = await runProviderSessionAction("daytona", credentials, action, argument, { apiVersion });
    return json({
      provider: "daytona",
      action,
      accepted: true,
      result,
      created: action === "createSandbox",
      deleted: action === "deleteSandbox",
      chargeDisclosure: "Daytona usage is billed by Daytona. Starter includes a one-time credit; usage beyond available credits is billable."
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona sandbox action failed.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 422);
    return json({ error: message, accepted: false }, status);
  }
}
