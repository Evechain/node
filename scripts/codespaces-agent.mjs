import { execFile } from "node:child_process";
import { spawn } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);
const API = String(process.env.EVECHAIN_CODESPACES_APP_URL || "https://node.evechain.org").replace(/\/$/, "");
const codespaceName = String(process.env.CODESPACE_NAME || "").trim();
const sourceRoot = path.dirname(fileURLToPath(import.meta.url));
const bootstrapScript = path.join(sourceRoot, "bootstrap-codespaces-node.sh");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function log(message) {
  process.stdout.write("[Evechain Codespaces agent] " + message + "\n");
}

async function githubToken() {
  const envToken = String(process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  if (envToken) return envToken;
  const { stdout } = await exec("gh", ["auth", "token"], { timeout: 10000, maxBuffer: 32768 });
  return stdout.trim();
}

async function request(action, payload = {}) {
  const token = await githubToken();
  const response = await fetch(API + "/api/providers/github-codespaces/agent", {
    method: "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify({ action, codespaceName, ...payload }),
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
  log("Deployment command completed. The final state was reported by the bootstrap script.");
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
    log("Waiting for Deploy node requests from Evechain. Nothing is built until the user starts a deployment.");
  }

  while (true) {
    try {
      const result = await request("poll");
      if (result.agentVerified !== true) throw new Error("GitHub could not verify this Codespace identity.");
      if (result.job?.id) {
        await deploy(result.job);
      }
    } catch (error) {
      log((error instanceof Error ? error.message : "Agent check failed.") + " Retrying.");
    }
    await sleep(10000);
  }
}

main().catch(error => {
  log(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
