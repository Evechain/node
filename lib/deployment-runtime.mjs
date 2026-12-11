import { listProviders } from "./cloud-providers.mjs";

const TRUSTED_BETA_CORE_COMMIT = "8ecbb32628cb4b69abbff043da7a252e528210e5";
const TRUSTED_BETA_NODE_AGENT_COMMIT = "10534eb4b2072b9443c070ffd269b3c88b6da921";
const TRUSTED_BETA_NETWORK_ID = "evechain-beta-1";
const TRUSTED_BETA_GENESIS_COMMITMENT = "9fbca912d3d2447df92d852f49e67a6c00bf1eeb58531b4213c1388fc027d3e2";
const TRUSTED_BETA_GENESIS_URL = "https://raw.githubusercontent.com/Evechain/core/9f61d2e5f9640f207b71b607a4d6e53dd8ccb277/networks/beta/genesis.json";
const TRUSTED_BETA_GENESIS_ARTIFACT_COMMIT = "9f61d2e5f9640f207b71b607a4d6e53dd8ccb277";

function safeHttpsArtifactUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || !host || url.username || url.password || url.hash) return false;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".example") ||
        host.endsWith(".invalid")) return false;
    // Artifact locations are administrator-pinned public DNS names, never literal IPs.
    if (host.startsWith("[") || host.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
    return true;
  } catch { return false; }
}

export function betaBootstrapConfiguration(env = {}) {
  return {
    networkId: String(env.EVECHAIN_BETA_NETWORK_ID || TRUSTED_BETA_NETWORK_ID).trim(),
    genesisUrl: String(env.EVECHAIN_BETA_GENESIS_URL || TRUSTED_BETA_GENESIS_URL).trim(),
    genesisCommitment: String(env.EVECHAIN_BETA_GENESIS_COMMITMENT || TRUSTED_BETA_GENESIS_COMMITMENT).trim().toLowerCase(),
    manifestUrl: String(env.EVECHAIN_BETA_MANIFEST_URL || "").trim(),
    manifestHash: String(env.EVECHAIN_BETA_MANIFEST_HASH || "").trim().toLowerCase(),
    manifestSequence: String(env.EVECHAIN_BETA_MANIFEST_SEQUENCE || "").trim(),
    coreCommit: String(env.EVECHAIN_CORE_COMMIT || TRUSTED_BETA_CORE_COMMIT).trim().toLowerCase(),
    nodeAgentCommit: String(env.EVECHAIN_NODE_AGENT_COMMIT || TRUSTED_BETA_NODE_AGENT_COMMIT).trim().toLowerCase()
  };
}

export function betaBootstrapStatus(env) {
  const beta = betaBootstrapConfiguration(env);
  const networkId = beta.networkId;
  const genesisCommitment = beta.genesisCommitment;
  const manifestHash = beta.manifestHash;
  const manifestSequence = Number(beta.manifestSequence);
  const coreCommit = beta.coreCommit;
  const nodeAgentCommit = beta.nodeAgentCommit;

  const checks = [
    {
      key: "EVECHAIN_BETA_NETWORK_ID",
      label: "Canonical Beta network ID",
      configured: networkId === TRUSTED_BETA_NETWORK_ID
    },
    {
      key: "EVECHAIN_BETA_GENESIS_URL",
      label: "Canonical genesis HTTPS URL",
      configured: safeHttpsArtifactUrl(beta.genesisUrl)
    },
    {
      key: "EVECHAIN_BETA_GENESIS_COMMITMENT",
      label: "Independent genesis BLAKE3 commitment",
      configured: genesisCommitment === TRUSTED_BETA_GENESIS_COMMITMENT
    },
    {
      key: "EVECHAIN_BETA_MANIFEST_URL",
      label: "Quorum-signed manifest HTTPS URL",
      configured: safeHttpsArtifactUrl(beta.manifestUrl)
    },
    {
      key: "EVECHAIN_BETA_MANIFEST_HASH",
      label: "Independently pinned manifest BLAKE3 hash",
      configured: /^[a-f0-9]{64}$/.test(manifestHash)
    },
    {
      key: "EVECHAIN_BETA_MANIFEST_SEQUENCE",
      label: "Approved manifest sequence",
      configured: Number.isSafeInteger(manifestSequence) && manifestSequence > 0
    },
    {
      key: "EVECHAIN_CORE_COMMIT",
      label: "Trusted Core release pin",
      configured: /^[a-f0-9]{40}$/.test(coreCommit) && coreCommit === TRUSTED_BETA_CORE_COMMIT
    },
    {
      key: "EVECHAIN_NODE_AGENT_COMMIT",
      label: "Trusted Node Agent release pin",
      configured: /^[a-f0-9]{40}$/.test(nodeAgentCommit) && nodeAgentCommit === TRUSTED_BETA_NODE_AGENT_COMMIT
    }
  ];
  const missing = checks.filter(check => !check.configured).map(check => check.key);
  return { ready: missing.length === 0, checks, missing };
}

