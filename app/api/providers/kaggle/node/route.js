import { getCloudflareContext } from "@opennextjs/cloudflare";
import { accountSchemaReady, getAccountFromRequest, requireSameOrigin } from "../../../../../lib/account-auth.mjs";
import { betaBootstrapConfiguration, betaBootstrapReady, enforceRateLimit } from "../../../../../lib/deployment-runtime.mjs";
import { getProviderConnectionCredential } from "../../../../../lib/provider-connections.mjs";
import { inspectProvider, runProviderSessionAction } from "../../../../../lib/cloud-providers.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEMPORARY_BOOTSTRAP_COMMIT = "10534eb4b2072b9443c070ffd269b3c88b6da921";
const NODE_AGENT_COMMIT = "10534eb4b2072b9443c070ffd269b3c88b6da921";
const DEFAULT_CORE_COMMIT = "8ecbb32628cb4b69abbff043da7a252e528210e5";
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

function safeValue(value, name, maximum = 8192) {
  const result = String(value || "");
  if (result.length > maximum || /[\r\n\0]/.test(result)) {
    throw fail("The server-side " + name + " setting is invalid.", 503);
  }
  return result;
}

function isKaggleBatchSlotBusy(error) {
  return error?.code === "KAGGLE_BATCH_CPU_SLOT_BUSY" ||
    error?.code === "KAGGLE_BATCH_SLOT_UNVERIFIED" ||
    /maximum batch cpu session count|single batch cpu session slot|batch cpu session slot.*could not be verified/i.test(String(error?.message || ""));
}

async function authorized(request, scope, maximum) {
  const { env } = getCloudflareContext();
  if (!await accountSchemaReady(env.DB)) throw fail("Evechain account storage is unavailable.", 503);
  const account = await getAccountFromRequest(env.DB, request);
  if (!account) throw fail("Sign in to Evechain before deploying a Kaggle node.", 401);
  await enforceRateLimit(request, env.DB, scope, maximum);
  const credential = await getProviderConnectionCredential(env.DB, env, account.id, "kaggle");
  if (!credential) throw fail("Connect and verify Kaggle before starting a temporary node.", 409);
  return { env, account, credential };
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
    quotaRetryCount: Number(row.quota_retry_count || 0),
    notebookUrl: "https://www.kaggle.com/code/" + String(row.resource_id || "").split("/").map(encodeURIComponent).join("/"),
    manageSessionsUrl: row.provider === "kaggle" && row.status === "blocked" && row.stage === "kaggle_compute_quota"
      ? "https://www.kaggle.com/code"
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  };
}

async function latestJob(db, accountId) {
  return db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' ORDER BY created_at DESC LIMIT 1"
  ).bind(accountId).first();
}

async function getJob(db, accountId, jobId) {
  return db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND job_id=? LIMIT 1"
  ).bind(accountId, jobId).first();
}

async function listJobs(db, accountId) {
  const result = await db.prepare(
    "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
    "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' ORDER BY created_at DESC LIMIT 50"
  ).bind(accountId).all();
  return result.results || [];
}

