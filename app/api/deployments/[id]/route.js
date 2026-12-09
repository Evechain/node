import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest } from "../../../../lib/account-auth.mjs";
import { enforceRateLimit } from "../../../../lib/deployment-runtime.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function progressFor(status) {
  return ({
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
    ready: 100
  })[status] ?? 0;
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(id)) return json({ error: "Invalid deployment ID." }, 400);
    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to view this deployment." }, 401);
    await enforceRateLimit(request, env.DB, "deployment-detail", 30);

    const row = await env.DB.prepare(
      "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
      "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
      "FROM deployments WHERE id=? AND account_id=? LIMIT 1"
    ).bind(id, account.id).first();
    if (!row) return json({ error: "Deployment not found in this Evechain account." }, 404);

    const result = await env.DB.prepare(
      "SELECT event_type,message,created_at FROM deployment_events WHERE deployment_id=? ORDER BY id ASC"
    ).bind(id).all();
    const events = (result.results || []).map(event => ({
      type: event.event_type,
      message: event.message,
      createdAt: event.created_at
    }));
    return json({
      deployment: {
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
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Deployment details are unavailable.";
    return json({ error: message }, error.status || (/Too many requests/i.test(message) ? 429 : 503));
  }
}