export function betaBootstrapReady(env) {
  return betaBootstrapStatus(env).ready;
}

export async function databaseReady(db) {
  if (!db) return false;
  try {
    const result = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('deployments','deployment_events','deployment_rate_limits','evechain_accounts','evechain_account_sessions','evechain_provider_connections')").all();
    const names = new Set((result.results || []).map(row => row.name));
    return ["deployments","deployment_events","deployment_rate_limits","evechain_accounts","evechain_account_sessions","evechain_provider_connections"].every(name => names.has(name));
  } catch {
    return false;
  }
}

export async function deploymentCapabilities(env) {
  const [dbReady, betaStatus] = await Promise.all([
    databaseReady(env.DB),
    Promise.resolve(betaBootstrapStatus(env))
  ]);
  const betaReady = betaStatus.ready;
  const providers = listProviders().map(provider => ({
    ...provider,
    accountInspection: true,
    serverProvisioning: provider.serverProvisioning === true
  }));
  const availableVmProviders = providers.filter(provider => provider.serverProvisioning).map(provider => provider.id);
  const vmProvisioningEnabled = dbReady && availableVmProviders.length > 0;
  const nodeActivationEnabled = vmProvisioningEnabled && betaReady;
  const reason = !dbReady
    ? "The production deployment database is not ready. Server creation is disabled."
    : !vmProvisioningEnabled
      ? "No provider with a real VM create, inspect and delete adapter is available."
      : !betaReady
        ? "Beta activation is fail-closed. Missing or invalid trusted inputs: " + betaStatus.missing.join(", ") + ". These must come from the independent signer launch ceremony; local-lab artifacts and unsigned peer lists are not accepted."
        : "VM provisioning and the pinned Beta trust package are configured.";
  return {
    mode: "cloud-provisioning",
    checkedAt: new Date().toISOString(),
    ready: nodeActivationEnabled,
    databaseReady: dbReady,
    betaGenesis: {
      published: true,
      networkId: TRUSTED_BETA_NETWORK_ID,
      genesisCommitment: TRUSTED_BETA_GENESIS_COMMITMENT,
      artifactCommit: TRUSTED_BETA_GENESIS_ARTIFACT_COMMIT,
      genesisUrl: TRUSTED_BETA_GENESIS_URL,
      verificationUrl: "https://github.com/Evechain/core/blob/9f61d2e5f9640f207b71b607a4d6e53dd8ccb277/networks/beta/genesis-verification.json",
      ceremonyUrl: "https://github.com/Evechain/core/blob/9f61d2e5f9640f207b71b607a4d6e53dd8ccb277/networks/beta/genesis-ceremony.json",
      workflowUrl: "https://github.com/Evechain/core/actions/runs/48690642727"
    },
    betaBootstrapReady: betaReady,
    betaBootstrapChecks: betaStatus.checks,
    missingBetaTrustInputs: betaStatus.missing,
    provisioningEnabled: vmProvisioningEnabled,
    nodeActivationEnabled,
    availableVmProviders,
    providers,
    code: !dbReady
      ? "DEPLOYMENT_DATABASE_NOT_READY"
      : !vmProvisioningEnabled
        ? "VM_PROVISIONING_NOT_AVAILABLE"
        : !betaReady
          ? "BETA_BOOTSTRAP_NOT_CONFIGURED"
          : "PROVISIONING_READY",
    reason
  };
}

export async function enforceRateLimit(request, db, scope, maximum = 8) {
  if (!db) throw new Error("The deployment rate-limit database is unavailable.");
  const address = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope + ":" + address));
  const key = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,"0")).join("");
  const now = Date.now();
  const row = await db.prepare("SELECT window_started_at, request_count FROM deployment_rate_limits WHERE key_hash = ?").bind(key).first();
  if (!row || now - row.window_started_at >= 60000) {
    await db.prepare("INSERT INTO deployment_rate_limits (key_hash, window_started_at, request_count) VALUES (?, ?, 1) ON CONFLICT(key_hash) DO UPDATE SET window_started_at=excluded.window_started_at, request_count=1").bind(key,now).run();
    return;
  }
  if (row.request_count >= maximum) throw new Error("Too many requests. Wait one minute and try again.");
  await db.prepare("UPDATE deployment_rate_limits SET request_count = request_count + 1 WHERE key_hash = ?").bind(key).run();
}
