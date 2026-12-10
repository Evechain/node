import { getProviderConnectionCredential } from "./provider-connections.mjs";
import {
  actOnGitHubCodespace,
  createGitHubCodespace,
  getGitHubCodespace,
  listGitHubCodespaces
} from "./github-codespaces.mjs";

const QUEUE_COLUMNS = "job_id,account_id,codespace_name,status,stage,message,created_at,updated_at,expires_at,agent_last_seen_at,wake_attempts,last_wake_at,stage_started_at,deploy_attempts";
const AGENT_START_GRACE_MS = 25_000;
const AGENT_WAKE_INTERVAL_MS = 90_000;
const AGENT_WAKE_LIMIT = 3;

export async function getCodespacesJob(env, accountId, requestedName) {
  return requestedName
    ? env.DB.prepare(
        "SELECT " + QUEUE_COLUMNS + " FROM evechain_codespaces_node_jobs WHERE account_id=? AND codespace_name=? ORDER BY created_at DESC LIMIT 1"
      ).bind(accountId, requestedName).first()
    : env.DB.prepare(
        "SELECT " + QUEUE_COLUMNS + " FROM evechain_codespaces_node_jobs WHERE account_id=? ORDER BY created_at DESC LIMIT 1"
      ).bind(accountId).first();
}

export async function refreshExpiredCodespacesJob(env, row) {
  const now = Date.now();
  if (!row || row.status !== "queued" || Number(row.expires_at || 0) > now) return row;
  await env.DB.prepare(
    "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
    "WHERE job_id=? AND status='queued' AND expires_at<=?"
  ).bind(
    "This deployment request expired before a Codespaces agent claimed it. Evechain has closed the stale queue entry; submit a new request to restart the verified workspace automatically.",
    now, row.job_id, now
  ).run();
  return getCodespacesJob(env, row.account_id, row.codespace_name);
}

