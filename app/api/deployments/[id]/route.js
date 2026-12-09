import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../lib/account-auth.mjs";
import { enforceRateLimit } from "../../../../lib/deployment-runtime.mjs";
import { getProviderConnectionCredential } from "../../../../lib/provider-connections.mjs";
import { runProviderServerAction } from "../../../../lib/cloud-providers.mjs";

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
    waiting_for_beta_trust: 82,
    starting_node: 93,
    waiting_for_sync: 97,
    ready: 100,
    failed: 0,
    cleanup_required: 0,
    deleted: 0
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

    let row = await env.DB.prepare(
      "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
      "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
      "FROM deployments WHERE id=? AND account_id=? LIMIT 1"
    ).bind(id, account.id).first();
    if (!row) return json({ error: "Deployment not found in this Evechain account." }, 404);

    // Refresh the real cloud resource through the owner's saved provider credential.
    // Bootstrap callbacks report installation stages; the provider API remains the
    // authoritative source for VM existence and assigned IP addresses.
    if (row.provider_resource_id && !["deleted", "failed"].includes(row.status)) {
      try {
        const credential = await getProviderConnectionCredential(env.DB, env, account.id, row.provider);
        if (credential) {
          const live = await runProviderServerAction(row.provider, credential, "getServer", row.provider_resource_id);
          const ipv4 = typeof live.publicIpv4 === "string" ? live.publicIpv4 : null;
          const ipv6 = typeof live.publicIpv6 === "string" ? live.publicIpv6 : null;
          if ((ipv4 && ipv4 !== row.public_ipv4) || (ipv6 && ipv6 !== row.public_ipv6)) {
            await env.DB.prepare(
              "UPDATE deployments SET public_ipv4=COALESCE(?,public_ipv4),public_ipv6=COALESCE(?,public_ipv6)," +
              "node_agent_url=COALESCE(?,node_agent_url),updated_at=? WHERE id=? AND account_id=?"
            ).bind(ipv4, ipv6, ipv4 ? "https://" + ipv4 : null, new Date().toISOString(), id, account.id).run();
            await env.DB.prepare(
              "INSERT INTO deployment_events (deployment_id,event_type,message,created_at) VALUES (?,?,?,?)"
            ).bind(id, "server_ip_assigned", "The provider confirmed the server's public network address.", new Date().toISOString()).run();
          }
        }
      } catch {
        // Return the last confirmed deployment state when the provider API is temporarily unavailable.
      }
      row = await env.DB.prepare(
        "SELECT id,provider,status,region,plan,provider_resource_id,public_ipv4,public_ipv6,node_agent_url," +
        "error_code,error_message,created_at,updated_at,completed_at,deleted_at " +
        "FROM deployments WHERE id=? AND account_id=? LIMIT 1"
      ).bind(id, account.id).first();
    }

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


export async function DELETE(request, { params }) {
  try {
    requireSameOrigin(request);
    const { id } = await params;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "Invalid deployment ID." }, 400);
    const body = await request.json().catch(() => ({}));
    if (body.confirmDelete !== true) {
      return json({ error: "Confirm that you want to delete this cloud server.", code: "DELETE_CONFIRMATION_REQUIRED" }, 400);
    }

    const { env } = getCloudflareContext();
    if (!await accountSchemaReady(env.DB)) return json({ error: "Account service is unavailable." }, 503);
    const account = await getAccountFromRequest(env.DB, request);
    if (!account) return json({ error: "Sign in to manage this deployment." }, 401);
    await enforceRateLimit(request, env.DB, "deployment-delete", 3);

    const row = await env.DB.prepare(
      "SELECT id,provider,status,provider_resource_id FROM deployments WHERE id=? AND account_id=? LIMIT 1"
    ).bind(id, account.id).first();
    if (!row) return json({ error: "Deployment not found in this Evechain account." }, 404);
    if (row.status === "deleted") return json({ deleted: true, alreadyDeleted: true });
    if (!row.provider_resource_id) {
      return json({
        error: "The provider did not return a confirmed resource ID. Check the provider dashboard and remove any server created for this deployment manually.",
        code: "PROVIDER_RESOURCE_ID_MISSING",
        deleted: false
      }, 409);
    }

    const credentials = await getProviderConnectionCredential(env.DB, env, account.id, row.provider);
    if (!credentials) return json({ error: "Reconnect this provider before deleting the server.", code: "PROVIDER_CREDENTIAL_MISSING" }, 409);
    await runProviderServerAction(row.provider, credentials, "deleteServer", row.provider_resource_id);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE deployments SET status='deleted',deleted_at=?,updated_at=?,completed_at=COALESCE(completed_at,?) WHERE id=? AND account_id=?"
    ).bind(now, now, now, id, account.id).run();
    await env.DB.prepare(
      "INSERT INTO deployment_events (deployment_id,event_type,message,created_at) VALUES (?,?,?,?)"
    ).bind(id, "deleted", "The provider confirmed deletion of this Evechain-managed server.", now).run();
    return json({ deleted: true, deploymentId: id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The cloud server could not be deleted.";
    return json({ error: message }, error.status || (/Too many requests/i.test(message) ? 429 : 503));
  }
}
