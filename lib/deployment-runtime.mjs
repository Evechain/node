import { listProviders } from "./cloud-providers.mjs";

function validPeers(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  let peers;
  try { peers = JSON.parse(value); } catch { peers = value.split(/[;,]/).map(x => x.trim()).filter(Boolean); }
  return Array.isArray(peers) && peers.length >= 2 &&
    peers.every(x => typeof x === "string" && x.startsWith("/") && x.includes("/p2p/")) &&
    new Set(peers).size >= 2;
}

export function betaBootstrapReady(env) {
  const networkId = String(env.EVECHAIN_BETA_NETWORK_ID || "");
  return Boolean(
    networkId && !/sandbox|local|lab/i.test(networkId) &&
    env.EVECHAIN_BETA_GENESIS_URL &&
    /^[a-f0-9]{64}$/i.test(env.EVECHAIN_BETA_GENESIS_COMMITMENT || "") &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_CORE_COMMIT || "") &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_NODE_AGENT_COMMIT || "") &&
    validPeers(env.EVECHAIN_BETA_BOOTSTRAP_PEERS)
  );
}

export async function databaseReady(db) {
  if (!db) return false;
  try {
    const result = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('deployments','deployment_events','deployment_rate_limits','evechain_accounts','evechain_account_sessions')").all();
    const names = new Set((result.results || []).map(row => row.name));
    return ["deployments","deployment_events","deployment_rate_limits","evechain_accounts","evechain_account_sessions"].every(name => names.has(name));
  } catch {
    return false;
  }
}

export async function deploymentCapabilities(env) {
  const [dbReady, betaReady] = await Promise.all([databaseReady(env.DB), Promise.resolve(betaBootstrapReady(env))]);
  // Provider account inspection is implemented. VM creation adapters and a verified
  // cloud-init release pipeline are not yet implemented, so this stays fail-closed.
  const vmProvisioningEnabled = false;
  const providers = listProviders().map(provider => ({
    ...provider,
    accountInspection: true,
    serverProvisioning: provider.serverProvisioning === true
  }));
  const reason = !dbReady
    ? "The deployment database is not ready. Server creation is disabled."
    : !betaReady
      ? "You can verify a provider account and view live server options. Creating a paid server is held until the independent Beta launch publishes and pins the canonical genesis, commitment, two real seed peers and exact software releases."
      : !vmProvisioningEnabled
        ? "The Beta trust package is configured, but the provider VM creation and automatic bootstrap adapters have not passed end-to-end acceptance."
        : "The deployment controller is ready.";
  return {
    mode: "cloud-provisioning",
    checkedAt: new Date().toISOString(),
    ready: dbReady && betaReady && vmProvisioningEnabled,
    databaseReady: dbReady,
    betaBootstrapReady: betaReady,
    provisioningEnabled: vmProvisioningEnabled,
    providers,
    code: !dbReady ? "DEPLOYMENT_DATABASE_NOT_READY" : !betaReady ? "BETA_BOOTSTRAP_NOT_CONFIGURED" : !vmProvisioningEnabled ? "VM_PROVISIONING_NOT_ACCEPTED" : "PROVISIONING_READY",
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
