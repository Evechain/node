import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities, enforceRateLimit } from "../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../lib/account-auth.mjs";
import { listProviders, inspectProvider } from "../../../lib/cloud-providers.mjs";
import {
  getProviderConnectionCredential,
  listProviderConnections
} from "../../../lib/provider-connections.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PAGE_SIZE = 50;

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function safeLimit(value) {
  const parsed = Number.parseInt(String(value || "20"), 10);
  return Number.isFinite(parsed) ? Math.min(MAX_PAGE_SIZE, Math.max(1, parsed)) : 20;
}

function progressFor(status) {
  const values = {
    validating_request: 3,
    authorizing_provider: 8,
    creating_server: 16,
    server_created: 23,
    bootstrapping_os: 30,
    installing_dependencies: 40,
    building_core: 50,
    installing_node_agent: 63,
    verifying_beta_network: 74,
    creating_node_identity: 80,
    configuring_rpc: 87,
    starting_node: 93,
    waiting_for_sync: 97,
    ready: 100,
    failed: 0,
    cleanup_required: 0,
    deleted: 0
  };
  return values[status] ?? 0;
}

function presentDeployment(row, events = []) {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    progress: progressFor(row.status),
    region: row.region,
    plan: row.plan,
    providerResourceId: row.provider_resource_id || null,
    publicIpv4: row.public_ipv4 || null,
    publicIpv6: row.public_ipv6 || null,
    nodeAgentUrl: row.node_agent_url || null,
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    deletedAt: row.deleted_at,
    events
  };
}

async function readEvents(db, deploymentIds) {
  if (!deploymentIds.length) return new Map();
  const placeholders = deploymentIds.map(() => "?").join(",");
  const result = await db.prepare(
    "SELECT deployment_id,event_type,message,created_at FROM deployment_events " +
    "WHERE deployment_id IN (" + placeholders + ") ORDER BY id ASC"
  ).bind(...deploymentIds).all();
  const grouped = new Map();
  for (const row of result.results || []) {
    const events = grouped.get(row.deployment_id) || [];
    events.push({ type: row.event_type, message: row.message, createdAt: row.created_at });
    grouped.set(row.deployment_id, events);
  }
  return grouped;
}

function presentConnectedProviders(connections, providers, capabilities) {
  const providerMap = new Map(providers.map(provider => [provider.id, provider]));
  return connections.map(connection => {
    const provider = providerMap.get(connection.provider);
    return {
      id: connection.provider,
      name: provider?.name || connection.provider,
      catalogMode: connection.catalogMode || provider?.catalogMode || "plans",
      accountLabel: connection.accountLabel,
      connectedAt: connection.connectedAt,
      updatedAt: connection.updatedAt,
      verifiedAt: connection.verifiedAt,
      serverProvisioning: Boolean(provider?.serverProvisioning && capabilities.provisioningEnabled),
      sandboxProvisioning: provider?.sandboxProvisioning === true,
      canRunNode: Boolean(provider?.serverProvisioning && capabilities.provisioningEnabled),
      isNotebookRuntime: connection.catalogMode === "notebooks" || provider?.catalogMode === "notebooks",
      isSandboxRuntime: connection.catalogMode === "sandboxes" || provider?.catalogMode === "sandboxes",
      manageUrl: "/deploy?provider=" + encodeURIComponent(connection.provider) + "#provider-connection"
    };
  });
}

