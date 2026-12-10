import { getProviderConnectionCredential } from "./provider-connections.mjs";
import { inspectProvider, runProviderSessionAction } from "./cloud-providers.mjs";
import {
  actOnGitHubCodespace,
  createGitHubCodespace,
  getGitHubCodespace,
  listGitHubCodespaces
} from "./github-codespaces.mjs";

const QUEUE_COLUMNS = "job_id,account_id,codespace_name,status,stage,message,created_at,updated_at,expires_at,agent_last_seen_at,execution_last_seen_at,wake_attempts,last_wake_at,stage_started_at,deploy_attempts";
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


const KAGGLE_BOOTSTRAP_COMMIT = "398795bea5977f694ccd5b85be5f7e1b63f361c5";
const KAGGLE_NODE_AGENT_COMMIT = "40b10564cc4c7adc2b1cf0a41a1a73dee731d876";
const KAGGLE_CORE_COMMIT = "c77bd134df87e6770772377771905f41d591f9d9";
const KAGGLE_API_PORT = 8081;
const KAGGLE_FALLBACK_AFTER_MS = 120_000;

function utf8Base64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function kaggleRunnerSource(config) {
  const encoded = utf8Base64(JSON.stringify(config));
  return [
    "import base64, json, os, pathlib, socket, subprocess, time, urllib.error, urllib.request",
    "CONFIG = json.loads(base64.b64decode(" + JSON.stringify(encoded) + ").decode('utf-8'))",
    "os.environ.update({str(key): str(value) for key, value in CONFIG.items()})",
    "def report(status, stage, message):",
    "    payload = json.dumps({'jobId': CONFIG['EVECHAIN_DEPLOYMENT_ID'], 'status': status, 'stage': stage, 'message': str(message)[:480]}).encode('utf-8')",
    "    request = urllib.request.Request(CONFIG['EVECHAIN_BOOTSTRAP_CALLBACK_URL'], data=payload, headers={'Authorization': 'Bearer ' + CONFIG['EVECHAIN_BOOTSTRAP_TOKEN'], 'Content-Type': 'application/json'}, method='POST')",
    "    try:",
    "        with urllib.request.urlopen(request, timeout=12) as response: response.read()",
    "    except Exception as error:",
    "        print('[Evechain] Status callback could not be delivered:', error, flush=True)",
    "bootstrap_path = pathlib.Path('/tmp/evechain-kaggle-bootstrap.sh')",
    "def download_bootstrap_with_retry(url, destination):",
    "    attempts = 10",
    "    delay = 5",
    "    for attempt in range(1, attempts + 1):",
    "        try:",
    "            request = urllib.request.Request(url, headers={'User-Agent': 'Evechain-Node-Builder/1.0'})",
    "            with urllib.request.urlopen(request, timeout=90) as response:",
    "                payload = response.read()",
    "            if not payload:",
    "                raise RuntimeError('GitHub returned an empty pinned bootstrap script.')",
    "            destination.write_bytes(payload)",
    "            return",
    "        except urllib.error.HTTPError as error:",
    "            if error.code not in (408, 425, 429) and error.code < 500:",
    "                raise",
    "            reason = 'GitHub returned HTTP ' + str(error.code)",
    "        except (urllib.error.URLError, socket.gaierror, TimeoutError, ConnectionError) as error:",
    "            reason = str(error)",
    "        if attempt >= attempts:",
    "            raise RuntimeError('Could not resolve or download the pinned Evechain bootstrap after ' + str(attempts) + ' attempts: ' + reason)",
    "        message = 'Temporary DNS/network failure fetching the pinned Evechain bootstrap (attempt ' + str(attempt) + ' of ' + str(attempts) + '): ' + reason",
    "        print('[Evechain] ' + message + '. Retrying in ' + str(delay) + ' seconds.', flush=True)",
    "        report('running', 'waiting_for_bootstrap_network', message)",
    "        time.sleep(delay)",
    "        delay = min(delay * 2, 60)",
    "try:",
    "    download_bootstrap_with_retry(CONFIG['EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL'], bootstrap_path)",
    "    bootstrap_path.chmod(0o700)",
    "    print('[Evechain] Starting the pinned Core build in this private Kaggle runtime.', flush=True)",
    "    child = subprocess.Popen(['bash', str(bootstrap_path)], env=os.environ.copy())",
    "    exit_code = child.wait()",
    "    if exit_code != 0: raise RuntimeError('Evechain bootstrap exited with code ' + str(exit_code))",
    "except Exception as error:",
    "    report('failed', 'kaggle_bootstrap_failed', str(error))",
    "    raise",
    "print('[Evechain] Bootstrap finished. Monitoring the local node health endpoint.', flush=True)",
    "while True:",
    "    try:",
    "        with urllib.request.urlopen('http://127.0.0.1:' + CONFIG['EVECHAIN_NODE_API_PORT'] + '/healthz', timeout=8) as response:",
    "            if response.status >= 400: raise RuntimeError('Node health endpoint returned HTTP ' + str(response.status))",
    "    except Exception as error:",
    "        report('failed', 'node_process_stopped', 'The temporary node process is no longer healthy: ' + str(error))",
    "        raise",
    "    time.sleep(20)",
    ""
  ].join("\n");
}

