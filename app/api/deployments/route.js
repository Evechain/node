import { getCloudflareContext } from "@opennextjs/cloudflare";
import { deploymentCapabilities, enforceRateLimit } from "../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../lib/account-auth.mjs";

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

export async function GET(request) {
  try {
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to view your deployment history." }, 401);
    await enforceRateLimit(request, env.DB, "deployments-list", 30);
    const limit = safeLimit(new URL(request.url).searchParams.get("limit"));
    const result = await env.DB.prepare(
      "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
      "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
      "FROM deployments WHERE account_id=? ORDER BY created_at DESC LIMIT ?"
    ).bind(account.id, limit).all();
    const rows = result.results || [];
    const grouped = await readEvents(env.DB, rows.map(row => row.id));
    return json({
      deployments: rows.map(row => presentDeployment(row, grouped.get(row.id) || [])),
      count: rows.length,
      limit,
      capabilities: await deploymentCapabilities(env)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment history is unavailable.";
    const status = error.status || (/Too many requests/i.test(message) ? 429 : 503);
    return json({ error: message }, status);
  }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const {env}=getCloudflareContext();
    if(!await accountSchemaReady(env.DB)) return json({accepted:false,code:"ACCOUNT_SERVICE_UNAVAILABLE",error:"Account service is not initialized."},503);
    if(!await getAccountFromRequest(env.DB,request)) return json({accepted:false,code:"AUTHENTICATION_REQUIRED",error:"Sign in to Evechain before requesting a deployment."},401);
    const state=await deploymentCapabilities(env);
    if(!state.provisioningEnabled) return json({
      accepted:false,code:state.code,
      error:"No server was created and no cloud charges were made. "+state.reason
    },503);
    return json({accepted:false,code:"VM_PROVISIONING_NOT_ACCEPTED",error:"Provider VM creation is not enabled in this deployment environment."},503);
  } catch(error) {
    return json({accepted:false,code:"DEPLOYMENT_CHECK_FAILED",error:error.message||"Deployment could not be checked."},error.status||503);
  }
}
