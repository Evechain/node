import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = path => fs.readFile(new URL(path, root), "utf8");
const devcontainer = JSON.parse(await read(".devcontainer/devcontainer.json"));
const bootstrap = await read("scripts/bootstrap-codespaces-node.sh");
const supervisor = await read("scripts/start-codespaces-agent-supervisor.sh");
const deploymentAgent = await read("scripts/codespaces-agent.mjs");
const deployRoute = await read("app/api/providers/github-codespaces/deploy/route.js");
const agentRoute = await read("app/api/providers/github-codespaces/agent/route.js");
const migration = await read("migrations/0011_codespaces_node_jobs.sql");
const recoveryMigration = await read("migrations/0012_codespaces_agent_recovery.sql");
const backgroundMigration = await read("migrations/0013_codespaces_recovery_heartbeat.sql");
const retryTimeoutMigration = await read("migrations/0014_codespaces_retry_timeouts.sql");
const recoveryModule = await read("lib/codespaces-recovery.mjs");
const githubCodespaces = await read("lib/github-codespaces.mjs");
const manager = await read("app/components/github-codespaces-manager.tsx");
const customWorker = await read("custom-worker.mjs");
const wrangler = JSON.parse(await read("wrangler.jsonc"));

test("Codespaces installs only the Evechain runtime controller before the user deploys", () => {
  assert.match(devcontainer.image, /javascript-node:1-22/);
  assert.deepEqual(devcontainer.forwardPorts, [8787, 8080, 9000]);
  assert.match(devcontainer.postCreateCommand, /bootstrap-codespaces-node\.sh install/);
  assert.match(devcontainer.postCreateCommand, /\|\| echo/);
  assert.match(devcontainer.postStartCommand, /bootstrap-codespaces-node\.sh start/);
  assert.match(devcontainer.postStartCommand, /\|\| echo/);
  assert.match(devcontainer.postAttachCommand, /bootstrap-codespaces-node\.sh start/);
  assert.match(devcontainer.postAttachCommand, /\|\| echo/);
  assert.match(devcontainer.postCreateCommand, /git pull --ff-only origin main/);
  assert.match(devcontainer.postStartCommand, /git pull --ff-only origin main/);
  assert.match(devcontainer.postAttachCommand, /git pull --ff-only origin main/);
  assert.match(bootstrap, /deployment_agent_alive\(\)/);
  assert.match(bootstrap, /watchdog_alive\(\)/);
  assert.match(bootstrap, /Deployment agent is not running\. Restarting it automatically/);
  assert.match(bootstrap, /Deployment agent exited during startup/);

  const installCase = bootstrap.split("case \"$ACTION\" in")[1].split("  start)")[0];
  assert.match(installCase, /start_agent \\|\\| log "Node Agent is unavailable/);
  assert.match(bootstrap, /Node Agent did not pass its health check\. Continuing with the independent Codespaces deployment agent\./);

  assert.match(installCase, /start_watchdog/);
  assert.match(installCase, /start_deployment_agent/);
  assert.match(installCase, /prepare_agent_runtime/);
  assert.doesNotMatch(installCase, /install_tools|build_core|bootstrap-beta-node\.mjs/,
    "the Dev Container lifecycle must not compile Core or create a node before explicit deployment");
  assert.match(bootstrap, /deploy\)/);
  assert.match(bootstrap, /build_core/);
  assert.match(bootstrap, /bootstrap-beta-node\.mjs/);
  assert.match(bootstrap, /remove_used_setup_token/);
  const cleanup = bootstrap.split("remove_used_setup_token() {")[1].split("\n}")[0];
  assert.doesNotMatch(cleanup, /kill|restart/i,
    "removing the one-time setup token must not interrupt a new administrator session");
});