function buildNotebookSource(config) {
  const encoded = Buffer.from(JSON.stringify(config), "utf8").toString("base64");
  return [
    "import base64, json, os, pathlib, socket, subprocess, time, urllib.error, urllib.request",
    "CONFIG = json.loads(base64.b64decode(" + JSON.stringify(encoded) + ").decode('utf-8'))",
    "os.environ.update({str(key): str(value) for key, value in CONFIG.items()})",
    "",
    "def report(status, stage, message):",
    "    payload = json.dumps({'jobId': CONFIG['EVECHAIN_DEPLOYMENT_ID'], 'status': status, 'stage': stage, 'message': str(message)[:480]}).encode('utf-8')",
    "    callback_attempts = 7",
    "    last_error = None",
    "    for attempt in range(1, callback_attempts + 1):",
    "        try:",
    "            request = urllib.request.Request(CONFIG['EVECHAIN_BOOTSTRAP_CALLBACK_URL'], data=payload, headers={'Authorization': 'Bearer ' + CONFIG['EVECHAIN_BOOTSTRAP_TOKEN'], 'Content-Type': 'application/json'}, method='POST')",
    "            with urllib.request.urlopen(request, timeout=10) as response:",
    "                response.read()",
    "            return True",
    "        except urllib.error.HTTPError as error:",
    "            if error.code not in (408, 425, 429, 500, 502, 503, 504):",
    "                print(f'[Evechain] Status callback was rejected with HTTP {error.code}; continuing the node runner.', flush=True)",
    "                return False",
    "            last_error = error",
    "        except (urllib.error.URLError, socket.gaierror, TimeoutError, ConnectionError, OSError) as error:",
    "            last_error = getattr(error, 'reason', error)",
    "        if attempt < callback_attempts:",
    "            delay = min(20, 2 ** (attempt - 1))",
    "            print(f'[Evechain] Status callback network retry {attempt}/{callback_attempts} in {delay}s: {last_error}', flush=True)",
    "            time.sleep(delay)",
    "    print('[Evechain] Status callback could not be delivered after retries:', last_error, flush=True)",
    "    return False",
    "",
    "def open_with_network_retry(url, timeout, label):",
    "    attempts = 12",
    "    last_error = None",
    "    for attempt in range(1, attempts + 1):",
    "        try:",
    "            request = urllib.request.Request(url, headers={'User-Agent': 'Evechain-Node-Runner/1.0'})",
    "            return urllib.request.urlopen(request, timeout=timeout)",
    "        except urllib.error.HTTPError as error:",
    "            if error.code not in (408, 425, 429, 500, 502, 503, 504):",
    "                raise",
    "            last_error = error",
    "        except (urllib.error.URLError, socket.gaierror, TimeoutError, ConnectionError, OSError) as error:",
    "            last_error = getattr(error, 'reason', error)",
    "        if attempt < attempts:",
    "            delay = min(60, 3 * (2 ** min(attempt - 1, 5)))",
    "            detail = f'{label}: {last_error} (attempt {attempt}/{attempts}); retrying in {delay}s'",
    "            print('[Evechain] Temporary DNS/network issue. ' + detail, flush=True)",
    "            report('running', 'waiting_for_network', detail)",
    "            time.sleep(delay)",
    "    raise RuntimeError(f'{label} could not be reached after {attempts} attempts. Kaggle Internet access is enabled for this runner; its network is still unavailable. Last error: {last_error}')",
    "",
    "bootstrap_path = pathlib.Path('/tmp/evechain-kaggle-bootstrap.sh')",
    "try:",
    "    report('running', 'checking_runtime_network', 'Kaggle has started the private Evechain runner. Checking outbound network access before downloading the pinned bootstrap.')",
    "    with open_with_network_retry(CONFIG['EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL'], timeout=45, label='Evechain bootstrap download') as response:",
    "        bootstrap_path.write_bytes(response.read())",
    "    bootstrap_path.chmod(0o700)",
    "    print('[Evechain] Starting the pinned Core build in this private Kaggle runtime.', flush=True)",
    "    report('running', 'preparing_runtime', 'The bootstrap was downloaded successfully. Preparing the Core build inside Kaggle.')",
    "    child = subprocess.Popen(['bash', str(bootstrap_path)], env=os.environ.copy())",
    "    exit_code = child.wait()",
    "    if exit_code != 0:",
    "        raise RuntimeError('The Evechain temporary-runtime bootstrap exited with code ' + str(exit_code))",
    "except Exception as error:",
    "    message = str(error)",
    "    lowered = message.lower()",
    "    stage = 'network_unavailable' if any(marker in lowered for marker in ('could not be reached after', 'temporary failure in name resolution', 'name or service not known', 'eai_again', 'socket.gaierror', 'getaddrinfo failed')) else 'kaggle_bootstrap_failed'",
    "    report('failed', stage, message)",
    "    raise",
    "",
    "print('[Evechain] The bootstrap completed. Keeping this Kaggle session alive while the node health endpoint responds.', flush=True)",
    "while True:",
    "    try:",
    "        with urllib.request.urlopen('http://127.0.0.1:' + CONFIG['EVECHAIN_NODE_API_PORT'] + '/healthz', timeout=8) as response:",
    "            if response.status >= 400:",
    "                raise RuntimeError('Node health endpoint returned HTTP ' + str(response.status))",
    "    except Exception as error:",
    "        report('failed', 'node_process_stopped', 'The temporary Kaggle node process is no longer healthy: ' + str(error))",
    "        raise",
    "    time.sleep(20)",
    ""
  ].join("\n");
}

