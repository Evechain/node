const encoder = new TextEncoder();
const decoder = new TextDecoder();
const KEY_ENV_NAME = "PROVIDER_CREDENTIALS_ENCRYPTION_KEY";

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function getEncryptionKey(env) {
  const secret = String(env?.[KEY_ENV_NAME] || "").trim();
  if (!secret) {
    throw fail("Encrypted provider storage is not configured. Contact the Evechain workspace administrator.", 503);
  }
  let raw;
  try {
    raw = fromBase64(secret);
  } catch {
    throw fail("The provider encryption key is invalid. Contact the Evechain workspace administrator.", 503);
  }
  if (raw.byteLength !== 32) {
    throw fail("The provider encryption key must contain 32 random bytes. Contact the Evechain workspace administrator.", 503);
  }
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function secretAssociatedData(accountId, purpose) {
  if (!accountId || typeof purpose !== "string" || !/^[a-z0-9:_-]{3,180}$/i.test(purpose)) {
    throw fail("A valid account-scoped secret purpose is required.");
  }
  return encoder.encode("evechain-provider-secret:v1:" + accountId + ":" + purpose);
}

export async function encryptProviderSecret(env, accountId, purpose, value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 16384) {
    throw fail("The account-scoped secret is invalid or too large.");
  }
  const key = await getEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: secretAssociatedData(accountId, purpose) },
    key,
    encoder.encode(value)
  );
  return { ciphertext: toBase64(new Uint8Array(ciphertext)), iv: toBase64(iv) };
}

export async function decryptProviderSecret(env, accountId, purpose, ciphertext, iv) {
  const key = await getEncryptionKey(env);
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(iv), additionalData: secretAssociatedData(accountId, purpose) },
      key,
      fromBase64(ciphertext)
    );
    return decoder.decode(plaintext);
  } catch {
    throw fail("The pending Daytona authorization could not be decrypted. Start a new connection.", 503);
  }
}

function associatedData(accountId, provider) {
  return encoder.encode("evechain-provider-connection:v1:" + accountId + ":" + provider);
}

function accountLabel(account) {
  if (!account || typeof account !== "object") return null;
  const value = account.username || account.email || account.account || account.project || account.name || account.id;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 180) : null;
}

export async function saveProviderConnection(db, env, accountId, provider, credentials, account, catalogMode, apiVersion = null) {
  if (!db || !accountId || !/^[a-z0-9-]{2,64}$/.test(String(provider || ""))) {
    throw fail("A valid Evechain account and provider are required.");
  }
  if (typeof credentials !== "string" || credentials.length < 8 || credentials.length > 16384) {
    throw fail("Provider credentials are invalid or too large.", 400);
  }

  const key = await getEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: associatedData(accountId, provider) },
    key,
    encoder.encode(credentials)
  );
  const now = Date.now();
  const label = accountLabel(account);
  const mode = typeof catalogMode === "string" ? catalogMode.slice(0, 32) : null;
  const version = apiVersion === "v0" || apiVersion === "v2" ? apiVersion : null;

  await db.prepare(
    "INSERT INTO evechain_provider_connections " +
    "(account_id,provider,credential_ciphertext,credential_iv,account_label,catalog_mode,api_version,connected_at,updated_at,verified_at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?) " +
    "ON CONFLICT(account_id,provider) DO UPDATE SET " +
    "credential_ciphertext=excluded.credential_ciphertext, credential_iv=excluded.credential_iv, " +
    "account_label=excluded.account_label, catalog_mode=excluded.catalog_mode, api_version=excluded.api_version, " +
    "updated_at=excluded.updated_at, verified_at=excluded.verified_at"
  ).bind(accountId, provider, toBase64(new Uint8Array(ciphertext)), toBase64(iv), label, mode, version, now, now, now).run();

  return { provider, accountLabel: label, apiVersion: version, connectedAt: now, updatedAt: now, verifiedAt: now };
}

export async function getProviderConnectionCredential(db, env, accountId, provider) {
  if (!db || !accountId || !provider) throw fail("A signed-in account and provider are required.", 401);
  const row = await db.prepare(
    "SELECT credential_ciphertext,credential_iv FROM evechain_provider_connections WHERE account_id=? AND provider=? LIMIT 1"
  ).bind(accountId, provider).first();
  if (!row) return null;

  const key = await getEncryptionKey(env);
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(row.credential_iv),
        additionalData: associatedData(accountId, provider)
      },
      key,
      fromBase64(row.credential_ciphertext)
    );
    return decoder.decode(plaintext);
  } catch {
    throw fail("This saved provider connection could not be decrypted. Reconnect the provider to replace its saved credentials.", 503);
  }
}

export async function listProviderConnections(db, accountId) {
  if (!db || !accountId) return [];
  const result = await db.prepare(
    "SELECT provider,account_label,catalog_mode,api_version,connected_at,updated_at,verified_at " +
    "FROM evechain_provider_connections WHERE account_id=? ORDER BY updated_at DESC"
  ).bind(accountId).all();
  return (result.results || []).map(row => ({
    provider: row.provider,
    accountLabel: row.account_label || null,
    catalogMode: row.catalog_mode || null,
    apiVersion: row.api_version || null,
    connectedAt: row.connected_at,
    updatedAt: row.updated_at,
    verifiedAt: row.verified_at
  }));
}

export async function getProviderConnection(db, accountId, provider) {
  if (!db || !accountId || !provider) return null;
  const row = await db.prepare(
    "SELECT provider,account_label,catalog_mode,api_version,connected_at,updated_at,verified_at " +
    "FROM evechain_provider_connections WHERE account_id=? AND provider=? LIMIT 1"
  ).bind(accountId, provider).first();
  if (!row) return null;
  return {
    provider: row.provider,
    accountLabel: row.account_label || null,
    catalogMode: row.catalog_mode || null,
    apiVersion: row.api_version || null,
    connectedAt: row.connected_at,
    updatedAt: row.updated_at,
    verifiedAt: row.verified_at
  };
}

export async function deleteProviderConnection(db, accountId, provider) {
  if (!db || !accountId || !provider) throw fail("A signed-in account and provider are required.", 401);
  const result = await db.prepare(
    "DELETE FROM evechain_provider_connections WHERE account_id=? AND provider=?"
  ).bind(accountId, provider).run();
  return Number(result.meta?.changes || 0) > 0;
}
