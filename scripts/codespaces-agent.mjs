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

function log(message) {
  process.stdout.write("[Evechain Codespaces agent] " + message + "\n");
}

function validGitHubLogin(value) {
  return /^[A-Za-z0-9-]{1,39}$/.test(String(value || "").trim());
}

function resolveGitHubUser() {
  const candidates = [
    process.env.GITHUB_USER,
    process.env.GITHUB_USERNAME,
    process.env.GITHUB_LOGIN
  ];
  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (validGitHubLogin(value)) return value;
  }

  // Codespaces normally authenticates GitHub CLI automatically. Ask it only
  // for the public login name; never read or transmit its OAuth token.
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
    throw new Error("GitHub identity is not available yet. Evechain will retry without exiting the agent.");
  }
  const response = await fetch(API + "/api/providers/github-codespaces/agent", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify({ action, codespaceName, githubUser, ...payload }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Evechain could not verify the Codespaces agent.");
  return data;
}

async function update(jobId, status, stage, message) {
  return request("stage", { jobId, status, stage, message });
}

async function deploy(job) {
  log("Received deployment " + job.id + ". Starting the user-requested Core build.");
  const child = spawn("bash", [bootstrapScript, "deploy"], {
    cwd: sourceRoot + "/..",
    env: { ...process.env, EVECHAIN_CODESPACES_JOB_ID: job.id },
    stdio: "inherit"
  });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", value => resolve(value ?? 1));
  });
  if (code !== 0) {
    await update(job.id, "failed", "deployment_failed", "The Codespaces deployment command exited with code " + code + ". Review the Codespace terminal logs.");
    return;
  }
  log("Deployment command completed. Monitoring the real node process and peer health.");
}

async function readNodeStatus() {
  const dataDir = process.env.EVECHAIN_NODE_DATA_DIR ||
    path.join(process.env.HOME || "", ".local/share/evechain-node/data");
  const statePath = path.join(dataDir, "node", "operator-state.json");
  let state;
  try {
    state = JSON.parse(await fs.readFile(statePath, "utf8"));
  } catch {
    return null;
  }
  const manager = new NodeManager({ dataDir });
  manager.state = state;
  return manager.getStatus();
}

let lastMonitorSignature = "";
async function monitor(job) {
  const status = await readNodeStatus();
  if (!status || !status.provisioned) return;
  if (!status.running) {
    if (status.desiredRunning) {
      const signature = "restarting";
      if (signature !== lastMonitorSignature) {
        lastMonitorSignature = signature;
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
        job.id,
        "ready",
        "node_online_syncing",
        "The Evechain node process is running, Node API health checks respond, and " + peers +
        " peer connection(s) are active. This confirms the runtime and peer connectivity; it does not by itself prove full ledger synchronization or externally reachable inbound P2P. Review sync metrics and Codespaces port visibility in the Node Console."
      );
    }
    return;
  }

  const signature = "waiting:" + String(peersValue ?? "unknown") + ":" + String(healthy) + ":" + String(ready);
  if (signature !== lastMonitorSignature) {
    lastMonitorSignature = signature;
    const stage = !healthy
      ? "node_health_degraded"
      : !ready
        ? "node_starting"
        : "waiting_for_peers";
    const message = !healthy
      ? "The node process is running, but Core health reports an unhealthy storage or consistency check. Evechain will not mark this node ready."
      : !ready
        ? "The node process is running. Evechain is waiting for the Core readiness probe to pass."
        : "Core is healthy and ready, but no connected peers have been reported yet. Evechain is keeping the deployment in a starting state.";
    await update(job.id, "running", stage, message);
  }
}

async function main() {
  if (process.argv[2] === "update") {
    const [jobId, status, stage, ...message] = process.argv.slice(3);
    if (!jobId || !status || !stage) throw new Error("Usage: codespaces-agent.mjs update JOB_ID STATUS STAGE MESSAGE");
    await update(jobId, status, stage, message.join(" "));
    return;
  }

  if (!codespaceName || !/^[a-z0-9-]{6,80}$/i.test(codespaceName)) {
    throw new Error("CODESPACE_NAME is missing. This process must run inside a GitHub Codespace.");
  }
  if (process.argv[2] !== "poll") {
    log("Deployment agent process started. It will keep retrying GitHub identity and Evechain connectivity without requiring a terminal action.");
  }

  while (true) {
    try {
      if (!validGitHubLogin(githubUser)) {
        githubUser = resolveGitHubUser();
        if (!validGitHubLogin(githubUser)) {
          if (!identityWarningLogged) {
            identityWarningLogged = true;
            log("GitHub login is not available yet. The agent remains alive and will resolve it automatically.");
          }
          await sleep(10000);
          continue;
        }
        identityWarningLogged = false;
        log("GitHub identity resolved. Connecting this Codespace to the Evechain deployment queue.");
      }

      const result = await request("poll");
      if (result.agentVerified !== true) throw new Error("GitHub could not verify this Codespace identity.");
      if (result.job?.id) {
        if (result.job.monitor === true) await monitor(result.job);
        else await deploy(result.job);
      }
    } catch (error) {
      log((error instanceof Error ? error.message : "Agent check failed.") + " Retrying.");
      if (!validGitHubLogin(githubUser)) githubUser = "";
    }
    await sleep(10000);
  }
}

main().catch(error => {
  log(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
