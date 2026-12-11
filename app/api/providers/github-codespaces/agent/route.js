import { getCloudflareContext } from "@opennextjs/cloudflare";
import { betaBootstrapConfiguration, enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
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

function sanitizeDiagnostic(value, maximum = 10000) {
  return String(value || "")
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/gh[pousr]_[A-Za-z0-9_]{16,}/g, "[redacted GitHub token]")
    .replace(/github_pat_[A-Za-z0-9_]{16,}/g, "[redacted GitHub token]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/\b(?:dtn_|sk-|xox[baprs]-)[A-Za-z0-9_-]{8,}\b/g, "[redacted secret]")
    .replace(/((?:EVECHAIN_|GITHUB_|GH_|DAYTONA_)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)[A-Z0-9_]*\s*=\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/([?&](?:token|key|secret|code)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(-maximum);
}

async function verifyLinkedCodespace(env, accountId, codespaceName, { allowStarting = false } = {}) {
  const savedToken = await getProviderConnectionCredential(env.DB, env, accountId, "github-codespaces");
  // These independent GitHub reads run concurrently so a slow upstream
  // response does not consume the entire agent heartbeat window twice.
  const [profile, codespace] = await Promise.all([
    validateGitHubCodespacesToken(savedToken),
    getGitHubCodespace(savedToken, codespaceName)
  ]);
  // GitHub's /user/codespaces/{name} endpoint is scoped to the connected
  // account's encrypted OAuth credential. That proves workspace ownership
  // server-side; the Codespace agent does not need to provide a user identity
  // or receive the account's OAuth token.
  const allowedWorkspaceStates = allowStarting
    ? new Set(["available", "starting", "creating", "provisioning", "queued"])
    : new Set(["available"]);
  if (!codespace || !allowedWorkspaceStates.has(String(codespace.status || "").toLowerCase()) ||
      String(codespace.repository || "").toLowerCase() !== "evechain/node" ||
      branchName(codespace.branch) !== "main") {
    throw fail("The selected Codespace is not active on the verified Evechain/node main workspace.", 403);
  }
  return { profile, codespace };
}

export async function POST(request) {
  try {
    const { env } = getCloudflareContext();
    if (!env.DB) throw fail("Evechain deployment storage is unavailable.", 503);
    await enforceRateLimit(request, env.DB, "github-codespaces-agent", 60);
    const length = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > 40_000) throw fail("Agent request is too large.", 413);
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 40_000) throw fail("Agent request is too large.", 413);
    let body = {};
    try { body = JSON.parse(rawBody || "{}"); }
    catch { throw fail("Agent request must be valid JSON.", 400); }
    const name = validName(body.codespaceName);
    const action = String(body.action || "");
    if (action !== "poll" && action !== "stage" && action !== "supervisor") {
      throw fail("Unsupported Codespaces agent action.");
    }

    if (action === "supervisor") {
      const allowedStates = new Set([
        "started", "waiting_config", "runtime_missing", "agent_starting",
        "agent_running", "agent_restarting", "setup_failed"
      ]);
      const state = String(body.state || "started");
      if (!allowedStates.has(state)) throw fail("Supervisor state is invalid.");
      const message = String(body.message || "The Codespaces supervisor is running.")
        .replace(/[\r\n\0]+/g, " ")
        .slice(0, 450);
      const row = await env.DB.prepare(
        "SELECT job_id,account_id,github_user_id,status FROM evechain_codespaces_node_jobs " +
        "WHERE codespace_name=? ORDER BY created_at DESC LIMIT 1"
      ).bind(name).first();

      // A Codespace lifecycle hook can finish just before the deploy request
      // reaches D1. A 409 tells the reporter to retry instead of losing the error.
      if (!row) {
        if (state === "setup_failed") {
          return json({ accepted: false, error: "The deployment request is not visible yet. Retry the setup report." }, 409);
        }
        return json({ accepted: true, job: null });
      }

      const identity = await verifyLinkedCodespace(env, row.account_id, name, { allowStarting: true });
      if (String(row.github_user_id) !== String(identity.profile.id)) {
        throw fail("The supervisor Codespace does not match the connected GitHub account.", 403);
      }

      const now = Date.now();
      if (state === "setup_failed") {
        if (row.status === "queued" || row.status === "running") {
          const failureMessage = ("Codespaces runtime setup failed. " + message).slice(0, 500);
          const diagnosticOutput = sanitizeDiagnostic(body.diagnosticOutput);
          await env.DB.prepare(
            "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='runtime_setup_failed',message=?,updated_at=?," +
            "supervisor_last_seen_at=?,supervisor_state=?,supervisor_message=?," +
            "diagnostic_output=CASE WHEN ?<>'' THEN ? ELSE diagnostic_output END," +
            "diagnostic_source=CASE WHEN ?<>'' THEN ? ELSE diagnostic_source END," +
            "diagnostic_updated_at=CASE WHEN ?<>'' THEN ? ELSE diagnostic_updated_at END " +
            "WHERE job_id=? AND status IN ('queued','running')"
          ).bind(
            failureMessage, now, now, state, message,
            diagnosticOutput, diagnosticOutput,
            diagnosticOutput, "codespaces-lifecycle",
            diagnosticOutput, now,
            row.job_id
          ).run();
          return json({
            accepted: true,
            supervisor: true,
            state,
            failed: true,
            job: {
              id: row.job_id,
              codespaceName: name,
              status: "failed",
              stage: "runtime_setup_failed",
              message: failureMessage,
              updatedAt: now
            }
          });
        }
        return json({ accepted: true, supervisor: true, state, ignored: true, status: row.status });
      }

      const diagnosticOutput = sanitizeDiagnostic(body.diagnosticOutput);
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET supervisor_last_seen_at=?,supervisor_state=?,supervisor_message=?," +
        "diagnostic_output=CASE WHEN ?<>'' THEN ? ELSE diagnostic_output END," +
        "diagnostic_source=CASE WHEN ?<>'' THEN ? ELSE diagnostic_source END," +
        "diagnostic_updated_at=CASE WHEN ?<>'' THEN ? ELSE diagnostic_updated_at END " +
        "WHERE job_id=? AND codespace_name=? AND status IN ('queued','running','ready')"
      ).bind(
        now, state, message,
        diagnosticOutput, diagnosticOutput,
        diagnosticOutput, "codespaces-supervisor",
        diagnosticOutput, now,
        row.job_id, name
      ).run();
      return json({ accepted: true, supervisor: true, state, updatedAt: now });
    }

    if (action === "poll") {
      const pollNow = Date.now();
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
        "WHERE codespace_name=? AND status='queued' AND expires_at<=?"
      ).bind(
        "This request expired before the Codespaces agent could claim it. Submit another deployment request from Evechain.",
        pollNow, name, pollNow
      ).run();

      let row = await env.DB.prepare(
        "SELECT job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at,stage_started_at,deploy_attempts " +
        "FROM evechain_codespaces_node_jobs WHERE codespace_name=? AND status='queued' AND expires_at>? " +
        "ORDER BY created_at ASC LIMIT 1"
      ).bind(name, Date.now()).first();
      const isMonitor = !row;
      if (!row) {
        row = await env.DB.prepare(
          "SELECT job_id,account_id,codespace_name,github_user_id,status,stage,message,created_at,updated_at,stage_started_at,deploy_attempts " +
          "FROM evechain_codespaces_node_jobs WHERE codespace_name=? AND status='running' " +
          "ORDER BY created_at DESC LIMIT 1"
        ).bind(name).first();
      }
      if (!row) return json({ agentVerified: true, job: null });

      const identity = await verifyLinkedCodespace(env, row.account_id, name);
      if (String(row.github_user_id) !== String(identity.profile.id)) {
        throw fail("The deployment request belongs to a different GitHub user.", 403);
      }
      // An old build watcher must not claim a job that recovery has re-queued.
      // It should stop its orphaned child; the agent's main polling loop will
      // claim the queued attempt and launch a fresh build.
      if (body.execution === true && !isMonitor) {
        return json({
          agentVerified: true,
          job: {
            id: row.job_id,
            codespaceName: row.codespace_name,
            stage: row.stage,
            message: row.message,
            status: row.status,
            monitor: false
          }
        });
      }

      const heartbeatAt = Date.now();
      const executionHeartbeat = body.execution === true;
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET agent_last_seen_at=?,execution_last_seen_at=CASE " +
        "WHEN ?=1 THEN ? " +
        "WHEN stage IN ('node_process_started','node_starting','waiting_for_peers','node_online_syncing','node_restarting','node_health_degraded') THEN 0 " +
        "ELSE execution_last_seen_at END WHERE job_id=? AND status IN ('queued','running')"
      ).bind(heartbeatAt, executionHeartbeat ? 1 : 0, heartbeatAt, row.job_id).run();

      // Reuse the authenticated execution heartbeat for a sanitized tail of the
      // child process output. Do not change the job's stage or status here.
      const diagnosticOutput = executionHeartbeat ? sanitizeDiagnostic(body.diagnosticOutput) : "";
      if (diagnosticOutput) {
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET diagnostic_output=?,diagnostic_source=?,diagnostic_updated_at=? " +
          "WHERE job_id=? AND status='running'"
        ).bind(diagnosticOutput, "codespaces-live-process", heartbeatAt, row.job_id).run();
      }
      if (isMonitor) {
        return json({
          agentVerified: true,
          job: {
            id: row.job_id,
            codespaceName: row.codespace_name,
            stage: row.stage,
            message: row.message,
            stageStartedAt: Number(row.stage_started_at || 0),
            deployAttempts: Number(row.deploy_attempts || 0),
            status: row.status,
            monitor: true
          }
        });
      }

      const now = Date.now();
      const message = "The selected Codespace and GitHub owner are verified. Preparing the Evechain node build.";
      const claimed = await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='running',stage='preparing_runtime',message=?,updated_at=?,stage_started_at=?,agent_last_seen_at=?,execution_last_seen_at=?,deploy_attempts=deploy_attempts+1 " +
        "WHERE job_id=? AND status='queued'"
      ).bind(message, now, now, now, now, row.job_id).run();
      if (Number(claimed.meta?.changes || 0) !== 1) return json({ agentVerified: true, job: null });
      return json({
        agentVerified: true,
        job: {
          id: row.job_id,
          codespaceName: row.codespace_name,
          stage: "preparing_runtime",
          message,
          stageStartedAt: now,
          deployAttempts: Number(row.deploy_attempts || 0) + 1,
          status: "running",
          monitor: false,
          betaBootstrapConfig: betaBootstrapConfiguration(env)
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
    if (row.status !== "running") {
      throw fail("This deployment job is already finished or has not been claimed by its Codespace agent.", 409);
    }

    const identity = await verifyLinkedCodespace(env, row.account_id, name);
    if (String(row.github_user_id) !== String(identity.profile.id)) throw fail("GitHub identity does not match this deployment request.", 403);

    const status = String(body.status || "running");
    const allowedStatuses = new Set(["running", "ready", "blocked", "failed"]);
    if (!allowedStatuses.has(status)) throw fail("Deployment status is invalid.");
    const stage = String(body.stage || "working").replace(/[^a-z0-9_-]/gi, "_").slice(0, 64);
    const message = String(body.message || "Evechain is processing the Codespaces deployment.")
      .replace(/[\\r\\n\\0]+/g, " ")
      .slice(0, 500);
    const diagnosticOutput = sanitizeDiagnostic(body.diagnosticOutput);
    const now = Date.now();
    await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status=?,stage=?,message=?,updated_at=?,agent_last_seen_at=?, " +
      "stage_started_at=CASE WHEN stage<>? OR stage_started_at=0 THEN ? ELSE stage_started_at END, " +
      "deploy_attempts=deploy_attempts + CASE WHEN ?='deployment_retry_wait' THEN 1 ELSE 0 END, " +
      "diagnostic_output=CASE WHEN ?<>'' THEN ? ELSE diagnostic_output END, " +
      "diagnostic_source=CASE WHEN ?<>'' THEN ? ELSE diagnostic_source END, " +
      "diagnostic_updated_at=CASE WHEN ?<>'' THEN ? ELSE diagnostic_updated_at END " +
      "WHERE job_id=? AND status='running'"
    ).bind(
      status, stage, message, now, now, stage, now, stage,
      diagnosticOutput, diagnosticOutput,
      diagnosticOutput, "codespaces-deployment-agent",
      diagnosticOutput, now,
      jobId
    ).run();
    const latest = await env.DB.prepare(
      "SELECT deploy_attempts FROM evechain_codespaces_node_jobs WHERE job_id=? LIMIT 1"
    ).bind(jobId).first();
    return json({ accepted: true, status, stage, updatedAt: now, deployAttempts: Number(latest?.deploy_attempts || 0) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Codespaces agent request failed.";
    return json({ error: message }, error.status || 503);
  }
}
