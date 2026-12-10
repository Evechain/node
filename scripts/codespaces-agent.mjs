import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeManager } from "../lib/node-manager.mjs";

const API = String(process.env.EVECHAIN_CODESPACES_APP_URL || "https://node.evechain.org").replace(/\/$/, "");
const codespaceName = String(process.env.CODESPACE_NAME || "").trim();
const sourceRoot = path.dirname(fileURLToPath(import.meta.url));
const bootstrapScript = path.join(sourceRoot, "bootstrap-codespaces-node.sh");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const MAX_DEPLOY_ATTEMPTS = 3;
const STAGE_TIMEOUTS = Object.freeze({
  preparing_runtime: 20 * 60_000,
  building_core: 90 * 60_000,
  exposing_network_ports: 5 * 60_000,
  verifying_beta_network: 30 * 60_000,
  node_starting: 30 * 60_000,
  waiting_for_peers: 60 * 60_000,
  node_health_degraded: 15 * 60_000,
  node_restarting: 15 * 60_000
});
const DEFAULT_STAGE_TIMEOUT_MS = 30 * 60_000;
const HEARTBEAT_INTERVAL_MS = 15_000;

function log(message) {
  process.stdout.write("[Evechain Codespaces agent] " + message + "\n");
}

function validGitHubLogin(value) {
  return /^[A-Za-z0-9-]{1,39}$/.test(String(value || "").trim());
}

function resolveGitHubUser() {
  for (const candidate of [process.env.GITHUB_USER, process.env.GITHUB_USERNAME, process.env.GITHUB_LOGIN]) {
    const login = String(candidate || "").trim();
    if (validGitHubLogin(login)) return login;
  }

  // Codespaces normally authenticates GitHub CLI automatically. Read only the
  // public login name; never export or transmit the CLI's OAuth credential.
  const result = spawnSync("gh", ["api", "user", "--jq", ".login"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 7000
  });
  const login = String(result.stdout || "").trim();
  return result.status === 0 && validGitHubLogin(login) ? login : "";
}

let githubUser = resolveGitHubUser();
let identityWarningLogged = false;

async function request(action, payload = {}) {
  if (!validGitHubLogin(githubUser)) {
    throw new Error("GitHub identity is not available yet. The deployment agent will keep retrying.");
  }
  const response = await fetch(API + "/api/providers/github-codespaces/agent", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action, codespaceName, githubUser, ...payload }),
    signal: AbortSignal.timeout(15_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Evechain could not verify the Codespaces agent.");
  return data;
}

async function update(jobId, status, stage, message) {
  return request("stage", { jobId, status, stage, message });
}

function timeoutFor(stage) {
  return STAGE_TIMEOUTS[stage] || DEFAULT_STAGE_TIMEOUT_MS;
}

function signalProcessTree(child, signal) {
  if (!child?.pid) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try { child.kill(signal); } catch {}
  }
}

async function stopChild(child, exitPromise) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  signalProcessTree(child, "SIGTERM");
  const exited = await Promise.race([
    exitPromise.then(() => true),
    sleep(8_000).then(() => false)
  ]);
  if (!exited) {
    signalProcessTree(child, "SIGKILL");
    await exitPromise;
  }
}