function buildKaggleRunnerConfig(env, deploymentId, callbackToken) {
  const suffix = String(deploymentId).replace(/-/g, "").slice(0, 16);
  const appOrigin = new URL(String(env.PUBLIC_APP_URL || "https://node.evechain.org")).origin;
  const callbackUrl = new URL("/api/providers/temporary/node/callback", appOrigin).toString();
  const coreCommit = safeValue(env.EVECHAIN_CORE_COMMIT || DEFAULT_CORE_COMMIT, "Core commit pin", 40);
  const nodeAgentCommit = safeValue(env.EVECHAIN_NODE_AGENT_COMMIT || NODE_AGENT_COMMIT, "Node Agent commit pin", 40);
  if (!/^[a-f0-9]{40}$/i.test(coreCommit) || !/^[a-f0-9]{40}$/i.test(nodeAgentCommit)) {
    throw fail("The pinned Core or Node Agent revision is invalid. No Kaggle notebook was created.", 503);
  }
  const beta = betaBootstrapReady(env) ? betaBootstrapConfiguration(env) : null;

  const runtimeHost = "kaggle-" + suffix + ".temporary.evechain.org";
  return {
    EVECHAIN_NODE_BOOTSTRAP_SCRIPT_URL: "https://raw.githubusercontent.com/Evechain/node/" + TEMPORARY_BOOTSTRAP_COMMIT + "/scripts/bootstrap-daytona-node.sh",
    EVECHAIN_DEPLOYMENT_ID: deploymentId,
    EVECHAIN_BOOTSTRAP_CALLBACK_URL: callbackUrl,
    EVECHAIN_BOOTSTRAP_TOKEN: callbackToken,
    EVECHAIN_CORE_COMMIT: coreCommit,
    EVECHAIN_NODE_AGENT_COMMIT: nodeAgentCommit,
    EVECHAIN_NODE_PUBLIC_HOST: runtimeHost,
    EVECHAIN_NODE_PUBLIC_API_URL: "https://" + runtimeHost,
    EVECHAIN_NODE_API_PORT: String(NODE_API_PORT),
    EVECHAIN_NODE_P2P_PORT: "9000",
    EVECHAIN_NODE_API_LISTEN_HOST: "127.0.0.1",
    EVECHAIN_NODE_DISABLE_ADVERTISED_P2P: "true",
    EVECHAIN_BETA_NETWORK_ID: beta ? safeValue(beta.networkId, "Beta network ID", 180) : "",
    EVECHAIN_BETA_GENESIS_URL: beta ? safeValue(beta.genesisUrl, "Beta genesis URL", 2048) : "",
    EVECHAIN_BETA_GENESIS_COMMITMENT: beta ? safeValue(beta.genesisCommitment, "Beta genesis commitment", 128) : "",
    EVECHAIN_BETA_MANIFEST_URL: beta ? safeValue(beta.manifestUrl, "Beta manifest URL", 2048) : "",
    EVECHAIN_BETA_MANIFEST_HASH: beta ? safeValue(beta.manifestHash, "Beta manifest hash", 128) : "",
    EVECHAIN_BETA_MANIFEST_SEQUENCE: beta ? safeValue(beta.manifestSequence, "Beta manifest sequence", 32) : ""
  };
}

