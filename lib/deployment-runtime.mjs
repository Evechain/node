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
  let genesisUrl;
  try { genesisUrl = new URL(String(env.EVECHAIN_BETA_GENESIS_URL || "")); } catch {}
  return Boolean(
    networkId && !/sandbox|local|lab/i.test(networkId) &&
    genesisUrl?.protocol === "https:" && genesisUrl.hostname &&
    !genesisUrl.username && !genesisUrl.password &&
    /^[a-f0-9]{64}$/i.test(env.EVECHAIN_BETA_GENESIS_COMMITMENT || "") &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_CORE_COMMIT || "") &&
    /^[a-f0-9]{40}$/i.test(env.EVECHAIN_NODE_AGENT_COMMIT || "") &&
    validPeers(env.EVECHAIN_BETA_BOOTSTRAP_PEERS)
  );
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
  const [dbReady, betaReady] = await Promise.all([
    databaseReady(env.DB),
    Promise.resolve(betaBootstrapReady(env))
  ]);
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
        ? "Cloud VM provisioning is available. A new host can install the pinned Core build and Node Agent, but the Beta node will remain stopped until the independent canonical Beta genesis, commitment and approved seed peers are configured."
        : "VM provisioning and the pinned Beta trust package are configured.";
  return {
    mode: "cloud-provisioning",
    checkedAt: new Date().toISOString(),
    ready: nodeActivationEnabled,
    databaseReady: dbReady,
    betaBootstrapReady: betaReady,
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