export async function GET(request) {
  try {
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to view your deployment history." }, 401);
    await enforceRateLimit(request, env.DB, "deployments-list", 30);
    const limit = safeLimit(new URL(request.url).searchParams.get("limit"));
    const [result, connections, capabilities] = await Promise.all([
      env.DB.prepare(
        "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
        "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
        "FROM deployments WHERE account_id=? ORDER BY created_at DESC LIMIT ?"
      ).bind(account.id, limit).all(),
      listProviderConnections(env.DB, account.id),
      deploymentCapabilities(env)
    ]);
    const rows = result.results || [];
    const grouped = await readEvents(env.DB, rows.map(row => row.id));
    return json({
      deployments: rows.map(row => presentDeployment(row, grouped.get(row.id) || [])),
      connectedProviders: presentConnectedProviders(connections, listProviders(), capabilities),
      count: rows.length,
      connectedProviderCount: connections.length,
      limit,
      capabilities
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment history is unavailable.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 503);
    return json({ error: message }, status);
  }
}

async function readRequestBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 4096) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  const text = await request.text();
  if (text.length > 4096) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  try { return JSON.parse(text || "{}"); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 }); }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({
      accepted: false, code: "ACCOUNT_SERVICE_UNAVAILABLE",
      error: "Account service is not initialized."
    }, 503);

    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({
      accepted: false, code: "AUTHENTICATION_REQUIRED",
      error: "Sign in to Evechain before requesting a deployment."
    }, 401);

    await enforceRateLimit(request, env.DB, "deployment-preflight", 5);
    const body = await readRequestBody(request);
    const providerId = typeof body.provider === "string" ? body.provider : "";
    const provider = listProviders().find(item => item.id === providerId);
    if (!provider) return json({
      accepted: false, code: "PROVIDER_NOT_SUPPORTED",
      error: "Choose a provider from the Evechain provider directory."
    }, 400);

    const connections = await listProviderConnections(env.DB, account.id);
    const connection = connections.find(item => item.provider === providerId);
    if (!connection) return json({
      accepted: false,
      code: "PROVIDER_NOT_CONNECTED",
      error: "Connect and verify this provider account before requesting a node deployment.",
      noServerCreated: true,
      chargesIncurred: false
    }, 409);

    const credentials = await getProviderConnectionCredential(env.DB, env, account.id, providerId);
    if (!credentials) return json({
      accepted: false, code: "PROVIDER_CREDENTIAL_MISSING",
      error: "The saved provider credential is unavailable. Update the provider connection and retry.",
      noServerCreated: true,
      chargesIncurred: false
    }, 409);

    // This is a real read-only call to the provider API. It verifies the saved
    // authorization at launch time but does not create or modify cloud resources.
    let providerResult;
    try {
      providerResult = await inspectProvider(providerId, credentials);
    } catch (error) {
      return json({
        accepted: false,
        code: "PROVIDER_AUTHORIZATION_FAILED",
        provider: providerId,
        providerName: provider.name,
        error: error instanceof Error ? error.message : "The saved provider authorization could not be verified.",
        noServerCreated: true,
        chargesIncurred: false
      }, 422);
    }

    const capabilities = await deploymentCapabilities(env);
    const isNotebookRuntime = provider.catalogMode === "notebooks" || connection.catalogMode === "notebooks";
    const isDaytonaSandbox = provider.catalogMode === "sandboxes" || connection.catalogMode === "sandboxes";
    const isTemporaryCompute = isNotebookRuntime || isDaytonaSandbox;
    const runtimeWarning = isDaytonaSandbox
      ? "Daytona provides persistent Linux sandboxes, not guaranteed 24/7 VPS hosting. Starter credits are one-time, Starter sessions are limited to one hour, and usage after credits may be billed. Filesystem state survives stop/start; you are responsible for starting or stopping compute and for any Daytona usage."
      : isNotebookRuntime
        ? provider.name + " is a temporary compute runtime. It may stop sessions, restrict inbound networking or discard local storage; continuing is at your own risk and persistent uptime is not guaranteed."
        : "Evechain does not reject a provider because its machine appears undersized. A low-resource server may fail during compilation, fall behind synchronization or stop under load. You are responsible for selecting the machine and for provider billing, availability and operating limits.";
    const providerLifecycleReady = provider.serverProvisioning === true || provider.sandboxProvisioning === true;
    const checks = [
      { id: "provider_account", label: "Provider account authorization", ready: true, message: "The saved credential was accepted by " + provider.name + "." },
      { id: "provider_vm_lifecycle", label: provider.sandboxProvisioning ? "Sandbox create, inspect, start, stop and delete adapter" : "Provider VM create, inspect and delete adapter", ready: providerLifecycleReady, message: providerLifecycleReady ? (provider.sandboxProvisioning ? "The provider's persistent sandbox lifecycle is available. This is not a generic VPS." : "The provider VM lifecycle adapter is enabled.") : "Evechain does not yet have a tested create, inspect and delete adapter for this provider." },
      { id: "beta_bootstrap", label: "Canonical Evechain Beta bootstrap", ready: capabilities.betaBootstrapReady === true, message: capabilities.betaBootstrapReady ? "The pinned Beta network package is configured." : "The canonical Beta genesis, commitment, Core and Node Agent revisions, and approved bootstrap peers are not configured in the production Worker." },
      { id: "deployment_service", label: "Deployment service", ready: capabilities.databaseReady === true, message: capabilities.databaseReady ? "The deployment database is available." : "The deployment database is not ready." },
      { id: "deployment_controller", label: "Node provisioning controller", ready: capabilities.provisioningEnabled === true, message: capabilities.provisioningEnabled ? "The verified deployment controller is enabled." : "The production deployment controller is still fail-closed until the provider create pipeline passes end-to-end acceptance." }
    ];
    const ready = checks.every(check => check.ready) && capabilities.provisioningEnabled === true;
    if (!ready) {
      return json({
        accepted: false,
        stage: "preflight",
        code: !capabilities.betaBootstrapReady ? "BETA_BOOTSTRAP_NOT_CONFIGURED" : !providerLifecycleReady ? "PROVIDER_VM_LIFECYCLE_NOT_IMPLEMENTED" : capabilities.code,
        provider: providerId,
        providerName: provider.name,
        accountLabel: connection.accountLabel,
        providerVerified: true,
        bestEffort: true,
        runtimeWarning,
        runtimeType: isDaytonaSandbox ? "persistent-sandbox" : isNotebookRuntime ? "temporary-compute" : "cloud-provider",
        hardwareSuitabilityEnforced: false,
        regionsAvailable: Array.isArray(providerResult.regions) ? providerResult.regions.length : null,
        machinePlansAvailable: Array.isArray(providerResult.plans) ? providerResult.plans.length : null,
        checks,
        blockers: checks.filter(check => !check.ready).map(check => check.message),
        error: "Evechain successfully contacted " + provider.name + ". Hardware suitability is not used to reject your request; the launch is waiting on the provider automation and trusted Beta network requirements listed below.",
        noServerCreated: true,
        chargesIncurred: false
      }, 409);
    }

    // A provider is never charged until a separately reviewed create flow
    // confirms a specific region, machine size and user-approved price.
    return json({
      accepted: false,
      code: "DEPLOYMENT_REVIEW_REQUIRED",
      provider: providerId,
      providerName: provider.name,
      error: "The provider is ready. A machine, region and price confirmation must be selected before a server can be created.",
      noServerCreated: true,
      chargesIncurred: false
    }, 409);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment preflight failed.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 503);
    return json({
      accepted: false,
      code: "DEPLOYMENT_CHECK_FAILED",
      error: message,
      noServerCreated: true,
      chargesIncurred: false
    }, status);
  }
}
