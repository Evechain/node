import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_ORDER = {
  creating_server: 10,
  server_created: 20,
  bootstrapping_os: 30,
  installing_dependencies: 40,
  building_core: 50,
  installing_node_agent: 60,
  verifying_beta_network: 70,
  creating_node_identity: 75,
  waiting_for_beta_trust: 80,
  waiting_for_sync: 90,
  ready: 100
};
const ALLOWED_STATUS = new Set([...Object.keys(STATUS_ORDER), "failed", "cleanup_required"]);

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function POST(request, { params }) {
  try {
    const { id } = await params;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return json({ error: "Invalid deployment ID." }, 400);
    const authorization = request.headers.get("authorization") || "";
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    if (!match) return json({ error: "Invalid deployment bootstrap authorization." }, 401);

    const { env } = getCloudflareContext();
    if (!env.DB) return json({ error: "Deployment database is unavailable." }, 503);
    const bodyText = await request.text();
    if (bodyText.length > 2048) return json({ error: "Bootstrap update is too large." }, 413);
    let body;
    try { body = JSON.parse(bodyText || "{}"); } catch { return json({ error: "Bootstrap update must be valid JSON." }, 400); }

    const status = String(body.status || "");
    const message = String(body.message || "").trim().slice(0, 500);
    if (!ALLOWED_STATUS.has(status) || !message) return json({ error: "Unsupported deployment status update." }, 400);

    const row = await env.DB.prepare(
      "SELECT id,status,bootstrap_token_hash,public_ipv4 FROM deployments WHERE id=? LIMIT 1"
    ).bind(id).first();
    if (!row) return json({ error: "Deployment not found." }, 404);
    const suppliedHash = await sha256(match[1].toLowerCase());
    if (suppliedHash !== String(row.bootstrap_token_hash || "").toLowerCase()) {
      return json({ error: "Invalid deployment bootstrap authorization." }, 401);
    }

    const currentStatus = String(row.status || "");
    if (["failed", "cleanup_required", "deleted"].includes(currentStatus)) {
      return json({ accepted: true, ignored: true, status: currentStatus });
    }
    const currentOrder = STATUS_ORDER[currentStatus] || 0;
    const nextOrder = STATUS_ORDER[status] || 0;
    if (status !== "failed" && status !== "cleanup_required" && nextOrder < currentOrder) {
      return json({ accepted: true, ignored: true, status: currentStatus });
    }

    const candidateIp = typeof body.publicIpv4 === "string" ? body.publicIpv4.trim() : "";
    const publicIpv4 = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(candidateIp) ? candidateIp : null;
    const nodeAgentUrl = publicIpv4 ? "https://" + publicIpv4 : null;
    const now = new Date().toISOString();
    const errorCode = status === "failed" ? "CLOUD_BOOTSTRAP_FAILED" : null;
    const errorMessage = status === "failed" || status === "cleanup_required" ? message : null;

    await env.DB.prepare(
      "UPDATE deployments SET status=?,public_ipv4=COALESCE(?,public_ipv4),node_agent_url=COALESCE(?,node_agent_url)," +
      "error_code=?,error_message=?,updated_at=?,completed_at=CASE WHEN ?='ready' THEN ? ELSE completed_at END " +
      "WHERE id=?"
    ).bind(status, publicIpv4, nodeAgentUrl, errorCode, errorMessage, now, status, now, id).run();
    await env.DB.prepare(
      "INSERT INTO deployment_events (deployment_id,event_type,message,created_at) VALUES (?,?,?,?)"
    ).bind(id, status, message, now).run();

    return json({ accepted: true, status, publicIpv4, nodeAgentUrl });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bootstrap status update failed." }, 503);
  }
}