async function runDeploymentAttempt(job) {
  const child = spawn("bash", [bootstrapScript, "deploy"], {
    cwd: sourceRoot + "/..",
    env: { ...process.env, EVECHAIN_CODESPACES_JOB_ID: job.id },
    detached: process.platform !== "win32",
    stdio: "inherit"
  });
  const exitPromise = new Promise(resolve => {
    child.once("error", error => resolve({ code: 1, error }));
    child.once("exit", (code, signal) => resolve({ code: code ?? 1, signal }));
  });

  let stopped = false;
  let cancelled = false;
  let timedOut = false;
  let timeoutMessage = "";
  let stage = String(job.stage || "preparing_runtime");
  let stageStartedAt = Number(job.stageStartedAt || Date.now());

  const watcher = (async () => {
    while (!stopped) {
      await Promise.race([
        sleep(HEARTBEAT_INTERVAL_MS),
        exitPromise.then(() => { stopped = true; })
      ]);
      if (stopped) break;
      try {
        const result = await request("poll");
        const current = result.job;
        if (result.agentVerified !== true || !current || current.monitor !== true || current.status !== "running") {
          cancelled = true;
          log("Evechain reports that this deployment is no longer active. Stopping its local build process.");
          await stopChild(child, exitPromise);
          break;
        }
        stage = String(current.stage || stage);
        stageStartedAt = Number(current.stageStartedAt || stageStartedAt);
      } catch (error) {
        log("Deployment heartbeat failed: " + (error instanceof Error ? error.message : String(error)) + ". The local stage deadline remains active.");
      }
      const duration = timeoutFor(stage);
      if (Date.now() - stageStartedAt > duration) {
        timedOut = true;
        timeoutMessage = "Stage " + stage + " exceeded its " + Math.round(duration / 60_000) + "-minute time limit.";
        log(timeoutMessage + " Stopping this attempt before retrying.");
        await stopChild(child, exitPromise);
        break;
      }
    }
  })();

  const exit = await exitPromise;
  stopped = true;
  await watcher;
  return { ...exit, cancelled, timedOut, timeoutMessage };
}

async function deploy(job) {
  let attempt = Math.max(1, Number(job.deployAttempts || 1));
  while (attempt <= MAX_DEPLOY_ATTEMPTS) {
    log("Deployment " + job.id + " is on attempt " + attempt + " of " + MAX_DEPLOY_ATTEMPTS + ".");
    const result = await runDeploymentAttempt({ ...job, deployAttempts: attempt });
    if (result.cancelled) return;
    if (result.code === 0 && !result.timedOut) {
      log("Deployment command completed. Monitoring the real node process and peer health.");
      return;
    }

    const reason = result.timedOut
      ? result.timeoutMessage
      : result.error?.message || "The deployment command exited with code " + result.code + ".";
    if (attempt >= MAX_DEPLOY_ATTEMPTS) {
      await update(
        job.id, "failed", result.timedOut ? "deployment_timeout" : "deployment_attempts_exhausted",
        "Evechain stopped after " + MAX_DEPLOY_ATTEMPTS + " deployment attempts. Last failure: " + reason +
          " Check the Node Console deployment logs before starting a new request."
      ).catch(error => log("Could not save final failure: " + error.message));
      return;
    }

    const delay = attempt === 1 ? 5_000 : 15_000;
    log("Attempt " + attempt + " failed: " + reason + " Retrying in " + Math.round(delay / 1000) + " seconds.");
    try {
      const saved = await update(
        job.id, "running", "deployment_retry_wait",
        "Deployment attempt " + attempt + " did not complete: " + reason +
          " Evechain will retry automatically in " + Math.round(delay / 1000) + " seconds."
      );
      attempt = Math.max(attempt + 1, Number(saved.deployAttempts || 0));
    } catch (error) {
      attempt += 1;
      log("Retry state could not be synchronized: " + (error instanceof Error ? error.message : String(error)));
    }
    await sleep(delay);
  }
}

async function readNodeStatus() {
  const dataDir = process.env.EVECHAIN_NODE_DATA_DIR ||
    path.join(process.env.HOME || "", ".local/share/evechain-node/data");
  const statePath = path.join(dataDir, "node", "operator-state.json");
  let state;
  try { state = JSON.parse(await fs.readFile(statePath, "utf8")); }
  catch { return null; }
  const manager = new NodeManager({ dataDir });
  manager.state = state;
  return manager.getStatus();
}

