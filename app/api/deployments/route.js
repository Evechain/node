import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities, enforceRateLimit } from "../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../lib/account-auth.mjs";
import { listProviders, inspectProvider, runProviderServerAction } from "../../../lib/cloud-providers.mjs";
import {
  getProviderConnectionCredential,
  listProviderConnections
} from "../../../lib/provider-connections.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PAGE_SIZE = 50;
const DEFAULT_CORE_COMMIT = "8ecbb32628cb4b69abbff043da7a252e528210e5";
const DEFAULT_NODE_AGENT_COMMIT = "4b49d0365f77914a00f7e5b2deec8f025efda62d";
const MINIMUM_NODE = { vcpus: 4, memoryGb: 8, diskGb: 80 };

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
    waiting_for_beta_trust: 82,
    waiting_for_sync: 97,
    ready: 100,
    failed: 0,
    cleanup_required: 0,
    deleted: 0
  };
  return values[status] ?? 0;
}

function codespacesProgressFor(status, stage) {
  if (status === "ready") return 100;
  if (status === "failed") return 0;
  const stages = {
    waiting_for_agent: 2,
    preparing_runtime: 10,
    building_core: 30,
    exposing_network_ports: 62,
    verifying_beta_network: 74,
    starting_node: 86,
    node_starting: 88,
    waiting_for_peers: 93,
    node_process_started: 95,
    node_online_syncing: 98,
    node_restarting: 86,
    node_health_degraded: 90
  };
  return stages[stage] ?? (status === "queued" ? 2 : status === "blocked" ? 75 : 10);
}

function temporaryRuntimeProgressFor(status, stage) {
  if (status === "ready") return 100;
  if (status === "failed") return 0;
  if (status === "blocked") return 82;
  const stages = {
    starting_runtime: 5,
    notebook_submitted: 8,
    notebook_running: 18,
    waiting_for_network: 18,
    network_unavailable: 14,
    waiting_for_bootstrap_network: 14,
    preparing_runtime: 12,
    fetching_sources: 24,
    building_core: 48,
    verifying_beta_network: 72,
    creating_node_identity: 84,
    node_running: 100
  };
  return stages[stage] ?? 12;
}

function deploymentListPriority(item) {
  if ([
    "queued", "running",
    "creating_server", "server_created", "bootstrapping_os",
    "installing_dependencies", "building_core", "installing_node_agent",
    "verifying_beta_network", "creating_node_identity",
    "waiting_for_beta_trust", "waiting_for_sync",
    "starting_codespace", "waiting_for_agent",
    "preparing_runtime", "notebook_submitted", "notebook_running",
    "waiting_for_network"
  ].includes(String(item.status || "").toLowerCase())) return 0;
  return item.status === "ready" ? 1 : 2;
}

function presentTemporaryRuntimeJob(row) {
  const terminal = ["ready", "blocked", "failed"].includes(row.status);
  return {
    id: row.job_id,
    deploymentType: "temporary_runtime",
    provider: row.provider,
    status: row.status,
    progress: temporaryRuntimeProgressFor(row.status, row.stage),
    region: row.provider === "kaggle" ? "Kaggle temporary runtime" : "Daytona temporary runtime",
    plan: row.provider === "kaggle" ? "Private script notebook " + row.resource_id : "Sandbox " + row.resource_id,
    providerResourceId: row.resource_id,
    publicIpv4: null,
    publicIpv6: null,
    nodeAgentUrl: null,
    stage: row.stage,
    message: row.message,
    errorCode: row.status === "failed" || row.status === "blocked" ? row.stage : null,
    errorMessage: row.status === "failed" || row.status === "blocked" ? row.message : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at || (terminal ? row.updated_at : null),
    deletedAt: null,
    events: [{ type: row.stage, message: row.message, createdAt: row.updated_at }]
  };
}

