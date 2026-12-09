import { getCloudflareContext } from "@opennextjs/cloudflare";
import { enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";
import {
  actOnGitHubCodespace,
  getGitHubCodespace,
  validateGitHubCodespacesToken
} from "../../../../../lib/github-codespaces.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QUEUE_TTL_MS = 45 * 60 * 1000;
const AGENT_START_GRACE_MS = 25 * 1000;
const AGENT_WAKE_INTERVAL_MS = 90 * 1000;
const AGENT_WAKE_LIMIT = 3;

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
  if (!/^[a-z0-9-]{6,80}$/i.test(name)) throw Object.assign(new Error("Choose one valid GitHub Codespace."), { status: 400 });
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

async function getJob(env, accountId, requestedName) {
  const columns = "job_id,account_id,codespace_name,status,stage,message,created_at,updated_at,expires_at,agent_last_seen_at,wake_attempts,last_wake_at";
  return requestedName
    ? env.DB.prepare(
        "SELECT " + columns + " FROM evechain_codespaces_node_jobs WHERE account_id=? AND codespace_name=? ORDER BY created_at DESC LIMIT 1"
      ).bind(accountId, requestedName).first()
    : env.DB.prepare(
        "SELECT " + columns + " FROM evechain_codespaces_node_jobs WHERE account_id=? ORDER BY created_at DESC LIMIT 1"
      ).bind(accountId).first();
}

async function refreshExpiredJob(env, row) {
  const now = Date.now();
  if (row.status !== "queued" || Number(row.expires_at || 0) > now) return row;
  await env.DB.prepare(
    "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
    "WHERE job_id=? AND status='queued' AND expires_at<=?"
  ).bind(
    "This deployment request expired before a Codespaces agent claimed it. Evechain has closed the stale queue entry; submit a new request to restart the verified workspace automatically.",
    now, row.job_id, now
  ).run();
  return getJob(env, row.account_id, row.codespace_name);
}

async function recoverQueuedAgent(env, credential, row) {
  const now = Date.now();
  if (!row || row.status !== "queued") return row;
  if (Number(row.expires_at || 0) <= now) return refreshExpiredJob(env, row);

  const createdAt = Number(row.created_at || now);
  const lastSeen = Number(row.agent_last_seen_at || 0);
  const lastWake = Number(row.last_wake_at || 0);
  const attempts = Number(row.wake_attempts || 0);
  if (now - createdAt < AGENT_START_GRACE_MS) return row;
  if (lastSeen > 0 && now - lastSeen < 30_000) return row;

  let current;
  try {
    current = await getGitHubCodespace(credential, row.codespace_name);
  } catch {
    if (lastWake > 0 && now - lastWake < AGENT_WAKE_INTERVAL_MS) return row;
    current = null;
  }
  if (!current) {
    if (lastWake > 0 && now - lastWake < AGENT_WAKE_INTERVAL_MS) return row;
  } else {
    const state = String(current.status || "").toLowerCase();
    // A stop/start recovery is a two-step operation. Complete the start as soon
    // as GitHub reports Shutdown, without waiting for another retry interval.
    if (state === "shutdown") {
      try {
        await actOnGitHubCodespace(credential, "startSandbox", row.codespace_name);
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET stage='starting_codespace',message=?,updated_at=? WHERE job_id=? AND status='queued'"
        ).bind(
          "Evechain has resumed the selected Codespace. Its startup hook will launch the deployment agent automatically.",
          Date.now(), row.job_id
        ).run();
      } catch (error) {
        const detail = String(error instanceof Error ? error.message : "GitHub did not accept the start request.").slice(0, 220);
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET stage='agent_wake_retry',message=?,updated_at=? WHERE job_id=? AND status='queued'"
        ).bind("Evechain could not resume the selected Codespace: " + detail + ". It will retry automatically.", Date.now(), row.job_id).run();
      }
      return getJob(env, row.account_id, row.codespace_name);
    }
    if (["starting", "creating", "queued", "stopping"].includes(state)) return row;
    if (lastWake > 0 && now - lastWake < AGENT_WAKE_INTERVAL_MS) return row;
  }

  if (attempts >= AGENT_WAKE_LIMIT) {
    if (lastWake > 0 && now - lastWake >= AGENT_WAKE_INTERVAL_MS) {
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='agent_not_started',message=?,updated_at=? " +
        "WHERE job_id=? AND status='queued' AND wake_attempts>=?"
      ).bind(
        "GitHub accepted repeated workspace recovery requests, but the Evechain startup agent did not check in. Evechain stopped retrying to avoid an endless restart loop. Check the Codespaces connection and submit a fresh request.",
        now, row.job_id, AGENT_WAKE_LIMIT
      ).run();
      return getJob(env, row.account_id, row.codespace_name);
    }
    return row;
  }

  const wakeAt = now;
  const nextAttempt = attempts + 1;
  const claimed = await env.DB.prepare(
    "UPDATE evechain_codespaces_node_jobs SET last_wake_at=?,wake_attempts=?,stage='recovering_agent',message=?,updated_at=? " +
    "WHERE job_id=? AND status='queued' AND wake_attempts=? AND last_wake_at=? AND agent_last_seen_at=?"
  ).bind(
    wakeAt,
    nextAttempt,
    "Evechain is checking the selected Codespace and automatically recovering its deployment agent. No terminal action is required.",
    now,
    row.job_id,
    attempts,
    lastWake,
    lastSeen
  ).run();

  if (Number(claimed.meta?.changes || 0) !== 1) {
    return getJob(env, row.account_id, row.codespace_name);
  }

  try {
    const state = String(current?.status || "").toLowerCase();
    if (state === "available") {
      await actOnGitHubCodespace(credential, "stopSandbox", row.codespace_name);
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET stage='recovering_agent',message=?,updated_at=? WHERE job_id=? AND status='queued'"
      ).bind(
        "The selected Codespace is running but has not checked in its agent. Evechain is restarting the workspace so its startup hook can relaunch the agent.",
        Date.now(), row.job_id
      ).run();
    } else if (!current) {
      throw new Error("GitHub did not return the selected Codespace.");
    } else {
      throw new Error("GitHub reports the selected Codespace state as " + (state || "unknown") + ".");
    }
  } catch (error) {
    const detail = String(error instanceof Error ? error.message : "GitHub did not accept the workspace recovery request.").slice(0, 220);
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET stage='agent_wake_retry',message=?,updated_at=? WHERE job_id=? AND status='queued'"
    ).bind(
      "Evechain could not complete this automatic Codespace wake attempt: " + detail + ". It will retry automatically.",
      Date.now(), row.job_id
    ).run();
  }

  return getJob(env, row.account_id, row.codespace_name);
}