function kaggleSetting(value, name, maximum = 8192) {
  // Worker secrets/config values are sometimes pasted with a trailing newline.
  // Remove surrounding whitespace, but reject embedded control characters and
  // enforce the caller's size limit before forwarding values to a runner.
  const setting = String(value ?? "").trim();
  if (setting.length > maximum || /[\r\n\0]/.test(setting)) {
    throw new Error("The server-side " + name + " setting is invalid.");
  }
  return setting;
}

async function startKaggleBuildFallback(env, row) {
  const db = env.DB;
  let runtimeJob = await db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at " +
    "FROM temporary_runtime_node_jobs WHERE job_id=? AND provider='kaggle' LIMIT 1"
  ).bind(row.job_id).first();

  if (runtimeJob && ["queued", "running", "ready"].includes(String(runtimeJob.status))) {
    await db.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='running',stage=?,message=?,updated_at=?,stage_started_at=? " +
      "WHERE job_id=? AND status IN ('queued','running')"
    ).bind(
      runtimeJob.stage || "notebook_submitted",
      runtimeJob.message || "Evechain is using the connected private Kaggle runner for the pinned Core build. Kaggle cannot provide inbound public P2P.",
      Date.now(), Date.now(), row.job_id
    ).run();
    return { started: true, reused: true };
  }

  // The fallback is keyed by the original Codespaces job ID and receives its
  // own private notebook resource. Other deployment jobs may use Kaggle at the
  // same time; only this job's existing runtime is reused above.

  const credential = await getProviderConnectionCredential(db, env, row.account_id, "kaggle");
  if (!credential) return { started: false, reason: "The verified Kaggle connection is not available for the temporary build fallback." };

  const profile = await inspectProvider("kaggle", credential);
  const username = String(profile.account?.username || profile.account?.account || "").trim();
  if (!/^[a-z0-9_-]{2,100}$/i.test(username)) {
    throw new Error("Kaggle verified the connection but did not return a valid username.");
  }

  const suffix = row.job_id.replace(/-/g, "").slice(0, 16);
  const notebookSlug = username + "/evechain-node-" + suffix;
  const notebookTitle = "evechain-node-" + suffix;
  const callbackToken = [...crypto.getRandomValues(new Uint8Array(32))]
    .map(value => value.toString(16).padStart(2, "0")).join("");
  const callbackHash = [...new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(callbackToken)
  ))].map(value => value.toString(16).padStart(2, "0")).join("");
  const nowIso = new Date().toISOString();
  const callbackUrl = new URL(
    "/api/providers/temporary/node/callback",
    new URL(String(env.PUBLIC_APP_URL || "https://node.evechain.org")).origin
  ).toString();

  const coreCommit = kaggleSetting(env.EVECHAIN_CORE_COMMIT || KAGGLE_CORE_COMMIT, "Core commit pin", 40);
  const agentCommit = kaggleSetting(env.EVECHAIN_NODE_AGENT_COMMIT || KAGGLE_NODE_AGENT_COMMIT, "Node Agent commit pin", 40);
  if (!/^[a-f0-9]{40}$/i.test(coreCommit) || !/^[a-f0-9]{40}$/i.test(agentCommit)) {
    throw new Error("The pinned Core or Node Agent revision is invalid.");
  }

  const runtimeHost = "kaggle-" + suffix + ".temporary.evechain.org";
  const config = {
    EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL: "https://raw.githubusercontent.com/Evechain/node/" + KAGGLE_BOOTSTRAP_COMMIT + "/scripts/bootstrap-daytona-node.sh",
    EVECHAIN_DEPLOYMENT_ID: row.job_id,
    EVECHAIN_BOOTSTRAP_CALLBACK_URL: callbackUrl,
    EVECHAIN_BOOTSTRAP_TOKEN: callbackToken,
    EVECHAIN_CORE_COMMIT: coreCommit,
    EVECHAIN_NODE_AGENT_COMMIT: agentCommit,
    EVECHAIN_NODE_PUBLIC_HOST: runtimeHost,
    EVECHAIN_NODE_PUBLIC_API_URL: "https://" + runtimeHost,
    EVECHAIN_NODE_API_PORT: String(KAGGLE_API_PORT),
    EVECHAIN_NODE_P2P_PORT: "9000",
    EVECHAIN_NODE_API_LISTEN_HOST: "127.0.0.1",
    EVECHAIN_NODE_DISABLE_ADVERTISED_P2P: "true",
    EVECHAIN_BETA_NETWORK_ID: kaggleSetting(env.EVECHAIN_BETA_NETWORK_ID, "Beta network ID", 180),
    EVECHAIN_BETA_GENESIS_URL: kaggleSetting(env.EVECHAIN_BETA_GENESIS_URL, "Beta genesis URL", 2048),
    EVECHAIN_BETA_GENESIS_COMMITMENT: kaggleSetting(env.EVECHAIN_BETA_GENESIS_COMMITMENT, "Beta genesis commitment", 128),
    EVECHAIN_BETA_BOOTSTRAP_PEERS: kaggleSetting(env.EVECHAIN_BETA_BOOTSTRAP_PEERS, "Beta bootstrap peer list", 8192)
  };
  const source = kaggleRunnerSource(config);
  const notice = "Evechain is moving this request to the connected private Kaggle runner to compile the pinned Core release. This temporary runtime cannot accept inbound public P2P connections.";

  if (runtimeJob && ["failed", "blocked"].includes(String(runtimeJob.status))) {
    await db.prepare(
      "UPDATE temporary_runtime_node_jobs SET resource_id=?,status='queued',stage='notebook_submitted',message=?,bootstrap_token_hash=?,created_at=?,updated_at=?,completed_at=NULL,process_id=NULL " +
      "WHERE job_id=? AND provider='kaggle'"
    ).bind(notebookSlug, notice, callbackHash, nowIso, nowIso, row.job_id).run();
  } else if (!runtimeJob) {
    await db.prepare(
      "INSERT INTO temporary_runtime_node_jobs " +
      "(job_id,account_id,provider,resource_id,status,stage,message,bootstrap_token_hash,created_at,updated_at) " +
      "VALUES (?,?,'kaggle',?,'queued','notebook_submitted',?,?,?,?)"
    ).bind(row.job_id, row.account_id, notebookSlug, notice, callbackHash, nowIso, nowIso).run();
  }

  await db.prepare(
    "UPDATE evechain_codespaces_node_jobs SET status='running',stage='kaggle_runner_starting',message=?,updated_at=?,stage_started_at=? " +
    "WHERE job_id=? AND status IN ('queued','running')"
  ).bind(notice, Date.now(), Date.now(), row.job_id).run();

  try {
    const accepted = await runProviderSessionAction("kaggle", credential, "createNodeRunner", {
      slug: notebookSlug,
      title: notebookTitle,
      source
    });
    const updatedAt = new Date().toISOString();
    await db.prepare(
      "UPDATE temporary_runtime_node_jobs SET status='running',stage='notebook_submitted',message=?,process_id=?,updated_at=? " +
      "WHERE job_id=? AND provider='kaggle' AND status='queued'"
    ).bind(
      "Kaggle accepted the private Evechain Core build runner. The pinned Core build is starting; inbound public P2P is unavailable.",
      accepted.operation || (accepted.versionNumber ? String(accepted.versionNumber) : null),
      updatedAt, row.job_id
    ).run();
    await db.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='running',stage='notebook_submitted',message=?,updated_at=?,stage_started_at=? " +
      "WHERE job_id=? AND status='running'"
    ).bind(
      "The original deployment request is now running in the connected private Kaggle Core build runner. This is a temporary build runtime, not a public P2P host.",
      Date.now(), Date.now(), row.job_id
    ).run();
    return { started: true, reused: false, notebookUrl: accepted.notebookUrl || null };
  } catch (error) {
    const detail = String(error instanceof Error ? error.message : "Kaggle did not accept the runner.").slice(0, 300);
    const failedAt = new Date().toISOString();
    await db.prepare(
      "UPDATE temporary_runtime_node_jobs SET status='failed',stage='launch_failed',message=?,updated_at=?,completed_at=? " +
      "WHERE job_id=? AND provider='kaggle' AND status IN ('queued','running')"
    ).bind(detail, failedAt, failedAt, row.job_id).run();
    await db.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='queued',stage='kaggle_fallback_retry',message=?,updated_at=? " +
      "WHERE job_id=? AND status='running'"
    ).bind(
      "Kaggle could not start the temporary Core build runner: " + detail + ". Evechain will keep the original Codespaces request active.",
      Date.now(), row.job_id
    ).run();
    return { started: false, reason: detail };
  }
}

