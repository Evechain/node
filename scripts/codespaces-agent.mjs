import { spawn } from "node:child_process";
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

async function request(action, payload = {}) {
  const response = await fetch(API + "/api/providers/github-codespaces/agent", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action, codespaceName, ...payload }),
    signal: AbortSignal.timeout(75_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Evechain could not verify the Codespaces agent.");
  return data;
}

async function update(jobId, status, stage, message, diagnosticOutput = "") {
  const details = diagnosticOutput
    ? { diagnosticOutput: sanitizeDiagnosticOutput(diagnosticOutput) }
    : {};
  return request("stage", { jobId, status, stage, message, ...details });
}

function timeoutFor(stage) {
  return STAGE_TIMEOUTS[stage] || DEFAULT_STAGE_TIMEOUT_MS;
}

function sanitizeDiagnosticOutput(value, maximum = 10000) {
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

function summarizeOutput(value) {
  return sanitizeDiagnosticOutput(value, 12000)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-8)
    .join(" | ")
    .replace(/\s+/g, " ")
    .slice(-600);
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
  const beta = job.betaBootstrapConfig && typeof job.betaBootstrapConfig === "object"
    ? job.betaBootstrapConfig
    : {};
  const child = spawn("bash", [bootstrapScript, "deploy"], {
    cwd: sourceRoot + "/..",
    env: {
      ...process.env,
      EVECHAIN_BETA_CONFIG_FROM_CONTROL_PLANE: "1",
      EVECHAIN_CORE_COMMIT: String(beta.coreCommit || ""),
      EVECHAIN_NODE_AGENT_COMMIT: String(beta.nodeAgentCommit || ""),
      EVECHAIN_BETA_NETWORK_ID: String(beta.networkId || ""),
      EVECHAIN_BETA_GENESIS_URL: String(beta.genesisUrl || ""),
      EVECHAIN_BETA_GENESIS_COMMITMENT: String(beta.genesisCommitment || ""),
      EVECHAIN_BETA_MANIFEST_URL: String(beta.manifestUrl || ""),
      EVECHAIN_BETA_MANIFEST_HASH: String(beta.manifestHash || ""),
      EVECHAIN_BETA_MANIFEST_SEQUENCE: String(beta.manifestSequence || ""),
      EVECHAIN_CODESPACES_JOB_ID: job.id
    },
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"]
  });
  let outputTail = "";
  const capture = (stream, chunk) => {
    const value = chunk.toString();
    const streamLabel = stream === "stderr" ? "[stderr]" : "[stdout]";
    outputTail = (outputTail + "\n" + streamLabel + "\n" + value).slice(-14_000);
    (stream === "stderr" ? process.stderr : process.stdout).write(value);
  };
  child.stdout?.on("data", chunk => capture("stdout", chunk));
  child.stderr?.on("data", chunk => capture("stderr", chunk));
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
  let lastDiagnosticOutput = "";

  const watcher = (async () => {
    while (!stopped) {
      await Promise.race([
        sleep(HEARTBEAT_INTERVAL_MS),
        exitPromise.then(() => { stopped = true; })
      ]);
      if (stopped) break;
      try {
        const diagnosticOutput = sanitizeDiagnosticOutput(outputTail, 4000);
        const pollPayload = { execution: true };
        if (diagnosticOutput && diagnosticOutput !== lastDiagnosticOutput) {
          pollPayload.diagnosticOutput = diagnosticOutput;
        }
        const result = await request("poll", pollPayload);
        if (pollPayload.diagnosticOutput) lastDiagnosticOutput = diagnosticOutput;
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
  return { ...exit, cancelled, timedOut, timeoutMessage, output: outputTail };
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

    const baseReason = result.timedOut
      ? result.timeoutMessage
      : result.error?.message || "The deployment command exited with code " + result.code + ".";
    const diagnostic = summarizeOutput(result.output);
    const reason = (diagnostic
      ? baseReason.slice(0, 170) + " Last Codespaces output: " + diagnostic
      : baseReason).slice(0, 460);
    if (attempt >= MAX_DEPLOY_ATTEMPTS) {
      await update(
        job.id, "failed", result.timedOut ? "deployment_timeout" : "deployment_attempts_exhausted",
        "Evechain stopped after " + MAX_DEPLOY_ATTEMPTS + " deployment attempts. Last failure: " + reason,
        result.output
      ).catch(error => log("Could not save final failure and terminal diagnostics: " + error.message));
      return;
    }

    const delay = attempt === 1 ? 5_000 : 15_000;
    log("Attempt " + attempt + " failed: " + reason + " Retrying in " + Math.round(delay / 1000) + " seconds.");
    try {
      const saved = await update(
        job.id, "running", "deployment_retry_wait",
        "Deployment attempt " + attempt + " did not complete: " + reason +
          " Evechain will retry automatically in " + Math.round(delay / 1000) + " seconds.",
        result.output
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
  if (process.argv[2] !== "poll") log("Deployment agent started. Evechain verifies Codespace ownership using the connected account's OAuth grant.");

  let pollFailures = 0;
  let setupWarningLogged = false;
  const agentEnvPath = path.join(process.env.HOME || "", ".config/evechain-node/agent.env");
  while (true) {
    try {
      // The process is launched before first-run setup so agent startup cannot
      // be lost behind a dashboard health failure. It must not claim work until
      // trusted local runtime configuration has been written.
      try {
        await fs.access(agentEnvPath);
        setupWarningLogged = false;
      } catch {
        if (!setupWarningLogged) {
          setupWarningLogged = true;
          log("Agent process is alive and waiting for Evechain runtime configuration. It will begin polling automatically when setup completes.");
        }
        await sleep(5000);
        continue;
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