export async function GET(request) {
  try {
    const { env, account, credential } = await authorized(request, "kaggle-node-deploy-status", 30);
    let jobs = await listJobs(env.DB, account.id);
    const quotaRetryJob = jobs
      .filter(row => row.status === "blocked" && row.stage === "kaggle_compute_quota")
      .sort((left, right) =>
        new Date(right.created_at || right.updated_at || 0).getTime() -
        new Date(left.created_at || left.updated_at || 0).getTime()
      )[0] || null;
    const activeJobs = jobs.filter(row =>
      (
        ["queued", "running", "ready"].includes(String(row.status)) &&
        !(row.provider === "kaggle" && row.stage === "kaggle_slot_retry_submitting")
      ) ||
      (row.status === "failed" && row.stage === "network_unavailable" && Number(row.retry_count || 0) < 1) ||
      (quotaRetryJob && row.job_id === quotaRetryJob.job_id)
    );
    // Poll independent Kaggle notebooks concurrently in bounded batches so
    // one slow session cannot hide the progress of other node deployments.
    for (let offset = 0; offset < activeJobs.length; offset += 5) {
      const batch = activeJobs.slice(offset, offset + 5);
      await Promise.allSettled(batch.map(async row => {
        try {
          if (row.status === "blocked" && row.stage === "kaggle_compute_quota") {
            const lastUpdated = Date.parse(String(row.updated_at || row.created_at || ""));
            const quotaRetryCount = Number(row.quota_retry_count || 0);
            const retryDelayMs = quotaRetryCount <= 0 ? 60000 : quotaRetryCount === 1 ? 5 * 60000 : 15 * 60000;
            if (Number.isFinite(lastUpdated) && Date.now() - lastUpdated < retryDelayMs) return;

            const otherRunner = await env.DB.prepare(
              "SELECT job_id,resource_id,status,stage,updated_at FROM temporary_runtime_node_jobs " +
              "WHERE account_id=? AND provider='kaggle' AND job_id<>? AND status IN ('queued','running','ready') " +
              "ORDER BY created_at DESC LIMIT 1"
            ).bind(account.id, row.job_id).first();
            if (otherRunner) {
              const message = "Eve is still monitoring another Kaggle deployment (" + otherRunner.status + ", " + otherRunner.job_id + "). It will not start a second node while that runner may still hold the account's only CPU session. Eve will retry this queued deployment when the existing runner has ended.";
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET message=?,updated_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota'"
              ).bind(message, new Date().toISOString(), row.job_id).run().catch(() => {});
              return;
            }

            let capacity;
            try {
              capacity = await runProviderSessionAction("kaggle", credential, "listActiveSessions");
            } catch (capacityError) {
              const detail = capacityError instanceof Error ? capacityError.message : "Kaggle's active-session list is unavailable.";
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET message=?,updated_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota'"
              ).bind(
                "Eve cannot verify whether Kaggle's CPU slot is free: " + detail.replace(/[\r\n\0]+/g, " ").slice(0, 220) +
                ". No replacement notebook was submitted. Eve will check again automatically.",
                new Date().toISOString(), row.job_id
              ).run().catch(() => {});
              return;
            }

            const activeSessions = Array.isArray(capacity?.activeSessions) ? capacity.activeSessions : [];
            if (activeSessions.length) {
              const active = activeSessions[0];
              const message = "Kaggle's only batch CPU session slot is occupied by " + active.title +
                " (" + active.status + "). Eve has paused this deployment and will retry after the slot is released. Open the active notebook: " + active.url;
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET message=?,updated_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota'"
              ).bind(message, new Date().toISOString(), row.job_id).run().catch(() => {});
              return;
            }

            if (capacity?.complete !== true) {
              const unresolved = Array.isArray(capacity?.statusFailures) ? capacity.statusFailures : [];
              const listingFailures = Array.isArray(capacity?.listingFailures) ? capacity.listingFailures : [];
              const unidentified = Array.isArray(capacity?.unidentifiedKernels) ? capacity.unidentifiedKernels : [];
              const detail = unidentified.length
                ? "Kaggle returned " + Number(capacity.unidentifiedCount || unidentified.length) +
                  " private notebook placeholder(s) without a usable owner/notebook slug (" +
                  unidentified.slice(0, 3).map(item => item.title).join(", ") +
                  "). Kaggle does not expose a queryable session reference for these entries."
                : unresolved.length
                  ? "Kaggle did not return session status for " + unresolved.slice(0, 3).map(item => item.title + " (" + item.ref + ")").join(", ") + "."
                  : listingFailures.length
                    ? "Kaggle's " + listingFailures[0].group + " notebook list failed: " + listingFailures[0].message
                    : capacity?.truncated
                      ? "Kaggle's notebook list reached Eve's safe scan limit."
                      : "Kaggle did not provide a complete session-status check.";
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET message=?,updated_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota'"
              ).bind(
                "Eve cannot safely confirm that Kaggle's single batch CPU slot is free. " + detail +
                " No replacement notebook was submitted. Eve will check again automatically. Open Kaggle's notebooks page to inspect running sessions.",
                new Date().toISOString(), row.job_id
              ).run().catch(() => {});
              return;
            }

            if (quotaRetryCount >= 3) {
              const message = "Kaggle still reports that its batch CPU slot is unavailable, but its public notebook APIs have not exposed the session holding it. To avoid creating more rejected notebook records, Eve has paused automatic re-submissions after three attempts. Open Kaggle's notebooks page and stop an unused batch CPU session; Eve will continue checking the account's visible sessions.";
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET message=?,updated_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota'"
              ).bind(message, new Date().toISOString(), row.job_id).run().catch(() => {});
              return;
            }

            const callbackToken = [...crypto.getRandomValues(new Uint8Array(32))]
              .map(value => value.toString(16).padStart(2, "0")).join("");
            const callbackHash = [...new Uint8Array(await crypto.subtle.digest(
              "SHA-256", new TextEncoder().encode(callbackToken)
            ))].map(value => value.toString(16).padStart(2, "0")).join("");
            const retryClaim = await env.DB.prepare(
              "UPDATE temporary_runtime_node_jobs SET quota_retry_count=quota_retry_count+1,bootstrap_token_hash=?,status='running',stage='kaggle_slot_retry_submitting',message=?,updated_at=?,completed_at=NULL " +
              "WHERE job_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota' AND quota_retry_count<3"
            ).bind(
              callbackHash,
              "Kaggle's batch CPU slot is now available. Eve is submitting one fresh private notebook for this deployment.",
              new Date().toISOString(), row.job_id
            ).run();
            if (Number(retryClaim.meta?.changes || 0) <= 0) return;
            const owner = String(row.resource_id || "").split("/")[0];
            const freshSuffix = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
            const notebookSlug = owner + "/evechain-node-" + freshSuffix;
            const notebookTitle = "evechain-node-" + freshSuffix;
            const source = buildNotebookSource(buildKaggleRunnerConfig(env, row.job_id, callbackToken));
            try {
              const accepted = await runProviderSessionAction("kaggle", credential, "createNodeRunner", {
                slug: notebookSlug,
                title: notebookTitle,
                source
              });
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET status='running',stage='notebook_submitted',resource_id=?,bootstrap_token_hash=?,message=?,process_id=?,updated_at=?,completed_at=NULL " +
                "WHERE job_id=? AND provider='kaggle' AND status='running' AND stage='kaggle_slot_retry_submitting'"
              ).bind(
                notebookSlug,
                callbackHash,
                "Kaggle's batch CPU slot became available. Eve submitted a fresh private notebook slug so a previous quota-rejected slug cannot block the new run.",
                accepted.operation || (accepted.versionNumber ? String(accepted.versionNumber) : null),
                new Date().toISOString(), row.job_id
              ).run();
            } catch (retryError) {
              const quotaBusy = isKaggleBatchSlotBusy(retryError);
              const detail = quotaBusy
                ? retryError.message
                : (retryError instanceof Error ? retryError.message : "Kaggle rejected the automatic notebook retry.");
              const activeSessions = Array.isArray(retryError?.activeSessions) ? retryError.activeSessions : [];
              const quotaMessage = activeSessions.length
                ? "Kaggle's batch CPU session slot is occupied by " + activeSessions[0].title + " (" + activeSessions[0].status + "). Eve will check again automatically and retry once the slot is released. Open the active notebook: " + activeSessions[0].url
                : detail + " Eve will check again after a short delay.";
              await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET status=?,stage=?,message=?,updated_at=?,completed_at=? " +
                "WHERE job_id=? AND provider='kaggle' AND status='running' AND stage='kaggle_slot_retry_submitting'"
              ).bind(
                quotaBusy ? "blocked" : "failed",
                quotaBusy ? "kaggle_compute_quota" : "launch_failed",
                quotaBusy ? quotaMessage.slice(0, 500) : detail.slice(0, 500),
                new Date().toISOString(),
                quotaBusy ? null : new Date().toISOString(),
                row.job_id
              ).run();
            }
            return;
          }

          const statusResult = await runProviderSessionAction(
            "kaggle", credential, "sessionStatus", row.resource_id
          );
          const status = String(statusResult.status || "UNKNOWN").toUpperCase();
          const now = new Date().toISOString();
          if (status === "RUNNING" && row.status === "queued") {
            await env.DB.prepare(
              "UPDATE temporary_runtime_node_jobs SET status='running',stage='notebook_running',message=?,updated_at=? WHERE job_id=? AND status='queued'"
            ).bind(
              "Kaggle started the private Evechain runner. It is building or operating the node inside a temporary notebook session.",
              now, row.job_id
            ).run();
          } else if (["COMPLETE", "ERROR", "CANCEL_REQUESTED", "CANCEL_ACKNOWLEDGED"].includes(status)) {
            const rawDetail = [statusResult.failureMessage, statusResult.log]
              .map(value => String(value || "").trim())
              .filter(Boolean)
              .join(" | ") || "Kaggle ended the private Evechain runner without a health callback.";
            const betaBlocked = /beta_trust_not_configured|canonical.{0,30}beta trust|EVECHAIN_BETA_GENESIS_COMMITMENT/i.test(rawDetail);
            const networkUnavailable =
              row.stage === "network_unavailable" ||
              /socket\.gaierror|eai_again|temporary failure in name resolution|name or service not known|could not resolve (?:host|proxy)|getaddrinfo failed/i.test(rawDetail + " " + String(row.message || ""));
            let detail = betaBlocked
              ? "The Core build completed, but Evechain's canonical Beta trust package is not configured. No untrusted network settings were used."
              : networkUnavailable
                ? "Kaggle's outbound DNS lookup failed and the runner stopped before Evechain could confirm node health. Status callbacks now use longer transient-network retries; a persistent Kaggle DNS outage must clear before the bootstrap can download its dependencies."
                : rawDetail.replace(/[\r\n\0]+/g, " ").slice(0, 500);

            // Claim one automatic recovery atomically. Rotate the callback token
            // before re-submitting so the refreshed notebook source reports to the
            // same deployment without accepting callbacks from its old runner.
            const retryCount = Number(row.retry_count || 0);
            if (networkUnavailable && !betaBlocked && retryCount < 1) {
              const callbackToken = [...crypto.getRandomValues(new Uint8Array(32))]
                .map(value => value.toString(16).padStart(2, "0")).join("");
              const callbackHash = [...new Uint8Array(await crypto.subtle.digest(
                "SHA-256", new TextEncoder().encode(callbackToken)
              ))].map(value => value.toString(16).padStart(2, "0")).join("");
              const retryAt = new Date().toISOString();
              const retryClaim = await env.DB.prepare(
                "UPDATE temporary_runtime_node_jobs SET retry_count=retry_count+1,status='running',stage='kaggle_dns_retry_1',message=?,updated_at=?,completed_at=NULL " +
                "WHERE job_id=? AND provider='kaggle' AND retry_count<1 AND status IN ('queued','running','ready','failed')"
              ).bind(
                "Kaggle reported a transient DNS failure. Eve is preparing one fresh run of the same private notebook.",
                retryAt, row.job_id
              ).run();
              if (Number(retryClaim.meta?.changes || 0) > 0) {
                try {
                  const suffix = String(row.job_id).replace(/-/g, "").slice(0, 16);
                  const source = buildNotebookSource(buildKaggleRunnerConfig(env, row.job_id, callbackToken));
                  const accepted = await runProviderSessionAction("kaggle", credential, "createNodeRunner", {
                    slug: row.resource_id,
                    title: "evechain-node-" + suffix,
                    source
                  });
                  await env.DB.prepare(
                    "UPDATE temporary_runtime_node_jobs SET message=?,process_id=?,bootstrap_token_hash=?,updated_at=? " +
                    "WHERE job_id=? AND provider='kaggle' AND status='running' AND retry_count=1"
                  ).bind(
                    "Eve automatically re-submitted the same private Kaggle notebook with the updated DNS recovery and callback logic. The new session is starting.",
                    accepted.operation || (accepted.versionNumber ? String(accepted.versionNumber) : null),
                    callbackHash,
                    new Date().toISOString(), row.job_id
                  ).run();
                  return;
                } catch (retryError) {
                  if (isKaggleBatchSlotBusy(retryError)) {
                    const activeSessions = Array.isArray(retryError?.activeSessions) ? retryError.activeSessions : [];
                    const message = activeSessions.length
                      ? "Kaggle's batch CPU session slot is occupied by " + activeSessions[0].title + " (" + activeSessions[0].status + "). Eve will check again automatically. Open the active notebook: " + activeSessions[0].url
                      : retryError.message + " Eve will check again after a short delay.";
                    await env.DB.prepare(
                      "UPDATE temporary_runtime_node_jobs SET status='blocked',stage='kaggle_compute_quota',message=?,updated_at=?,completed_at=NULL " +
                      "WHERE job_id=? AND provider='kaggle' AND status='running'"
                    ).bind(message.slice(0, 500), new Date().toISOString(), row.job_id).run();
                    return;
                  }
                  const retryMessage = retryError instanceof Error ? retryError.message : "Kaggle did not accept the automatic notebook restart.";
                  detail += " Automatic restart could not be started: " + retryMessage.replace(/[\r\n\0]+/g, " ").slice(0, 160);
                }
              } else {
                // Another concurrent status request already claimed this retry.
                return;
              }
            }
            const finalStatus = betaBlocked ? "blocked" : "failed";
            const finalStage = betaBlocked ? "beta_trust_not_configured" : networkUnavailable ? "network_unavailable" : "kaggle_session_ended";
            await env.DB.prepare(
              "UPDATE temporary_runtime_node_jobs SET status=?,stage=?,message=?,updated_at=?,completed_at=? WHERE job_id=? AND provider='kaggle' AND status IN ('queued','running','ready')"
            ).bind(finalStatus, finalStage, detail, now, now, row.job_id).run();
          }
        } catch (error) {
          // Keep the runner active and make a failed status refresh visible. A
          // transient Kaggle API/DNS failure must not turn into a false deploy failure.
          const detail = error instanceof Error ? error.message : "Kaggle session status could not be refreshed.";
          const transientNetwork = /socket\.gaierror|eai_again|temporary failure in name resolution|name or service not known|getaddrinfo failed|network is unreachable|timed? out/i.test(detail);
          const message = transientNetwork
            ? "Eve cannot reach Kaggle's session-status API because of a temporary DNS/network issue. The runner remains active and Eve will retry the status check automatically."
            : "Eve could not refresh this Kaggle session status: " + detail.replace(/[\r\n\0]+/g, " ").slice(0, 220) + ". Eve will retry automatically.";
          await env.DB.prepare(
            "UPDATE temporary_runtime_node_jobs SET stage='session_status_retrying',message=?,updated_at=? " +
            "WHERE job_id=? AND provider='kaggle' AND status IN ('queued','running','ready')"
          ).bind(message, new Date().toISOString(), row.job_id).run().catch(() => {});
        }
      }));
    }
    jobs = await listJobs(env.DB, account.id);
    return json({ job: presentJob(jobs[0] || null), jobs: jobs.map(presentJob) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kaggle node deployment status is unavailable.";
    return json({ error: message }, error.status || 503);
  }
}