let lastMonitorSignature = "";
async function monitor(job) {
  const stage = String(job.stage || "");
  const stageStartedAt = Number(job.stageStartedAt || Date.now());
  const timeout = timeoutFor(stage);
  if (stage && Date.now() - stageStartedAt > timeout) {
    await update(
      job.id, "failed", "node_startup_timeout",
      "The node remained in " + stage + " beyond Evechain's " +
        Math.round(timeout / 60_000) + "-minute readiness limit. The node is not reported as ready."
    );
    return;
  }

  const status = await readNodeStatus();
  if (!status || !status.provisioned) return;
  if (!status.running) {
    if (status.desiredRunning) {
      if (lastMonitorSignature !== "restarting") {
        lastMonitorSignature = "restarting";
        await update(job.id, "running", "node_restarting", "The saved node is not currently running. Evechain is waiting for the Codespace watchdog and Node Manager to restore it.");
      }
    } else {
      await update(job.id, "failed", "node_stopped", "The Node Manager reports that the node is not running and has no restart request. Open the Node Console logs before retrying.");
    }
    return;
  }

  const peersValue = status.health?.connected_peers ?? status.network?.connected_peers ??
    status.network?.peer_count ?? status.health?.peer_count;
  const peers = Number(peersValue || 0);
  const healthy = status.health?.healthy === true;
  const ready = status.health?.ready === true;
  if (healthy && ready && Number.isFinite(peers) && peers > 0) {
    const signature = "ready:" + peers;
    if (signature !== lastMonitorSignature) {
      lastMonitorSignature = signature;
      await update(
        job.id, "ready", "node_online_syncing",
        "The Evechain node process is running, Node API health checks respond, and " + peers +
        " peer connection(s) are active. This confirms the runtime and peer connectivity; it does not by itself prove full ledger synchronization or externally reachable inbound P2P. Review sync metrics and Codespaces port visibility in the Node Console."
      );
    }
    return;
  }

  const signature = "waiting:" + String(peersValue ?? "unknown") + ":" + String(healthy) + ":" + String(ready);
  if (signature !== lastMonitorSignature) {
    lastMonitorSignature = signature;
    const nextStage = !healthy ? "node_health_degraded" : !ready ? "node_starting" : "waiting_for_peers";
    const message = !healthy
      ? "The node process is running, but Core health reports an unhealthy storage or consistency check. Evechain will not mark this node ready."
      : !ready
        ? "The node process is running. Evechain is waiting for the Core readiness probe to pass."
        : "Core is healthy and ready, but no connected peers have been reported yet. Evechain is keeping the deployment in a starting state.";
    await update(job.id, "running", nextStage, message);
  }
}

async function main() {
  if (process.argv[2] === "update") {
    const [jobId, status, stage, ...message] = process.argv.slice(3);
    if (!jobId || !status || !stage) throw new Error("Usage: codespaces-agent.mjs update JOB_ID STATUS STAGE MESSAGE");
    await update(jobId, status, stage, message.join(" "));
    return;
  }
  if (!codespaceName || !/^[a-z0-9-]{6,80}$/i.test(codespaceName))
    throw new Error("CODESPACE_NAME is missing. This process must run inside a GitHub Codespace.");
  if (process.argv[2] !== "poll") log("Deployment agent started. Resolving GitHub identity and waiting for Evechain requests.");

  let pollFailures = 0;
  while (true) {
    try {
      if (!validGitHubLogin(githubUser)) {
        githubUser = resolveGitHubUser();
        if (!validGitHubLogin(githubUser)) {
          if (!identityWarningLogged) {
            identityWarningLogged = true;
            log("GitHub login is not available yet. The agent remains running and will retry automatically.");
          }
          await sleep(10000);
          continue;
        }
        identityWarningLogged = false;
        log("GitHub identity resolved. Connecting to Evechain.");
      }

      const result = await request("poll");
      if (result.agentVerified !== true) throw new Error("GitHub could not verify this Codespace identity.");
      pollFailures = 0;
      if (result.job?.id) {
        if (result.job.monitor === true) await monitor(result.job);
        else await deploy(result.job);
      }
      await sleep(10_000);
    } catch (error) {
      pollFailures += 1;
      const delay = Math.min(60_000, 2_000 * (2 ** Math.min(pollFailures - 1, 5))) + Math.floor(Math.random() * 500);
      log((error instanceof Error ? error.message : "Agent check failed.") +
        " Retrying in " + Math.ceil(delay / 1000) + " seconds.");
      await sleep(delay);
    }
  }
}

main().catch(error => {
  log(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