export async function recoverQueuedCodespaceAgent(env, credential, row) {
  const now = Date.now();
  if (!row || row.status !== "queued") return row;
  if (Number(row.expires_at || 0) <= now) return refreshExpiredCodespacesJob(env, row);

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
      return getCodespacesJob(env, row.account_id, row.codespace_name);
    }
    if (["starting", "creating", "provisioning", "queued", "stopping"].includes(state)) {
      if (row.stage !== "starting_codespace") {
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET stage='starting_codespace',message=?,updated_at=? WHERE job_id=? AND status='queued'"
        ).bind(
          "GitHub is still provisioning the selected Evechain Codespace. Evechain is waiting for its startup hooks before checking the deployment agent.",
          Date.now(),
          row.job_id
        ).run();
        return getCodespacesJob(env, row.account_id, row.codespace_name);
      }
      return row;
    }
    if (lastWake > 0 && now - lastWake < AGENT_WAKE_INTERVAL_MS) return row;
  }

  if (attempts >= AGENT_WAKE_LIMIT) {
    const replacementKey = String(row.codespace_name || row.job_id).toLowerCase().replace(/[^a-z0-9]/g, "").slice(-16) || row.job_id.slice(0, 8);
    const replacementDisplayName = "Evechain recovery " + replacementKey;
    const replacementLockAge = 2 * 60 * 1000;
    const lock = await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET stage='replacing_codespace',last_wake_at=?,message=?,updated_at=? " +
      "WHERE job_id=? AND status='queued' AND wake_attempts>=? " +
      "AND (stage!='replacing_codespace' OR last_wake_at<=?)"
    ).bind(
      now,
      "The selected workspace did not start its agent after repeated automatic restarts. Evechain is replacing it with a fresh, current Dev Container and preserving this deployment request.",
      now,
      row.job_id,
      AGENT_WAKE_LIMIT,
      now - replacementLockAge
    ).run();

    if (Number(lock.meta?.changes || 0) !== 1) {
      // Recover safely if an earlier invocation created the replacement but
      // stopped before it could attach the new Codespace name to this job.
      if (row.stage === "replacing_codespace") {
        try {
          const inventory = await listGitHubCodespaces(credential);
          const replacement = inventory.find(item =>
            item.displayName === replacementDisplayName &&
            String(item.repository || "").toLowerCase() === "evechain/node" &&
            item.branch === "main"
          );
          if (replacement) {
            await env.DB.prepare(
              "UPDATE evechain_codespaces_node_jobs SET codespace_name=?,stage='starting_codespace',message=?,wake_attempts=0,last_wake_at=0,agent_last_seen_at=0,expires_at=?,updated_at=? " +
              "WHERE job_id=? AND status='queued' AND stage='replacing_codespace'"
            ).bind(
              replacement.name,
              "Evechain attached this deployment to its fresh Codespaces workspace. The new startup agent is initializing.",
              now + 45 * 60 * 1000,
              Date.now(),
              row.job_id
            ).run();
            return getCodespacesJob(env, row.account_id, replacement.name);
          }
        } catch {}
      }
      return getCodespacesJob(env, row.account_id, row.codespace_name);
    }

    try {
      const inventory = await listGitHubCodespaces(credential);
      let replacement = inventory.find(item =>
        item.displayName === replacementDisplayName &&
        String(item.repository || "").toLowerCase() === "evechain/node" &&
        item.branch === "main"
      );

      // The old workspace is no longer needed for this deployment. Stop it
      // before creating the replacement to avoid two active compute sessions.
      if (!replacement && current && String(current.status).toLowerCase() === "available") {
        await actOnGitHubCodespace(credential, "stopSandbox", row.codespace_name);
      }

      if (!replacement) {
        const created = await createGitHubCodespace(credential, {
          repository: "Evechain/node",
          ref: "main",
          autoDeployNode: true,
          idleTimeoutMinutes: 30,
          displayName: replacementDisplayName
        });
        replacement = created.sandbox;
      }

      if (!replacement?.name) throw new Error("GitHub created no usable replacement Codespace.");
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET codespace_name=?,stage='starting_codespace',message=?,wake_attempts=0,last_wake_at=0,agent_last_seen_at=0,expires_at=?,updated_at=? " +
        "WHERE job_id=? AND status='queued' AND stage='replacing_codespace'"
      ).bind(
        replacement.name,
        "Evechain created a fresh " + replacement.name + " workspace using the current Dev Container and attached the existing deployment request. Its agent will claim this job automatically.",
        Date.now() + 45 * 60 * 1000,
        Date.now(),
        row.job_id
      ).run();
      return getCodespacesJob(env, row.account_id, replacement.name);
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : "GitHub could not create a replacement Codespace.").slice(0, 220);
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='agent_replacement_failed',message=?,updated_at=? " +
        "WHERE job_id=? AND status='queued' AND stage='replacing_codespace'"
      ).bind(
        "Evechain could not automatically replace the unresponsive Codespace: " + detail + ". The original workspace has been preserved.",
        Date.now(),
        row.job_id
      ).run();
      return getCodespacesJob(env, row.account_id, row.codespace_name);
    }
  }

  const nextAttempt = attempts + 1;
  const claimed = await env.DB.prepare(
    "UPDATE evechain_codespaces_node_jobs SET last_wake_at=?,wake_attempts=?,stage='recovering_agent',message=?,updated_at=? " +
    "WHERE job_id=? AND status='queued' AND wake_attempts=? AND last_wake_at=? AND agent_last_seen_at=?"
  ).bind(
    now,
    nextAttempt,
    "Evechain is checking the selected Codespace and automatically recovering its deployment agent. No terminal action is required.",
    now,
    row.job_id,
    attempts,
    lastWake,
    lastSeen
  ).run();

  if (Number(claimed.meta?.changes || 0) !== 1) {
    return getCodespacesJob(env, row.account_id, row.codespace_name);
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

  return getCodespacesJob(env, row.account_id, row.codespace_name);
}