export async function POST(request) {
  let env;
  let jobId = "";
  try {
    requireSameOrigin(request);
    const auth = await authorized(request, "kaggle-node-deploy", 4);
    env = auth.env;
    const length = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(length) && length > 4096) throw fail("The Kaggle deployment request is too large.", 413);
    const body = await request.json().catch(() => ({}));
    if (body.acknowledgeUsageBilling !== true) {
      throw fail("Confirm that Kaggle compute quotas and temporary notebook-session limits may apply before starting the node.", 400);
    }
    const requestKey = String(body.requestKey || "").trim();
    if (!/^[a-f0-9-]{36}$/i.test(requestKey)) {
      throw fail("A valid deployment request ID is required. Refresh the preflight and retry.", 400);
    }
    const repeatedRequest = await env.DB.prepare(
      "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
      "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' AND request_key=? LIMIT 1"
    ).bind(auth.account.id, requestKey).first();
    if (repeatedRequest) {
      return json({ accepted: true, reused: true, job: presentJob(repeatedRequest) }, 202);
    }

    const waitingQuotaJob = await env.DB.prepare(
      "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
      "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota' " +
      "ORDER BY created_at DESC LIMIT 1"
    ).bind(auth.account.id).first();
    if (waitingQuotaJob) {
      return json({
        accepted: true,
        reused: true,
        waitingForCompute: true,
        message: "Eve already has a Kaggle deployment waiting for the account's single batch CPU slot. This request has been attached to the existing waiting deployment; no duplicate notebook will be created.",
        job: presentJob(waitingQuotaJob)
      }, 202);
    }

    const provider = await inspectProvider("kaggle", auth.credential);
    const username = String(provider.account?.username || provider.account?.account || "").trim();
    if (!/^[a-z0-9_-]{2,100}$/i.test(username)) {
      throw fail("Kaggle verified the credentials but did not return a valid account username.", 502);
    }

    const deploymentId = crypto.randomUUID();
    jobId = deploymentId;
    const suffix = deploymentId.replace(/-/g, "").slice(0, 16);
    const notebookSlug = username + "/evechain-node-" + suffix;
    const notebookTitle = "evechain-node-" + suffix;
    const callbackToken = [...crypto.getRandomValues(new Uint8Array(32))]
      .map(value => value.toString(16).padStart(2, "0")).join("");
    const callbackHash = [...new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(callbackToken)
    ))].map(value => value.toString(16).padStart(2, "0")).join("");
    const now = new Date().toISOString();
    const config = buildKaggleRunnerConfig(env, deploymentId, callbackToken);
    const source = buildNotebookSource(config);
    const nowForInsert = new Date().toISOString();
    try {
      await env.DB.prepare(
        "INSERT INTO temporary_runtime_node_jobs " +
        "(job_id,account_id,provider,resource_id,request_key,status,stage,message,bootstrap_token_hash,created_at,updated_at) " +
        "VALUES (?,?,'kaggle',?,?,'queued','notebook_submitted',?,?,?,?)"
      ).bind(
        deploymentId, auth.account.id, notebookSlug, requestKey,
        "Evechain is preparing a new private Kaggle script notebook for the temporary node runner.",
        callbackHash, nowForInsert, nowForInsert
      ).run();
    } catch (insertError) {
      const concurrent = await env.DB.prepare(
        "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
        "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' AND request_key=? LIMIT 1"
      ).bind(auth.account.id, requestKey).first();
      if (concurrent) {
        return json({
          accepted: true,
          reused: true,
          job: presentJob(concurrent),
          message: "Another request already started a Kaggle node runner. Evechain reused that deployment; no second notebook was created."
        }, 202);
      }
      const existingQuota = await env.DB.prepare(
        "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
        "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' AND status='blocked' AND stage='kaggle_compute_quota' " +
        "ORDER BY created_at DESC LIMIT 1"
      ).bind(auth.account.id).first();
      if (existingQuota) {
        return json({
          accepted: true,
          reused: true,
          waitingForCompute: true,
          message: "Eve reused the existing Kaggle deployment waiting for the account's single batch CPU slot. No duplicate notebook was created.",
          job: presentJob(existingQuota)
        }, 202);
      }
      const existingRunner = await env.DB.prepare(
        "SELECT job_id,provider,resource_id,status,stage,message,process_id,created_at,updated_at,completed_at,retry_count,quota_retry_count " +
        "FROM temporary_runtime_node_jobs WHERE account_id=? AND provider='kaggle' AND status IN ('queued','running','ready') " +
        "ORDER BY created_at DESC LIMIT 1"
      ).bind(auth.account.id).first();
      if (existingRunner) {
        return json({
          accepted: true,
          reused: true,
          message: "Eve reused the account's existing Kaggle runner instead of submitting another CPU session.",
          job: presentJob(existingRunner)
        }, 202);
      }
      throw insertError;
    }

    const accepted = await runProviderSessionAction("kaggle", auth.credential, "createNodeRunner", {
      slug: notebookSlug,
      title: notebookTitle,
      source
    });
    await env.DB.prepare(
      "UPDATE temporary_runtime_node_jobs SET status='running',stage='notebook_submitted',message=?,process_id=?,updated_at=? WHERE job_id=? AND status='queued'"
    ).bind(
      "Kaggle accepted the private Evechain node runner and started its temporary notebook session. The runtime can operate for up to 12 hours; inbound public P2P is unavailable.",
      accepted.operation || (accepted.versionNumber ? String(accepted.versionNumber) : null),
      new Date().toISOString(), deploymentId
    ).run();

    const row = await getJob(env.DB, auth.account.id, deploymentId);
    return json({
      accepted: true,
      reused: false,
      provider: "kaggle",
      providerName: "Kaggle Compute",
      notebookUrl: accepted.notebookUrl,
      runtimeWarning: "This node runs inside a private Kaggle script notebook. Kaggle CPU/GPU notebook sessions are temporary (up to 12 hours), and Kaggle does not provide a public inbound P2P listener or public RPC endpoint. The node can attempt outbound peer connections only; use a public VPS for reliable peer reachability.",
      job: presentJob(row)
    }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kaggle could not start the temporary node runner.";
    if (env?.DB && jobId) {
      const now = new Date().toISOString();
      const quotaBusy = isKaggleBatchSlotBusy(error);
      await env.DB.prepare(
        "UPDATE temporary_runtime_node_jobs SET status=?,stage=?,message=?,updated_at=?,completed_at=? WHERE job_id=? AND status IN ('queued','running')"
      ).bind(
        quotaBusy ? "blocked" : "failed",
        quotaBusy ? "kaggle_compute_quota" : "launch_failed",
        message.slice(0, 500),
        now,
        quotaBusy ? null : now,
        jobId
      ).run().catch(() => {});
      if (quotaBusy) {
        const ownerRow = await env.DB.prepare(
          "SELECT account_id FROM temporary_runtime_node_jobs WHERE job_id=? AND provider='kaggle' LIMIT 1"
        ).bind(jobId).first().catch(() => null);
        const row = ownerRow?.account_id ? await getJob(env.DB, ownerRow.account_id, jobId) : null;
        return json({
          accepted: true,
          waitingForCompute: true,
          message: "Kaggle's only batch CPU session slot is occupied. Eve has queued this deployment and will retry automatically when capacity is released.",
          job: presentJob(row)
        }, 202);
      }
    }
    return json({ accepted: false, error: message }, error.status || 422);
  }
}