test("the outbound agent receives jobs from Evechain without forwarding the stored GitHub OAuth token", () => {
  assert.match(deploymentAgent, /\/api\/providers\/github-codespaces\/agent/);
  assert.match(deploymentAgent, /CODESPACE_NAME/);
  assert.match(deploymentAgent, /request\("poll"\)/);
  assert.match(deploymentAgent, /waiting for Evechain runtime configuration/);
  assert.match(deploymentAgent, /agentEnvPath/);
  assert.ok(bootstrap.includes("    start_deployment_agent || true\n    resolve_source"));
  assert.ok(bootstrap.includes("$SCRIPT_DIR/codespaces-agent.mjs"));
  assert.ok(bootstrap.includes("start_agent || log \"The local Node Agent is still recovering"));
  assert.match(deploymentAgent, /bootstrap-codespaces-node\.sh/);
  assert.match(deploymentAgent, /NodeManager/);
  assert.match(deploymentAgent, /connected_peers/);
  assert.match(deploymentAgent, /job\.monitor === true/);
  assert.match(deploymentAgent, /MAX_DEPLOY_ATTEMPTS = 3/);
  assert.match(deploymentAgent, /STAGE_TIMEOUTS/);
  assert.match(deploymentAgent, /deployment_retry_wait/);
  assert.match(deploymentAgent, /AbortSignal\.timeout\(75_000\)/);
  assert.match(deploymentAgent, /process\.kill\(-child\.pid/);
  assert.match(agentRoute, /stage_started_at/);
  assert.match(agentRoute, /deploy_attempts=deploy_attempts\+1/);
  assert.match(recoveryModule, /agent_reconnect_retry/);
  assert.match(recoveryModule, /agent_last_seen_at>0/);
  assert.match(retryTimeoutMigration, /stage_started_at/);
  assert.match(retryTimeoutMigration, /deploy_attempts/);
  assert.match(bootstrap, /core_build_failed_retryable/);
  assert.doesNotMatch(deploymentAgent, /gh auth token|GITHUB_TOKEN|GH_TOKEN|GITHUB_USER|githubUser/);
  assert.doesNotMatch(agentRoute, /body\.githubUser|githubUser/);
  assert.match(agentRoute, /validateGitHubCodespacesToken\(savedToken\)/);
  assert.match(agentRoute, /getGitHubCodespace\(savedToken, codespaceName\)/);
  assert.match(agentRoute, /row\.github_user_id/);
  assert.match(deployRoute, /getGitHubCodespace/);
  assert.match(deployRoute, /Evechain\/node/);
  assert.match(deployRoute, /status IN \('queued','running','ready'\)/);
  assert.match(agentRoute, /verifyLinkedCodespace/);
  assert.match(agentRoute, /monitor: true/);
  assert.match(agentRoute, /agent_last_seen_at/);
  assert.match(agentRoute, /queue_expired/);
  assert.match(deployRoute, /actOnGitHubCodespace/);
  assert.match(deployRoute, /startCodespaceIfStopped/);
  assert.match(deployRoute, /recoverQueuedCodespaceAgent/);
  assert.match(recoveryModule, /AGENT_WAKE_LIMIT/);
  assert.match(recoveryModule, /"provisioning"/);
  assert.match(deployRoute, /"provisioning"/);
  assert.match(recoveryMigration, /agent_last_seen_at/);
  assert.match(recoveryMigration, /wake_attempts/);
  assert.match(recoveryMigration, /last_wake_at/);
  assert.match(recoveryModule, /recoverQueuedCodespaces/);
  assert.match(recoveryModule, /evechain_background_task_runs/);
  assert.match(backgroundMigration, /evechain_background_task_runs/);
  assert.match(recoveryModule, /getProviderConnectionCredential/);
  assert.match(recoveryModule, /createGitHubCodespace/);
  assert.match(recoveryModule, /Evechain recovery/);
  assert.match(recoveryModule, /replacementKey = String\(row\.codespace_name/);
  assert.match(recoveryModule, /replacing_codespace/);
  assert.match(githubCodespaces, /request\.displayName/);
  assert.match(manager, /data\.job\.codespaceName !== job\.codespaceName/);
  assert.match(manager, /agent_replacement_failed/);
  assert.match(customWorker, /async scheduled/);
  assert.match(customWorker, /recoverQueuedCodespaces/);
  assert.equal(wrangler.main, "custom-worker.mjs");
  assert.deepEqual(wrangler.triggers.crons, ["* * * * *"]);
});

test("only one active Codespaces deployment is allowed per account", () => {
  assert.match(migration, /WHERE status IN \('queued','running'\)/);
  assert.match(migration, /one_per_account/);
  assert.match(migration, /one_per_codespace/);
});

test("Codespaces node bootstrap never invents shared Beta trust material", () => {
  assert.match(bootstrap, /beta_trust_not_configured/);
  assert.match(bootstrap, /EVECHAIN_BETA_NETWORK_ID/);
  assert.match(bootstrap, /EVECHAIN_BETA_GENESIS_COMMITMENT/);
  assert.match(bootstrap, /EVECHAIN_BETA_BOOTSTRAP_PEERS_FILE/);
});
