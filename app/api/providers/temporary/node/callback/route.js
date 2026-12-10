import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

export async function POST(request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    if (!match) return json({ error: "Invalid temporary deployment callback authorization." }, 401);

    const raw = await request.text();
    if (raw.length > 2048) return json({ error: "Deployment callback is too large." }, 413);
    let body;
    try { body = JSON.parse(raw || "{}"); }
    catch { return json({ error: "Deployment callback must be valid JSON." }, 400); }

    const jobId = String(body.jobId || "");
    const status = String(body.status || "");
    const stage = String(body.stage || "").replace(/[^a-z0-9_-]/gi, "_").slice(0, 64);
    const message = String(body.message || "").replace(/[\r\n\0]+/g, " ").trim().slice(0, 500);
    if (!/^[a-f0-9-]{36}$/i.test(jobId) ||
        !new Set(["running", "ready", "blocked", "failed"]).has(status) ||
        !stage || !message) {
      return json({ error: "Deployment callback fields are invalid." }, 400);
    }

    const { env } = getCloudflareContext();
    if (!env.DB) return json({ error: "Deployment storage is unavailable." }, 503);
    const row = await env.DB.prepare(
      "SELECT job_id,status,bootstrap_token_hash FROM temporary_runtime_node_jobs WHERE job_id=? LIMIT 1"
    ).bind(jobId).first();
    if (!row) return json({ error: "Temporary deployment job was not found." }, 404);
    const suppliedHash = await sha256(match[1].toLowerCase());
    if (suppliedHash !== String(row.bootstrap_token_hash || "").toLowerCase()) {
      return json({ error: "Invalid temporary deployment callback authorization." }, 401);
    }
    if (["ready", "blocked", "failed"].includes(String(row.status))) {
      return json({ accepted: true, ignored: true, status: row.status });
    }

    const now = new Date().toISOString();
    const terminal = ["ready", "blocked", "failed"].includes(status);
    await env.DB.prepare(
      "UPDATE temporary_runtime_node_jobs SET status=?,stage=?,message=?,updated_at=?,completed_at=? " +
      "WHERE job_id=? AND status IN ('queued','running')"
    ).bind(status, stage, message, now, terminal ? now : null, jobId).run();

    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status=?,stage=?,message=?,updated_at=?, " +
      "stage_started_at=CASE WHEN stage<>? OR stage_started_at=0 THEN ? ELSE stage_started_at END " +
      "WHERE job_id=? AND status IN ('queued','running')"
    ).bind(status, stage, message, Date.now(), stage, Date.now(), jobId).run();
    return json({ accepted: true, status, stage, updatedAt: now });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Temporary deployment callback failed." }, 503);
  }
}