export async function recoverQueuedCodespaces(env, { limit = 5 } = {}) {
  if (!env?.DB) throw new Error("Codespaces recovery requires the D1 database binding.");
  const boundedLimit = Math.max(1, Math.min(20, Math.trunc(Number(limit) || 5)));
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO evechain_background_task_runs(task_name,last_started_at,last_completed_at,last_status,last_message) " +
    "VALUES('codespaces_agent_recovery',?,0,'running','Scheduled recovery cycle started.') " +
    "ON CONFLICT(task_name) DO UPDATE SET last_started_at=excluded.last_started_at,last_status='running',last_message='Scheduled recovery cycle started.'"
  ).bind(now).run();

  await env.DB.prepare(
    "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='queue_expired',message=?,updated_at=? " +
    "WHERE status='queued' AND expires_at<=?"
  ).bind(
    "This deployment request expired before the Codespaces agent checked in. Evechain closed the stale request rather than leaving it queued forever.",
    now, now
  ).run();

  // Re-queue work when an agent disappears mid-build. Active agents heartbeat
  // every 15 seconds; two minutes without a heartbeat is treated as abandoned.
  const staleRunning = await env.DB.prepare(
    "SELECT job_id,agent_last_seen_at,updated_at,deploy_attempts " +
    "FROM evechain_codespaces_node_jobs WHERE status='running' AND " +
    "((agent_last_seen_at>0 AND agent_last_seen_at<=?) OR (agent_last_seen_at=0 AND updated_at<=?)) " +
    "ORDER BY updated_at ASC LIMIT ?"
  ).bind(now - 120_000, now - 120_000, boundedLimit).all();
  let requeued = 0;
  let timedOut = 0;
  for (const stale of staleRunning.results || []) {
    const attempts = Number(stale.deploy_attempts || 0);
    if (attempts >= 3) {
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='agent_timeout',message=?,updated_at=?,stage_started_at=? " +
        "WHERE job_id=? AND status='running' AND agent_last_seen_at=?"
      ).bind(
        "The Codespaces deployment agent stopped checking in after three deployment attempts. Evechain stopped the job instead of leaving it running forever.",
        now, now, stale.job_id, stale.agent_last_seen_at
      ).run();
      timedOut += 1;
      continue;
    }
    const changed = await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='queued',stage='agent_reconnect_retry',message=?,updated_at=?,stage_started_at=?,agent_last_seen_at=0,wake_attempts=0,last_wake_at=0,expires_at=? " +
      "WHERE job_id=? AND status='running' AND agent_last_seen_at=?"
    ).bind(
      "The Codespaces agent stopped responding during deployment. Evechain is restarting the workspace and will retry automatically (attempt " + (attempts + 1) + " of 3).",
      now, now, now + 45 * 60 * 1000, stale.job_id, stale.agent_last_seen_at
    ).run();
    if (Number(changed.meta?.changes || 0) === 1) requeued += 1;
  }

  const result = await env.DB.prepare(
    "SELECT " + QUEUE_COLUMNS + " FROM evechain_codespaces_node_jobs " +
    "WHERE status='queued' AND expires_at>? ORDER BY created_at ASC LIMIT ?"
  ).bind(now, boundedLimit).all();

  let checked = 0;
  let woken = 0;
  let failed = 0;
  for (const row of result.results || []) {
    checked += 1;
    try {
      const credential = await getProviderConnectionCredential(env.DB, env, row.account_id, "github-codespaces");
      if (!credential) {
        await env.DB.prepare(
          "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='github_connection_missing',message=?,updated_at=? " +
          "WHERE job_id=? AND status='queued'"
        ).bind(
          "The GitHub Codespaces connection was removed before the deployment agent checked in. Reconnect GitHub to submit another deployment.",
          Date.now(), row.job_id
        ).run();
        failed += 1;
        continue;
      }
      const before = Number(row.wake_attempts || 0);
      const after = await recoverQueuedCodespaceAgent(env, credential, row);
      if (Number(after?.wake_attempts || 0) > before) woken += 1;
      if (after?.status === "failed") failed += 1;
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : "Unknown recovery error.").slice(0, 220);
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET stage='agent_wake_retry',message=?,updated_at=? WHERE job_id=? AND status='queued'"
      ).bind(
        "Evechain background recovery could not complete this check: " + detail + ". It will retry on the next scheduled check.",
        Date.now(), row.job_id
      ).run();
    }
  }
  const completedAt = Date.now();
  const summary = "Checked " + checked + " queued job(s), requested " + woken + " workspace recovery action(s), and closed " + failed + " stale or failed job(s).";
  await env.DB.prepare(
    "UPDATE evechain_background_task_runs SET last_completed_at=?,last_status='completed',last_message=? WHERE task_name='codespaces_agent_recovery'"
  ).bind(completedAt, summary).run();
  return { checked, woken, failed, requeued, timedOut, completedAt };
}