function presentCodespacesJob(row) {
  const createdAt = new Date(Number(row.created_at)).toISOString();
  const updatedAt = new Date(Number(row.updated_at)).toISOString();
  const terminal = ["ready", "blocked", "failed"].includes(row.status);
  return {
    id: row.job_id,
    deploymentType: "codespaces",
    provider: "github-codespaces",
    status: row.status,
    progress: codespacesProgressFor(row.status, row.stage),
    region: "GitHub Codespaces",
    plan: row.codespace_name,
    codespaceName: row.codespace_name,
    stage: row.stage,
    message: row.message,
    providerResourceId: null,
    publicIpv4: null,
    publicIpv6: null,
    nodeAgentUrl: null,
    errorCode: row.status === "failed" || row.status === "blocked" ? row.stage : null,
    errorMessage: row.status === "failed" || row.status === "blocked" ? row.message : null,
    diagnosticOutput: row.diagnostic_output || "",
    diagnosticSource: row.diagnostic_source || "",
    diagnosticUpdatedAt: Number(row.diagnostic_updated_at || 0) || null,
    stageStartedAt: Number(row.stage_started_at || 0) || null,
    createdAt,
    updatedAt,
    completedAt: terminal ? updatedAt : null,
    deletedAt: null,
    events: [{ type: row.stage, message: row.message, createdAt: updatedAt }]
  };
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

function toHex(bytes) {
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function base64Utf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function buildCloudInit(config, nodeAgentCommit) {
  const encodedConfig = base64Utf8(JSON.stringify(config));
  const bootstrapUrl = "https://raw.githubusercontent.com/Evechain/node/" + nodeAgentCommit + "/scripts/bootstrap-cloud-node.sh";
  return [
    "#!/bin/bash",
    "set -Eeuo pipefail",
    "install -d -m 0700 /root/evechain",
    "printf '%s' '" + encodedConfig + "' | base64 -d > /root/evechain/deployment.json",
    "chmod 0600 /root/evechain/deployment.json",
    "curl --proto '=https' --tlsv1.2 -fsSL --retry 3 '" + bootstrapUrl + "' -o /root/evechain/bootstrap-cloud-node.sh",
    "chmod 0700 /root/evechain/bootstrap-cloud-node.sh",
    "exec bash /root/evechain/bootstrap-cloud-node.sh /root/evechain/deployment.json",
    ""
  ].join("\n");
}

function planMetrics(plan, regionId = "") {
  const vcpus = Number(plan.vcpus || 0);
  const memoryGb = Number(plan.memoryGb || (Number(plan.memoryMb || 0) / 1024) || 0);
  const diskGb = Number(plan.diskGb || 0);
  if (plan.priceByRegion && regionId) {
    const regionalPrice = plan.priceByRegion[regionId];
    return {
      vcpus,
      memoryGb,
      diskGb,
      monthly: Number(regionalPrice?.monthly || 0),
      hourly: Number(regionalPrice?.hourly || 0)
    };
  }
  return {
    vcpus,
    memoryGb,
    diskGb,
    monthly: Number(plan.priceMonthly || 0),
    hourly: Number(plan.priceHourly || 0)
  };
}

function providerCatalog(providerId, providerResult) {
  const currency = typeof providerResult.currency === "string" && providerResult.currency.trim()
    ? providerResult.currency.trim()
    : providerId === "hetzner" ? "EUR" : providerId === "digitalocean" ? "USD" : null;
  const regions = Array.isArray(providerResult.regions) ? providerResult.regions : [];
  const plans = Array.isArray(providerResult.plans) ? providerResult.plans : [];
  const eligiblePlans = plans
    .map(plan => {
      const priceByRegion = providerId === "hetzner"
        ? Object.fromEntries((plan.prices || []).map(price => [String(price.region), {
            monthly: Number(price.monthly || 0),
            hourly: Number(price.hourly || 0)
          }]))
        : undefined;
      const pricedRegions = Object.values(priceByRegion || {});
      const defaultPrice = pricedRegions.sort((left, right) => {
        const a = left.monthly > 0 ? left.monthly : left.hourly * 730;
        const b = right.monthly > 0 ? right.monthly : right.hourly * 730;
        return a - b;
      })[0];
      const normalized = {
        ...plan,
        ...(priceByRegion ? {
          priceByRegion,
          priceMonthly: defaultPrice?.monthly || null,
          priceHourly: defaultPrice?.hourly || null
        } : {}),
        priceCurrency: currency
      };
      const metrics = planMetrics(normalized);
      return {
        ...normalized,
        ...metrics,
        priceByRegion,
        meetsMinimum: metrics.vcpus >= MINIMUM_NODE.vcpus &&
          metrics.memoryGb >= MINIMUM_NODE.memoryGb &&
          metrics.diskGb >= MINIMUM_NODE.diskGb
      };
    })
    .filter(plan => plan.meetsMinimum &&
      (plan.priceByRegion
        ? Object.values(plan.priceByRegion).some(price => price.monthly > 0 || price.hourly > 0)
        : plan.monthly > 0 || plan.hourly > 0))
    .slice(0, 100);
  return { regions, plans: eligiblePlans };
}

async function appendEvent(db, deploymentId, type, message) {
  await db.prepare(
    "INSERT INTO deployment_events (deployment_id,event_type,message,created_at) VALUES (?,?,?,?)"
  ).bind(deploymentId, type, String(message || "").slice(0, 500), new Date().toISOString()).run();
}

export async function GET(request) {
  try {
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to view your deployment history." }, 401);
    await enforceRateLimit(request, env.DB, "deployments-list", 30);
    const limit = safeLimit(new URL(request.url).searchParams.get("limit"));
    const [result, connections, capabilities, codespacesResult, temporaryRuntimeResult] = await Promise.all([
      env.DB.prepare(
        "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
        "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
        "FROM deployments WHERE account_id=? ORDER BY CASE WHEN status IN ('ready') THEN 1 WHEN status IN ('failed','cleanup_required','deleted') THEN 2 ELSE 0 END, updated_at DESC, created_at DESC LIMIT ?"
      ).bind(account.id, limit).all(),
      listProviderConnections(env.DB, account.id),
      deploymentCapabilities(env),
      env.DB.prepare(
        "SELECT job_id,codespace_name,status,stage,message,diagnostic_output,diagnostic_source,diagnostic_updated_at,stage_started_at,created_at,updated_at " +
        "FROM evechain_codespaces_node_jobs WHERE account_id=? ORDER BY CASE WHEN status IN ('queued','running') THEN 0 WHEN status='ready' THEN 1 ELSE 2 END, updated_at DESC, created_at DESC LIMIT ?"
      ).bind(account.id, limit).all().catch(error => {
        const message = error instanceof Error ? error.message : String(error || "");
        if (/no such table:\s*evechain_codespaces_node_jobs/i.test(message)) return { results: [] };
        throw error;
      }),
      env.DB.prepare(
        "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
        "FROM temporary_runtime_node_jobs WHERE account_id=? ORDER BY CASE WHEN status IN ('queued','running') THEN 0 WHEN status='ready' THEN 1 ELSE 2 END, updated_at DESC, created_at DESC LIMIT ?"
      ).bind(account.id, limit).all().catch(error => {
        const message = error instanceof Error ? error.message : String(error || "");
        if (/no such table:\s*temporary_runtime_node_jobs/i.test(message)) return { results: [] };
        throw error;
      })
    ]);
    const rows = result.results || [];
    const temporaryRuntimeRowsRaw = temporaryRuntimeResult.results || [];
    const temporaryRuntimeStatus = new Map(temporaryRuntimeRowsRaw.map(row => [row.job_id, row.status]));
    // The temporary runtime row is the canonical view only when it agrees with
    // the original Codespaces job state. If its launch failed, keep displaying
    // the still-active Codespaces request rather than hiding it behind an old
    // failed Kaggle attempt.
    const codespaceRows = (codespacesResult.results || []).filter(row =>
      temporaryRuntimeStatus.get(row.job_id) !== row.status
    );
    const codespaceJobIds = new Set(codespaceRows.map(row => row.job_id));
    const temporaryRuntimeRows = temporaryRuntimeRowsRaw.filter(row =>
      !codespaceJobIds.has(row.job_id)
    );
    const grouped = await readEvents(env.DB, rows.map(row => row.id));
    const deployments = [
      ...rows.map(row => presentDeployment(row, grouped.get(row.id) || [])),
      ...codespaceRows.map(presentCodespacesJob),
      ...temporaryRuntimeRows.map(presentTemporaryRuntimeJob)
    ].sort((left, right) =>
      deploymentListPriority(left) - deploymentListPriority(right) ||
      new Date(right.updatedAt || right.createdAt).getTime() - new Date(left.updatedAt || left.createdAt).getTime()
    ).slice(0, limit);
    return json({
      deployments,
      connectedProviders: presentConnectedProviders(connections, listProviders(), capabilities),
      count: deployments.length,
      vpsDeploymentCount: rows.length,
      codespacesJobCount: codespaceRows.length,
      temporaryRuntimeJobCount: temporaryRuntimeRows.length,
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
  if (Number.isFinite(length) && length > 8192) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  const text = await request.text();
  if (text.length > 8192) throw Object.assign(new Error("Request body is too large."), { status: 413 });
  try { return JSON.parse(text || "{}"); }
  catch { throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 }); }
}

async function loadAuthorizedProvider(env, account, providerId) {
  const provider = listProviders().find(item => item.id === providerId);
  if (!provider) throw Object.assign(new Error("Choose a provider supported by Evechain."), { status: 400 });
  if (!provider.serverProvisioning) {
    throw Object.assign(new Error(
      provider.catalogMode === "notebooks"
        ? "Kaggle notebooks are temporary compute and cannot host a persistent public P2P node."
        : provider.catalogMode === "sandboxes"
          ? "This provider connection manages sandboxes, not public VPS instances with inbound P2P networking."
          : "Evechain does not yet have a real VM create, inspect and delete adapter for this provider."
    ), { status: 409, code: "PROVIDER_VM_LIFECYCLE_NOT_IMPLEMENTED" });
  }

  const connections = await listProviderConnections(env.DB, account.id);
  const connection = connections.find(item => item.provider === providerId);
  if (!connection) {
    throw Object.assign(new Error("Connect and verify this provider account before requesting a node deployment."), {
      status: 409, code: "PROVIDER_NOT_CONNECTED"
    });
  }
  const credentials = await getProviderConnectionCredential(env.DB, env, account.id, providerId);
  if (!credentials) {
    throw Object.assign(new Error("The saved provider credential is unavailable. Reconnect this provider."), {
      status: 409, code: "PROVIDER_CREDENTIAL_MISSING"
    });
  }
  const providerResult = await inspectProvider(providerId, credentials);
  return { provider, connection, credentials, providerResult };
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

    const body = await readRequestBody(request);
    const action = String(body.action || "preflight");
    if (action !== "preflight" && action !== "create") {
      return json({ accepted: false, code: "UNSUPPORTED_DEPLOYMENT_ACTION", error: "Choose preflight or create." }, 400);
    }
    await enforceRateLimit(request, env.DB, action === "create" ? "deployment-create" : "deployment-preflight", action === "create" ? 3 : 10);
    const providerId = typeof body.provider === "string" ? body.provider : "";
    if (!providerId) return json({ accepted: false, code: "PROVIDER_REQUIRED", error: "Choose a cloud provider." }, 400);

    const { provider, connection, credentials, providerResult } = await loadAuthorizedProvider(env, account, providerId);
    const capabilities = await deploymentCapabilities(env);
    if (!capabilities.databaseReady) {
      return json({
        accepted: false, code: "DEPLOYMENT_DATABASE_NOT_READY",
        error: "The deployment database is not ready. No server was created.",
        noServerCreated: true, chargesIncurred: false
      }, 503);
    }

    const catalog = providerCatalog(providerId, providerResult);
    const checks = [
      { id: "provider_account", label: "Provider account authorization", ready: true, message: "The saved provider credential was accepted by " + provider.name + "." },
      { id: "provider_vm_lifecycle", label: "VM creation and lifecycle", ready: true, message: provider.name + " exposes real create, inspect and delete API operations." },
      { id: "deployment_database", label: "Deployment records", ready: true, message: "The production deployment database is available." },
      {
        id: "beta_trust",
        label: "Canonical Beta trust package",
        ready: capabilities.betaBootstrapReady === true,
        message: capabilities.betaBootstrapReady
          ? "The pinned public Beta genesis, commitment, software revisions and approved peers are configured."
          : "The VM can install Core and the Node Agent, but it cannot start a shared Beta node until the canonical genesis, commitment and approved seed peers are configured."
      }
    ];

    if (action === "preflight") {
      return json({
        accepted: true,
        stage: "preflight",
        provider: providerId,
        providerName: provider.name,
        accountLabel: connection.accountLabel,
        providerVerified: true,
        serverProvisioning: true,
        createAllowed: catalog.regions.length > 0 && catalog.plans.length > 0,
        regions: catalog.regions,
        plans: catalog.plans,
        minimumMachine: MINIMUM_NODE,
        nodeActivationEnabled: capabilities.nodeActivationEnabled === true,
        betaBootstrapReady: capabilities.betaBootstrapReady === true,
        runtimeWarning: "The cloud provider bills this server to your account. Evechain creates one Ubuntu 24.04 VM, installs the pinned Core build and Node Agent, and opens TCP 9000 for P2P. Provider usage, bandwidth, IPv4, storage and taxes may be billed separately.",
        checks,
        noServerCreated: true,
        chargesIncurred: false
      });
    }

    if (body.acknowledgeBilling !== true) {
      return json({
        accepted: false,
        code: "BILLING_ACKNOWLEDGEMENT_REQUIRED",
        error: "Confirm the provider's estimated machine price and possible additional usage charges before continuing.",
        noServerCreated: true,
        chargesIncurred: false
      }, 400);
    }

    const idempotencyKey = String(body.idempotencyKey || "");
    if (!/^[a-f0-9-]{36}$/i.test(idempotencyKey)) {
      return json({
        accepted: false,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        error: "Refresh the deployment form and try again. A valid deployment request identifier is required.",
        noServerCreated: true,
        chargesIncurred: false
      }, 400);
    }

    const existing = await env.DB.prepare(
      "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url,error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
      "FROM deployments WHERE account_id=? AND idempotency_key=? LIMIT 1"
    ).bind(account.id, idempotencyKey).first();
    if (existing) {
      return json({
        accepted: true,
        duplicateRequest: true,
        deployment: presentDeployment(existing),
        message: "This deployment request was already accepted. Evechain did not create a second server."
      }, 202);
    }

    const regionId = String(body.region || "");
    const planId = String(body.plan || "");
    const selectedRegion = catalog.regions.find(item => String(item.id) === regionId);
    const selectedPlan = catalog.plans.find(item => String(item.id) === planId);
    if (!selectedRegion || !selectedPlan) {
      return json({
        accepted: false,
        code: "MACHINE_SELECTION_INVALID",
        error: "The selected region or machine is no longer available. Refresh the provider catalogue and choose again.",
        noServerCreated: true,
        chargesIncurred: false
      }, 409);
    }

    const metrics = planMetrics(selectedPlan, regionId);
    if (metrics.vcpus < MINIMUM_NODE.vcpus || metrics.memoryGb < MINIMUM_NODE.memoryGb || metrics.diskGb < MINIMUM_NODE.diskGb) {
      return json({
        accepted: false,
        code: "MACHINE_BELOW_NODE_MINIMUM",
        error: "Choose a machine with at least 4 vCPU, 8 GB RAM and 80 GB storage. The cloud bootstrap compiles the production Core binary on the VM.",
        minimumMachine: MINIMUM_NODE,
        noServerCreated: true,
        chargesIncurred: false
      }, 422);
    }
    if (metrics.monthly <= 0 && metrics.hourly <= 0) {
      return json({
        accepted: false,
        code: "PROVIDER_PRICE_UNAVAILABLE",
        error: "The provider did not return a usable price for this machine. Evechain will not create a paid resource without showing an estimate.",
        noServerCreated: true,
        chargesIncurred: false
      }, 409);
    }

    const deploymentId = crypto.randomUUID();
    const callbackToken = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const adminSetupToken = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const callbackTokenHash = await sha256(callbackToken);
    const coreCommit = String(env.EVECHAIN_CORE_COMMIT || DEFAULT_CORE_COMMIT);
    const nodeAgentCommit = String(env.EVECHAIN_NODE_AGENT_COMMIT || DEFAULT_NODE_AGENT_COMMIT);
    if (!/^[a-f0-9]{40}$/i.test(coreCommit) || !/^[a-f0-9]{40}$/i.test(nodeAgentCommit)) {
      return json({
        accepted: false,
        code: "SOFTWARE_COMMIT_PIN_INVALID",
        error: "The server-side Core or Node Agent release pin is invalid. No server was created.",
        noServerCreated: true,
        chargesIncurred: false
      }, 503);
    }

    const betaReady = capabilities.betaBootstrapReady === true;
    const appOrigin = new URL(String(env.PUBLIC_APP_URL || "https://node.evechain.org")).origin;
    const callbackUrl = new URL("/api/deployments/" + deploymentId + "/bootstrap", appOrigin).toString();
    const config = {
      deploymentId,
      callbackUrl,
      callbackToken,
      adminSetupToken,
      coreCommit,
      nodeAgentCommit,
      betaNetworkId: betaReady ? String(env.EVECHAIN_BETA_NETWORK_ID) : "",
      betaGenesisUrl: betaReady ? String(env.EVECHAIN_BETA_GENESIS_URL) : "",
      betaGenesisCommitment: betaReady ? String(env.EVECHAIN_BETA_GENESIS_COMMITMENT) : "",
      betaManifestUrl: betaReady ? String(env.EVECHAIN_BETA_MANIFEST_URL) : "",
      betaManifestHash: betaReady ? String(env.EVECHAIN_BETA_MANIFEST_HASH).toLowerCase() : "",
      betaManifestSequence: betaReady ? String(env.EVECHAIN_BETA_MANIFEST_SEQUENCE) : "",
      portalOrigin: appOrigin
    };
    const userData = buildCloudInit(config, nodeAgentCommit);
    if (new TextEncoder().encode(userData).byteLength > 24000) {
      return json({
        accepted: false, code: "CLOUD_INIT_TOO_LARGE",
        error: "The deployment bootstrap configuration exceeds the provider user-data limit.",
        noServerCreated: true, chargesIncurred: false
      }, 413);
    }

    const createdAt = new Date().toISOString();
    const planLabel = String(selectedPlan.name || selectedPlan.id);
    await env.DB.prepare(
      "INSERT INTO deployments (id,provider,status,region,plan,bootstrap_token_hash,created_at,updated_at,account_id,idempotency_key) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?)"
    ).bind(
      deploymentId, providerId, "creating_server", regionId, planLabel,
      callbackTokenHash, createdAt, createdAt, account.id, idempotencyKey
    ).run();
    await appendEvent(env.DB, deploymentId, "creating_server", "Evechain accepted the confirmed " + provider.name + " machine request.");

    try {
      const resource = await runProviderServerAction(providerId, credentials, "createServer", {
        deploymentId,
        name: "evechain-" + deploymentId.replace(/-/g, "").slice(0, 16),
        region: regionId,
        plan: planId,
        userData
      });
      if (!resource?.id) throw new Error("The provider did not return a server resource ID.");
      const latest = await env.DB.prepare("SELECT status FROM deployments WHERE id=? LIMIT 1").bind(deploymentId).first();
      const currentStatus = String(latest?.status || "creating_server");
      const initialProgress = progressFor(currentStatus);
      const responseStatus = initialProgress > progressFor("server_created") ? currentStatus : "server_created";
      const publicIpv4 = typeof resource.publicIpv4 === "string" ? resource.publicIpv4 : null;
      const publicIpv6 = typeof resource.publicIpv6 === "string" ? resource.publicIpv6 : null;
      const nodeAgentUrl = publicIpv4 ? "https://" + publicIpv4 : null;
      await env.DB.prepare(
        "UPDATE deployments SET status=?,provider_resource_id=?,public_ipv4=?,public_ipv6=?,node_agent_url=?,updated_at=? WHERE id=?"
      ).bind(responseStatus, String(resource.id), publicIpv4, publicIpv6, nodeAgentUrl, new Date().toISOString(), deploymentId).run();
      await appendEvent(env.DB, deploymentId, "server_created", provider.name + " accepted the VM request. Cloud-init is installing the node software.");
      const row = await env.DB.prepare(
        "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url,error_code,error_message,created_at,updated_at,completed_at,deleted_at FROM deployments WHERE id=? LIMIT 1"
      ).bind(deploymentId).first();
      return json({
        accepted: true,
        stage: "provisioning",
        deployment: presentDeployment(row),
        provider: providerId,
        providerName: provider.name,
        providerResourceId: String(resource.id),
        publicIpv4,
        publicIpv6,
        nodeAgentUrl,
        nodeAgentPort: 443,
        p2pPort: 9000,
        adminSetupToken,
        setupTokenExpires: "This is a one-time first-administrator token. Use it after the Node Agent becomes reachable.",
        betaBootstrapReady: betaReady,
        nodeActivationEnabled: betaReady,
        activationMessage: betaReady
          ? "The Beta trust package is pinned. The host will verify genesis before creating a non-signing node."
          : "The VM and Node Agent will be installed, but the Beta node remains stopped until the canonical public Beta trust package is configured.",
        priceEstimate: {
          monthly: metrics.monthly || null,
          hourly: metrics.hourly || null,
          currency: selectedPlan.priceCurrency
        },
        chargesIncurred: true,
        noServerCreated: false
      }, 202);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The provider did not confirm VM creation.";
      const updated = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE deployments SET status='cleanup_required',error_code='PROVIDER_CREATE_RESULT_UNKNOWN',error_message=?,updated_at=? WHERE id=?"
      ).bind(message.slice(0, 500), updated, deploymentId).run();
      await appendEvent(env.DB, deploymentId, "cleanup_required",
        "The provider did not return a confirmed resource ID. Check the provider account before retrying; a timed-out create request may still have created a billable VM.");
      return json({
        accepted: false,
        code: "PROVIDER_CREATE_RESULT_UNKNOWN",
        deploymentId,
        error: "The provider did not confirm the result of the create request. Check the provider dashboard before retrying so you do not create a duplicate billable server.",
        chargesIncurred: null,
        noServerCreated: null
      }, 502);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment request failed.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 503);
    return json({
      accepted: false,
      code: error.code || "DEPLOYMENT_REQUEST_FAILED",
      error: message,
      noServerCreated: true,
      chargesIncurred: false
    }, status);
  }
}
