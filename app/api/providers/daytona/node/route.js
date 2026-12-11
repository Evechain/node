import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { betaBootstrapConfiguration, betaBootstrapReady, enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { getDaytonaApiCredential } from "../../../../../lib/daytona-oauth.mjs";
import { runProviderSessionAction } from "../../../../../lib/cloud-providers.mjs";
import { exposeDaytonaSandboxPort, startDaytonaSandboxProcess } from "../../../../../lib/cloud-providers-extra.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAYTONA_BOOTSTRAP_COMMIT = "96338ae4b8f7bd48a542365f96adb71527fe8be3";
const NODE_AGENT_COMMIT = "10534eb4b2072b9443c070ffd269b3c88b6da921";
const NODE_API_PORT = 8081;

function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

async function readBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 4096) throw fail("The temporary deployment request is too large.", 413);
  const raw = await request.text();
  if (raw.length > 4096) throw fail("The temporary deployment request is too large.", 413);
  try { return JSON.parse(raw || "{}"); }
  catch { throw fail("The deployment request must be valid JSON.", 400); }
}

async function authorized(request, rateLimit = 20) {
  const { env } = getCloudflareContext();
  if (!await accountSchemaReady(env.DB)) throw fail("Evechain account storage is unavailable.", 503);
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw fail("Sign in to Evechain before deploying a node.", 401);
  await enforceRateLimit(request, env.DB, "daytona-node-deploy", rateLimit);
  const auth = await getDaytonaApiCredential(env.DB, env, account.id);
  if (auth.options?.apiVersion !== "v2") {
    throw fail("This Daytona connection uses the legacy API. Reconnect Daytona with its official sign-in flow or a v2 Project API key to enable managed node deployment.", 409);
  }
  return { env, account, ...auth };
}

function presentJob(row) {
  if (!row) return null;
  return {
    id: row.job_id,
    provider: row.provider,
    resourceId: row.resource_id,
    status: row.status,
    stage: row.stage,
    message: row.message,
    processId: row.process_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  };
}

async function latestJob(db, accountId) {
  return db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='daytona' ORDER BY created_at DESC LIMIT 1"
  ).bind(accountId).first();
}

async function getJob(db, accountId, jobId) {
  return db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND job_id=? LIMIT 1"
  ).bind(accountId, jobId).first();
}

async function listJobs(db, accountId) {
  const result = await db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='daytona' ORDER BY created_at DESC LIMIT 50"
  ).bind(accountId).all();
  return result.results || [];
}

function safeValue(value, name, maximum = 8192) {
  const result = String(value || "");
  if (result.length > maximum || /[\r\n\0]/.test(result)) throw fail("The server-side " + name + " setting is invalid.", 503);
  return result;
}