async function startCodespaceIfStopped(credential, codespace) {
  const state = String(codespace.status || "").toLowerCase();
  if (state === "shutdown") {
    return actOnGitHubCodespace(credential, "startSandbox", codespace.name);
  }
  if (["available", "starting", "creating", "queued", "stopping"].includes(state)) return codespace;
  throw Object.assign(
    new Error("GitHub reports this Codespace as " + (state || "unavailable") + ". Choose an available Evechain/node workspace."),
    { status: 409 }
  );
}

export async function GET(request) {
  try {
    const { env, account, credential } = await authorized(request, "github-codespaces-deploy-status", 40);
    const requestedName = new URL(request.url).searchParams.get("codespaceName");
    const row = await getJob(env, account.id, requestedName ? validCodespaceName(requestedName) : "");
    if (!row) return json({ job: null });
    let current = await refreshExpiredJob(env, row);
    if (current?.status === "queued") {
      current = await recoverQueuedAgent(env, credential, current);
    }
    return json({ job: current ? publicJob(current) : null });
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
    if (String(codespace.repository || "").toLowerCase() !== "evechain/node" ||
        normalizeBranch(codespace.branch) !== "main") {
      return json({
        error: "The selected Codespace must use Evechain/node on main so its trusted startup agent is available."
      }, 422);
    }

    const now = Date.now();
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
      "WHERE account_id=? AND status='queued' AND expires_at<=?"
    ).bind(
      "This deployment request expired before an agent claimed it. Evechain has closed the stale request.",
      now, account.id, now
    ).run();

    const existing = await env.DB.prepare(
      "SELECT job_id,codespace_name,status,stage,message,created_at,updated_at,expires_at " +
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
      if (existing.status === "queued") {
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET expires_at=MAX(expires_at,?),message=?,updated_at=? WHERE job_id=? AND status='queued'"
        ).bind(
          now + QUEUE_TTL_MS,
          "Evechain is reusing your existing request and will wake the selected Codespace automatically.",
          now, existing.job_id
        ).run();
        await startCodespaceIfStopped(credential, codespace);
      }
      const refreshed = await getJob(env, account.id, name);
      return json({ accepted: true, job: publicJob(refreshed || existing), reused: true }, 202);
    }

    await startCodespaceIfStopped(credential, codespace);
    const activeNow = String(codespace.status || "").toLowerCase() === "available";
    const jobId = crypto.randomUUID();
    const message = activeNow
      ? "Deployment request accepted. Evechain is checking the Codespace agent."
      : "Deployment request accepted. Evechain is waking the selected Codespace and will launch its agent automatically.";
    await env.DB.prepare(
      "INSERT INTO evechain_codespaces_node_jobs " +
      "(job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at,expires_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?)"
    ).bind(
      jobId, account.id, name, profile.id, "queued",
      activeNow ? "waiting_for_agent" : "starting_codespace",
      message, now, now, now + QUEUE_TTL_MS
    ).run();

    return json({
      accepted: true,
      reused: false,
      job: {
        id: jobId,
        codespaceName: name,
        status: "queued",
        stage: activeNow ? "waiting_for_agent" : "starting_codespace",
        message,
        createdAt: now,
        updatedAt: now
      }
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evechain could not start the Codespaces deployment.";
    return json({ error: message, accepted: false }, error.status || 422);
  }
}
