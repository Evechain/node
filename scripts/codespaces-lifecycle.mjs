import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const action = String(process.argv[2] || "install");
if (!["install", "start"].includes(action)) {
  throw new Error("Usage: node scripts/codespaces-lifecycle.mjs [install|start]");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const api = String(process.env.EVECHAIN_CODESPACES_APP_URL || "https://node.evechain.org").replace(/\/$/, "");
const codespaceName = String(process.env.CODESPACE_NAME || "").trim();
const child = spawn("bash", [path.join(root, "scripts/bootstrap-codespaces-node.sh"), action], {
  cwd: root,
  env: process.env,
  stdio: ["inherit", "pipe", "pipe"]
});

let outputTail = "";
function forward(stream, chunk) {
  const value = chunk.toString();
  outputTail = (outputTail + value).slice(-8000);
  (stream === "stderr" ? process.stderr : process.stdout).write(value);
}
child.stdout?.on("data", chunk => forward("stdout", chunk));
child.stderr?.on("data", chunk => forward("stderr", chunk));

function sanitizeOutput(value, maximum = 8000) {
  return String(value || "")
    .replace(/\\u001B\\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/gh[pousr]_[A-Za-z0-9_]{16,}/g, "[redacted GitHub token]")
    .replace(/github_pat_[A-Za-z0-9_]{16,}/g, "[redacted GitHub token]")
    .replace(/Bearer\\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/\\b(?:dtn_|sk-|xox[baprs]-)[A-Za-z0-9_-]{8,}\\b/g, "[redacted secret]")
    .replace(/((?:EVECHAIN_|GITHUB_|GH_|DAYTONA_)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)[A-Z0-9_]*\\s*=\\s*)[^\\s,;]+/gi, "$1[redacted]")
    .replace(/([?&](?:token|key|secret|code)=)[^&\\s]+/gi, "$1[redacted]")
    .replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]/g, " ")
    .trim()
    .slice(-maximum);
}

function safeOutput() {
  return sanitizeOutput(outputTail, 8000)
    .split(/\\r?\\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-6)
    .join(" | ")
    .replace(/\\s+/g, " ")
    .slice(-300);
}

async function reportFailure(code, signal) {
  if (!codespaceName) {
    process.stderr.write("[Evechain] Could not report lifecycle failure because CODESPACE_NAME is unavailable.\n");
    return;
  }
  const diagnosticOutput = sanitizeOutput(outputTail, 8000);
  const tail = safeOutput();
  const message = [
    "Initial Codespaces " + action + " setup exited with " + (signal ? "signal " + signal : "code " + code) + ".",
    tail ? "Last output: " + tail : "No command output was captured."
  ].join(" ").slice(0, 450);

  // The request can race the Codespaces postCreate hook; retry a short-lived
  // 409 until Evechain has committed the deployment job.
  for (let attempt = 1; attempt <= 18; attempt += 1) {
    try {
      const response = await fetch(api + "/api/providers/github-codespaces/agent", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          action: "supervisor",
          codespaceName,
          state: "setup_failed",
          message,
          diagnosticOutput
        }),
        signal: AbortSignal.timeout(8000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.accepted === true) {
        process.stderr.write("[Evechain] The Codespaces setup failure was delivered to the deployment status.\n");
        return;
      }
      if (response.status !== 409 && response.status < 500) {
        process.stderr.write("[Evechain] Setup failure report was rejected: " + String(data.error || response.status).slice(0, 180) + "\n");
        return;
      }
    } catch (error) {
      process.stderr.write("[Evechain] Setup failure report attempt " + attempt + " failed: " +
        String(error?.message || error).slice(0, 120) + "\n");
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(5000, 1000 + attempt * 250)));
  }
  process.stderr.write("[Evechain] The setup failed, but its status could not be delivered to Evechain. Full output remains in the Codespaces lifecycle log.\n");
}

const exit = await new Promise(resolve => {
  child.once("error", error => {
    process.stderr.write("[Evechain] Could not start the Codespaces bootstrap: " + error.message + "\n");
    resolve({ code: 1, signal: null });
  });
  child.once("close", (code, signal) => resolve({ code: code ?? 1, signal }));
});

if (exit.code !== 0 || exit.signal) {
  await reportFailure(exit.code, exit.signal);
  process.exitCode = exit.code || 1;
}