async function monitorKaggleRuntimeJobs(env, limit = 5) {
  const db = env.DB;
  const result = await db.prepare(
    "SELECT job_id,account_id,resource_id,status,stage,message,updated_at " +
    "FROM temporary_runtime_node_jobs WHERE provider='kaggle' AND status IN ('queued','running') " +
    "ORDER BY created_at ASC LIMIT ?"
  ).bind(Math.max(1, Math.min(20, Number(limit) || 5))).all();

  let checked = 0;
  let running = 0;
  let terminal = 0;
  for (const row of result.results || []) {
    checked += 1;
    try {
      const credential = await getProviderConnectionCredential(db, env, row.account_id, "kaggle");
      if (!credential) continue;
      const current = await runProviderSessionAction("kaggle", credential, "sessionStatus", row.resource_id);
      const status = String(current.status || "UNKNOWN").toUpperCase();

      if (status === "RUNNING") {
        if (row.stage === "notebook_submitted" || row.stage === "notebook_queued") {
          const message = "Kaggle confirms the private Evechain runner is executing. The pinned Core bootstrap is running; inbound public P2P is unavailable.";
          const nowIso = new Date().toISOString();
          await db.prepare(
            "UPDATE temporary_runtime_node_jobs SET status='running',stage='notebook_running',message=?,updated_at=? WHERE job_id=? AND status IN ('queued','running')"
          ).bind(message, nowIso, row.job_id).run();
          await db.prepare(
            "UPDATE evechain_codespaces_node_jobs SET status='running',stage='notebook_running',message=?,updated_at=?,stage_started_at=? WHERE job_id=? AND status='running' AND stage IN ('notebook_submitted','kaggle_runner_starting','notebook_queued')"
          ).bind(message, Date.now(), Date.now(), row.job_id).run();
        }
        running += 1;
        continue;
      }

      if (["COMPLETE", "ERROR", "CANCEL_REQUESTED", "CANCEL_ACKNOWLEDGED"].includes(status)) {
        const detail = String(current.failureMessage || current.log || "Kaggle ended the temporary Evechain runner without returning a build result.")
          .replace(/[\\r\\n\\0]+/g, " ").slice(0, 500);
        const betaBlocked = /beta_trust_not_configured|canonical.{0,30}beta trust|EVECHAIN_BETA_GENESIS_COMMITMENT/i.test(detail);
        const finalStatus = betaBlocked ? "blocked" : "failed";
        const finalStage = betaBlocked ? "beta_trust_not_configured" : "kaggle_session_ended";
        const nowIso = new Date().toISOString();
        await db.prepare(
          "UPDATE temporary_runtime_node_jobs SET status=?,stage=?,message=?,updated_at=?,completed_at=? WHERE job_id=? AND status IN ('queued','running')"
        ).bind(finalStatus, finalStage, detail, nowIso, nowIso, row.job_id).run();
        await db.prepare(
          "UPDATE evechain_codespaces_node_jobs SET status=?,stage=?,message=?,updated_at=?,stage_started_at=? WHERE job_id=? AND status IN ('queued','running')"
        ).bind(finalStatus, finalStage, detail, Date.now(), Date.now(), row.job_id).run();
        terminal += 1;
      }
    } catch {
      // Session API errors are transient; try again on the next Cron cycle.
    }
  }
  return { checked, running, terminal };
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
    "SELECT job_id,agent_last_seen_at,execution_last_seen_at,updated_at,deploy_attempts " +
    "FROM evechain_codespaces_node_jobs WHERE status='running' AND (" +
    "(execution_last_seen_at>0 AND execution_last_seen_at<=?) OR " +
    "(execution_last_seen_at=0 AND ((agent_last_seen_at>0 AND agent_last_seen_at<=?) OR (agent_last_seen_at=0 AND updated_at<=?)))" +
    ") AND NOT EXISTS (SELECT 1 FROM temporary_runtime_node_jobs runtime WHERE runtime.job_id=evechain_codespaces_node_jobs.job_id AND runtime.status IN ('queued','running','ready')) " +
    "ORDER BY updated_at ASC LIMIT ?"
  ).bind(now - 120_000, now - 120_000, now - 120_000, boundedLimit).all();
  let requeued = 0;
  let timedOut = 0;
  for (const stale of staleRunning.results || []) {
    const attempts = Number(stale.deploy_attempts || 0);
    const executionSeenAt = Number(stale.execution_last_seen_at || 0);
    const staleExecution = executionSeenAt > 0;
    const agentSeenAt = Number(stale.agent_last_seen_at || 0);
    const agentIsConnected = agentSeenAt > 0 && now - agentSeenAt < 30_000;
    const guardColumn = staleExecution ? "execution_last_seen_at" : "agent_last_seen_at";
    const guardValue = staleExecution ? executionSeenAt : stale.agent_last_seen_at;
    if (attempts >= 3) {
      await env.DB.prepare(
        "UPDATE evechain_codespaces_node_jobs SET status='failed',stage='agent_timeout',message=?,updated_at=?,stage_started_at=?,execution_last_seen_at=0 " +
        "WHERE job_id=? AND status='running' AND " + guardColumn + "=?"
      ).bind(
        staleExecution
          ? "The Codespaces build process stopped reporting execution heartbeats after three attempts. Evechain stopped the job instead of leaving an interrupted Core build running forever."
          : "The Codespaces deployment agent stopped checking in after three deployment attempts. Evechain stopped the job instead of leaving it running forever.",
        now, now, stale.job_id, guardValue
      ).run();
      timedOut += 1;
      continue;
    }
    const recoveryStage = staleExecution ? "agent_execution_retry" : "agent_reconnect_retry";
    const recoveryMessage = staleExecution
      ? "The Codespaces deployment agent reconnected, but its Core build process stopped reporting execution heartbeats. Evechain is restarting the interrupted build automatically (attempt " + (attempts + 1) + " of 3)."
      : "The Codespaces agent stopped responding during deployment. Evechain is restarting the workspace and will retry automatically (attempt " + (attempts + 1) + " of 3).";
    const changed = await env.DB.prepare(
      "UPDATE evechain_codespaces_node_jobs SET status='queued',stage=?,message=?,updated_at=?,stage_started_at=?,agent_last_seen_at=?,execution_last_seen_at=0,wake_attempts=0,last_wake_at=0,expires_at=? " +
      "WHERE job_id=? AND status='running' AND " + guardColumn + "=?"
    ).bind(
      recoveryStage, recoveryMessage, now, now, agentIsConnected ? now : 0, now + 45 * 60 * 1000, stale.job_id, guardValue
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
      const oldRequest = now - Number(row.created_at || now) >= KAGGLE_FALLBACK_AFTER_MS;
      const hasHeartbeat = Number(row.agent_last_seen_at || 0) > 0;
      const hasRetriedCodespaces = Number(row.wake_attempts || 0) >= 1 ||
        row.stage === "agent_reconnect_retry" || row.stage === "agent_execution_retry" ||
        row.stage === "recovering_agent" || row.stage === "starting_codespace";
      if (oldRequest && !hasHeartbeat && hasRetriedCodespaces) {
        const fallback = await startKaggleBuildFallback(env, row);
        if (fallback.started) {
          woken += 1;
          continue;
        }
        if (fallback.reason) {
          await env.DB.prepare(
            "UPDATE evechain_codespaces_node_jobs SET stage='kaggle_fallback_unavailable',message=?,updated_at=? WHERE job_id=? AND status='queued'"
          ).bind(
            ("Kaggle fallback is unavailable: " + fallback.reason).slice(0, 500),
            Date.now(), row.job_id
          ).run();
        }
      }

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
  const kaggleMonitoring = await monitorKaggleRuntimeJobs(env, boundedLimit);
  const completedAt = Date.now();
  const summary = "Checked " + checked + " queued job(s), requested " + woken + " recovery action(s), monitored " + kaggleMonitoring.checked + " Kaggle runner(s), and closed " + failed + " stale or failed job(s).";
  await env.DB.prepare(
    "UPDATE evechain_background_task_runs SET last_completed_at=?,last_status='completed',last_message=? WHERE task_name='codespaces_agent_recovery'"
  ).bind(completedAt, summary).run();
  return { checked, woken, failed, requeued, timedOut, kaggleMonitoring, completedAt };
}
