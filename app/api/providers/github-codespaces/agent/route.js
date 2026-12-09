import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../../lib/deployment-runtime.mjs";
import { getProviderConnectionCredential } from "../../../../../../lib/provider-connections.mjs";
import { getGitHubCodespace, validateGitHubCodespacesToken } from "../../../../../../lib/github-codespaces.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function branchName(value) {
  return String(value || "").replace(/^refs\/heads\//, "").trim();
}

function validName(value) {
  const name = String(value || "").trim();
  if (!/^[a-z0-9-]{6,80}$/i.test(name)) throw fail("Codespace identity is invalid.", 400);
  return name;
}

async function readIdentity(request, env, name) {
  const authorization = String(request.headers.get("authorization") || "");
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (token.length < 20 || token.length > 16384) throw fail("Codespaces agent authentication is missing.", 401);

  const profile = await validateGitHubCodespacesToken(token);
  const codespace = await getGitHubCodespace(token, name);
  if (!codespace || codespace.status !== "available" ||
      String(codespace.repository || "").toLowerCase() !== "evechain/node" ||
      branchName(codespace.branch) !== "main") {
    throw fail("This active Codespace is not the verified Evechain/node main workspace.", 403);
  }
  return { token, profile, codespace };
}

async function verifyLinkedAccount(env, accountId, githubUserId) {
  const savedToken = await getProviderConnectionCredential(env.DB, env, accountId, "github-codespaces");
  const savedProfile = await validateGitHubCodespacesToken(savedToken);
  if (String(savedProfile.id) !== String(githubUserId)) {
    throw fail("The Codespace GitHub identity does not match the Evechain account that requested deployment.", 403);
  }
}

export async function POST(request) {
  try {
    const { env } = getCloudflareContext();
    if (!env.DB) throw fail("Evechain deployment storage is unavailable.", 503);
    await enforceRateLimit(request, env.DB, "github-codespaces-agent", 60);
    const length = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > 4096) throw fail("Agent request is too large.", 413);
    const body = await request.json().catch(() => ({}));
    const name = validName(body.codespaceName);
    const action = String(body.action || "");
    if (action !== "poll" && action !== "stage") throw fail("Unsupported Codespaces agent action.");

    if (action === "poll") {
      const identity = await readIdentity(request, env, name);
      const row = await env.DB.prepare(
        "SELECT job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at " +
        "FROM evechain_codespaces_node_jobs WHERE codespace_name=? AND status='queued' AND expires_at>? " +
        "ORDER BY created_at ASC LIMIT 1"
      ).bind(name, Date.now()).first();
      if (!row) return json({ agentVerified: true, job: null });

      await verifyLinkedAccount(env, row.account_id, identity.profile.id);
      const now = Date.now();
      const message = "The Codespaces agent is verified. Preparing the Evechain node build.";
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='running',stage='preparing_runtime',message=?,updated_at=? " +
        "WHERE job_id=? AND status='queued'"
      ).bind(message, now, row.job_id).run();
      return json({
        agentVerified: true,
        job: {
          id: row.job_id,
          codespaceName: row.codespace_name,
          stage: "preparing_runtime",
          message
        }
      });
    }

    const jobId = String(body.jobId || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw fail("Deployment job ID is invalid.");
    const row = await env.DB.prepare(
      "SELECT job_id,account_id,codespace_name,github_user_id,status FROM evechain_codespaces_node_jobs " +
      "WHERE job_id=? AND codespace_name=? LIMIT 1"
    ).bind(jobId, name).first();
    if (!row) throw fail("Deployment job was not found for this Codespace.", 404);

    const identity = await readIdentity(request, env, name);
    if (String(row.github_user_id) !== String(identity.profile.id)) throw fail("GitHub identity does not match this deployment request.", 403);
    await verifyLinkedAccount(env, row.account_id, identity.profile.id);

    const status = String(body.status || "running");
    const allowedStatuses = new Set(["running", "ready", "blocked", "failed"]);
    if (!allowedStatuses.has(status)) throw fail("Deployment status is invalid.");
    const stage = String(body.stage || "working").replace(/[^a-z0-9_-]/gi, "_").slice(0, 64);
    const message = String(body.message || "Evechain is processing the Codespaces deployment.")
      .replace(/[\r\n\0]+/g, " ")
      .slice(0, 500);
    const now = Date.now();
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status=?,stage=?,message=?,updated_at=? " +
      "WHERE job_id=?"
    ).bind(status, stage, message, now, jobId).run();
    return json({ accepted: true, status, stage, updatedAt: now });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Codespaces agent request failed.";
    return json({ error: message }, error.status || 503);
  }
}