export async function GET(request) {
  try {
    const auth = await authorized(request, 30);
    const { env, account, credential, options } = auth;
    let jobs = await listJobs(env.DB, account.id);
    const activeJobs = jobs.filter(job => ["queued", "running", "ready"].includes(String(job.status)));
    // Refresh several sandboxes concurrently in small batches. A slow or
    // missing sandbox must not delay status updates for the other node jobs.
    for (let offset = 0; offset < activeJobs.length; offset += 5) {
      const batch = activeJobs.slice(offset, offset + 5);
      await Promise.allSettled(batch.map(async job => {
        try {
          const sandbox = await runProviderSessionAction(
            "daytona", credential, "sandboxStatus", job.resource_id, options
          );
          const state = String(sandbox?.status || "").toLowerCase();
          if (["paused", "stopped", "deleted", "deleting", "error", "failed"].includes(state)) {
            const now = new Date().toISOString();
            await env.DB.prepare(
              "UPDATE temporary_runtime_node_jobs SET status='failed',stage='temporary_runtime_stopped',message=?,updated_at=?,completed_at=? " +
              "WHERE job_id=? AND status IN ('queued','running','ready')"
            ).bind(
              "The Daytona sandbox is " + state + ". This temporary node runtime is no longer active; start a new deployment or move the node to a public VPS.",
              now, now, job.job_id
            ).run();
          }
        } catch (statusError) {
          if (Number(statusError?.status || 0) === 404) {
            const now = new Date().toISOString();
            await env.DB.prepare(
              "UPDATE temporary_runtime_node_jobs SET status='failed',stage='temporary_runtime_missing',message=?,updated_at=?,completed_at=? " +
              "WHERE job_id=? AND status IN ('queued','running','ready')"
            ).bind(
              "Daytona no longer has the selected sandbox. This temporary node runtime has ended and can be redeployed on another connected sandbox.",
              now, now, job.job_id
            ).run();
          }
        }
      }));
    }
    jobs = await listJobs(env.DB, account.id);
    return json({ job: presentJob(jobs[0] || null), jobs: jobs.map(presentJob) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona deployment status is unavailable.";
    return json({ error: message }, error.status || 503);
  }
}

export async function POST(request) {
  let env;
  let account;
  let jobId = "";
  let processLaunched = false;
  try {
    requireSameOrigin(request);
    const auth = await authorized(request, 4);
    env = auth.env;
    account = auth.account;
    const body = await readBody(request);
    const sandboxId = String(body.sandboxId || "").trim();
    if (!/^[A-Za-z0-9_-]{4,160}$/.test(sandboxId)) throw fail("Choose a valid connected Daytona sandbox.", 400);
    if (body.acknowledgeUsageBilling !== true) {
      throw fail("Confirm that Daytona may bill sandbox compute, storage and network usage before starting the node build.", 400);
    }
    const requestKey = String(body.requestKey || "").trim();
    if (!/^[a-f0-9-]{36}$/i.test(requestKey)) {
      throw fail("A valid deployment request ID is required. Refresh the preflight and retry.", 400);
    }

    const repeatedRequest = await env.DB.prepare(
      "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
      "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='daytona' AND request_key=? LIMIT 1"
    ).bind(account.id, requestKey).first();
    if (repeatedRequest) {
      return json({ accepted: true, reused: true, job: presentJob(repeatedRequest) }, 202);
    }

    const active = await env.DB.prepare(
      "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
      "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='daytona' AND resource_id=? AND status IN ('queued','running','ready') " +
      "ORDER BY created_at DESC LIMIT 1"
    ).bind(account.id, sandboxId).first();
    if (active) {
      return json({
        accepted: true,
        reused: true,
        job: presentJob(active),
        message: "This Daytona sandbox already has an active Evechain node. Choose another sandbox to deploy an additional node."
      }, 202);
    }

    const coreCommit = safeValue(env.EVECHAIN_CORE_COMMIT || "8ecbb32628cb4b69abbff043da7a252e528210e5", "Core commit pin", 40);
    const nodeAgentCommit = safeValue(env.EVECHAIN_DAYTONA_NODE_AGENT_COMMIT || NODE_AGENT_COMMIT, "Daytona Node Agent commit pin", 40);
    if (!/^[a-f0-9]{40}$/i.test(coreCommit) || !/^[a-f0-9]{40}$/i.test(nodeAgentCommit)) {
      throw fail("The pinned Core or Node Agent revision is invalid. No command was sent to Daytona.", 503);
    }

    const statusResult = await runProviderSessionAction(
      "daytona", auth.credential, "sandboxStatus", sandboxId, auth.options
    );
    const sandboxStatus = String(statusResult?.status || "").toLowerCase();
    if (!["started", "running"].includes(sandboxStatus)) {
      const resumeAction = sandboxStatus.includes("paused") ? "resumeSandbox" : "startSandbox";
      await runProviderSessionAction("daytona", auth.credential, resumeAction, sandboxId, auth.options);
    }

    const preview = await exposeDaytonaSandboxPort(auth.credential, sandboxId, NODE_API_PORT);
    const previewHost = new URL(preview.url).hostname;
    const deploymentId = crypto.randomUUID();
    jobId = deploymentId;
    const callbackToken = [...crypto.getRandomValues(new Uint8Array(32))]
      .map(value => value.toString(16).padStart(2, "0")).join("");
    const callbackHash = [...new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(callbackToken)
    ))].map(value => value.toString(16).padStart(2, "0")).join("");
    const now = new Date().toISOString();
    const appOrigin = new URL(String(env.PUBLIC_APP_URL || "https://node.evechain.org")).origin;
    const callbackUrl = new URL("/api/providers/temporary/node/callback", appOrigin).toString();
    const scriptUrl = "https://raw.githubusercontent.com/Evechain/node/" + DAYTONA_BOOTSTRAP_COMMIT + "/scripts/bootstrap-daytona-node.sh";

    try {
      await env.DB.prepare(
        "INSERT INTO temporary_runtime_node_jobs " +
        "(job_id,account_id,provider,resource_id,request_key,status,stage,message,bootstrap_token_hash,created_at,updated_at) " +
        "VALUES (?,?,'daytona',?,?,'queued','starting_runtime',?,?,?,?)"
      ).bind(
        deploymentId, account.id, sandboxId, requestKey,
        "Evechain is preparing your selected Daytona sandbox for the Core build.",
        callbackHash, now, now
      ).run();
    } catch (insertError) {
      const concurrent = await env.DB.prepare(
        "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
        "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='daytona' AND (request_key=? OR resource_id=?) AND status IN ('queued','running','ready') " +
        "ORDER BY created_at DESC LIMIT 1"
      ).bind(account.id, requestKey, sandboxId).first();
      if (concurrent) {
        return json({
          accepted: true,
          reused: true,
          job: presentJob(concurrent),
          message: "Another request already started a node on this Daytona sandbox. Evechain reused that deployment; no duplicate process was created."
        }, 202);
      }
      throw insertError;
    }

    const beta = betaBootstrapReady(env) ? betaBootstrapConfiguration(env) : null;
    const processEnv = {
      EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL: scriptUrl,
      EVECHAIN_DEPLOYMENT_ID: deploymentId,
      EVECHAIN_BOOTSTRAP_CALLBACK_URL: callbackUrl,
      EVECHAIN_BOOTSTRAP_TOKEN: callbackToken,
      EVECHAIN_CORE_COMMIT: coreCommit,
      EVECHAIN_NODE_AGENT_COMMIT: nodeAgentCommit,
      EVECHAIN_NODE_PUBLIC_HOST: previewHost,
      EVECHAIN_NODE_PUBLIC_API_URL: preview.url,
      EVECHAIN_NODE_API_PORT: String(NODE_API_PORT),
      EVECHAIN_BETA_NETWORK_ID: beta ? safeValue(beta.networkId, "Beta network ID", 180) : "",
      EVECHAIN_BETA_GENESIS_URL: beta ? safeValue(beta.genesisUrl, "Beta genesis URL", 2048) : "",
      EVECHAIN_BETA_GENESIS_COMMITMENT: beta ? safeValue(beta.genesisCommitment, "Beta genesis commitment", 128) : "",
      EVECHAIN_BETA_MANIFEST_URL: beta ? safeValue(beta.manifestUrl, "Beta manifest URL", 2048) : "",
      EVECHAIN_BETA_MANIFEST_HASH: beta ? safeValue(beta.manifestHash, "Beta manifest hash", 128) : "",
      EVECHAIN_BETA_MANIFEST_SEQUENCE: beta ? safeValue(beta.manifestSequence, "Beta manifest sequence", 32) : ""
    };
    const command = 'curl --proto =https --tlsv1.2 -fsSL --retry 10 --retry-all-errors --retry-delay 5 --retry-max-time 300 --connect-timeout 20 --max-time 90 "$EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL" -o /tmp/evechain-daytona-node-bootstrap.sh && chmod 0700 /tmp/evechain-daytona-node-bootstrap.sh && exec bash /tmp/evechain-daytona-node-bootstrap.sh';

    const process = await startDaytonaSandboxProcess(auth.credential, sandboxId, command, { env: processEnv });
    processLaunched = true;
    await env.DB.prepare(
      "UPDATE temporary_runtime_node_jobs SET status='running',stage='preparing_runtime',message=?,process_id=?,updated_at=? WHERE job_id=?"
    ).bind(
      "Evechain started the Core build inside your existing Daytona sandbox. This is temporary compute; inbound public P2P is not guaranteed.",
      process.processId, new Date().toISOString(), deploymentId
    ).run();

    const job = await getJob(env.DB, account.id, deploymentId);
    return json({
      accepted: true,
      reused: false,
      provider: "daytona",
      providerName: "Daytona",
      previewUrl: preview.url,
      runtimeWarning: "This node runs inside your selected Daytona sandbox. It can pause or stop under Daytona's lifecycle policy, and the public preview URL does not provide guaranteed inbound P2P TCP connectivity. Use a public VPS for reliable peer reachability and upgrade when needed.",
      job: presentJob(job)
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daytona could not start the Evechain node build.";
    if (env?.DB && jobId) {
      const now = new Date().toISOString();
      if (processLaunched) {
        await env.DB.prepare(
          "UPDATE temporary_runtime_node_jobs SET status='running',stage='status_tracking_degraded',message=?,updated_at=? WHERE job_id=? AND status IN ('queued','running')"
        ).bind(
          ("The Daytona process was accepted, but Evechain could not confirm its latest deployment record: " + message).slice(0, 500),
          now, jobId
        ).run().catch(() => {});
      } else {
        await env.DB.prepare(
          "UPDATE temporary_runtime_node_jobs SET status='failed',stage='launch_failed',message=?,updated_at=?,completed_at=? WHERE job_id=? AND status IN ('queued','running')"
        ).bind(message.slice(0, 500), now, now, jobId).run().catch(() => {});
      }
    }
    return json({ accepted: false, error: message }, error.status || (/Too many requests/i.test(message) ? 429 : 503));
  }
}
