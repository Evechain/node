import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";
import { getGitHubCodespace, validateGitHubCodespacesToken } from "../../../../../lib/github-codespaces.mjs";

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
  if (!await accountSchemaReady(env.DB)) throw Object.assign(new Error("Evechain account storage is unavailable."), { status: 503 });
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw Object.assign(new Error("Sign in to Evechain before deploying a Codespaces node."), { status: 401 });
  await enforceRateLimit(request, env.DB, scope, maximum);
  const credential = await getProviderConnectionCredential(env.DB, env, account.id, "github-codespaces");
  if (!credential) throw Object.assign(new Error("Connect GitHub Codespaces to Evechain first."), { status: 409 });
  return { env, account, credential };
}

function validCodespaceName(value) {
  const name = String(value || "").trim();
  if (!/^[a-z0-9-]{6,80}$/i.test(name)) throw Object.assign(new Error("Choose one valid running Codespace."), { status: 400 });
  return name;
}

function normalizeBranch(value) {
  return String(value || "").replace(/^refs\/heads\//, "").trim();
}

function publicJob(row) {
  return {
    id: row.job_id,
    codespaceName: row.codespace_name,
    status: row.status,
    stage: row.stage,
    message: row.message,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function GET(request) {
  try {
    const { env, account } = await authorized(request, "github-codespaces-deploy-status", 40);
    const requestedName = new URL(request.url).searchParams.get("codespaceName");
    const row = requestedName
      ? await env.DB.prepare(
          "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at " +
          "FROM evechain_codespaces_node_jobs WHERE account_id=? AND codespace_name=? " +
          "ORDER BY created_at DESC LIMIT 1"
        ).bind(account.id, validCodespaceName(requestedName)).first()
      : await env.DB.prepare(
          "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at " +
          "FROM evechain_codespaces_node_jobs WHERE account_id=? " +
          "ORDER BY created_at DESC LIMIT 1"
        ).bind(account.id).first();
    if (!row) return json({ job: null });
    return json({ job: publicJob(row) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Codespaces deployment status could not be loaded.";
    return json({ error: message }, error.status || 503);
  }
}

export async function POST(request) {
  try {
    requireSameOrigin(request);
    const { env, account, credential } = await authorized(request, "github-codespaces-deploy", 4);
    const length = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > 4096) {
      return json({ error: "The deployment request is too large." }, 413);
    }
    const body = await request.json().catch(() => ({}));
    const name = validCodespaceName(body.codespaceName);

    const profile = await validateGitHubCodespacesToken(credential);
    const codespace = await getGitHubCodespace(credential, name);
    if (!codespace) return json({ error: "GitHub did not return the selected Codespace." }, 404);
    if (codespace.status !== "available") {
      return json({ error: "Start the selected Codespace in GitHub first, then refresh this page. Evechain only deploys into an active Codespace." }, 409);
    }
    if (String(codespace.repository || "").toLowerCase() !== "evechain/node" ||
        normalizeBranch(codespace.branch) !== "main") {
      return json({
        error: "The selected Codespace must be running from Evechain/node on the main branch so the verified Evechain Dev Container and deployment agent are present."
      }, 422);
    }

    const now = Date.now();
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
      "WHERE account_id=? AND status='queued' AND expires_at<=?"
    ).bind("The Codespace agent did not receive this deployment request before it expired. Start the Codespace and deploy again.", now, account.id, now).run();
    const existing = await env.DB.prepare(
      "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at " +
      "FROM evechain_codespaces_node_jobs WHERE account_id=? AND status IN ('queued','running') " +
      "ORDER BY created_at DESC LIMIT 1"
    ).bind(account.id).first();
    if (existing) {
      if (existing.codespace_name !== name) {
        return json({
          error: "Evechain allows one active Codespaces node deployment at a time. Finish or stop the existing deployment first.",
          activeJob: publicJob(existing)
        }, 409);
      }
      return json({ accepted: true, job: publicJob(existing), reused: true }, 202);
    }

    const jobId = crypto.randomUUID();
    const message = "Deployment request queued. Waiting for the selected Codespace agent to pick it up.";
    await env.DB.prepare(
      "INSERT INTO evechain_codespaces_node_jobs " +
      "(job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at,expires_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?)"
    ).bind(
      jobId, account.id, name, profile.id, "queued", "waiting_for_agent",
      message, now, now, now + 30 * 60 * 1000
    ).run();

    return json({
      accepted: true,
      reused: false,
      job: {
        id: jobId,
        codespaceName: name,
        status: "queued",
        stage: "waiting_for_agent",
        message,
        createdAt: now,
        updatedAt: now
      }
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evechain could not queue the Codespaces deployment.";
    return json({ error: message, accepted: false }, error.status || 422);
  }
}
