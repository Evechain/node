import test from "node:test";
import assert from "node:assert/strict";
import {
  saveProviderConnection,
  getProviderConnectionCredential,
  listProviderConnections,
  getProviderConnection,
  deleteProviderConnection
} from "../lib/provider-connections.mjs";

class MemoryD1 {
  constructor() {
    this.rows = new Map();
  }

  prepare(sql) {
    const database = this;
    return {
      bind(...values) {
        return {
          async run() {
            if (sql.startsWith("INSERT INTO evechain_provider_connections")) {
              const [accountId, provider, ciphertext, iv, label, mode, apiVersion, connectedAt, updatedAt, verifiedAt] = values;
              database.rows.set(accountId + "::" + provider, {
                account_id: accountId,
                provider,
                credential_ciphertext: ciphertext,
                credential_iv: iv,
                account_label: label,
                catalog_mode: mode,
                api_version: apiVersion,
                connected_at: connectedAt,
                updated_at: updatedAt,
                verified_at: verifiedAt
              });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith("DELETE FROM evechain_provider_connections")) {
              const key = values[0] + "::" + values[1];
              const changed = database.rows.delete(key);
              return { meta: { changes: changed ? 1 : 0 } };
            }
            throw new Error("Unexpected SQL run: " + sql);
          },
          async first() {
            if (sql.includes("FROM evechain_provider_connections WHERE account_id=? AND provider=?")) {
              const row = database.rows.get(values[0] + "::" + values[1]);
              if (!row) return null;
              if (sql.includes("credential_ciphertext")) {
                return {
                  credential_ciphertext: row.credential_ciphertext,
                  credential_iv: row.credential_iv
                };
              }
              return {
                provider: row.provider,
                account_label: row.account_label,
                catalog_mode: row.catalog_mode,
                api_version: row.api_version,
                connected_at: row.connected_at,
                updated_at: row.updated_at,
                verified_at: row.verified_at
              };
            }
            throw new Error("Unexpected SQL first: " + sql);
          },
          async all() {
            if (sql.includes("FROM evechain_provider_connections WHERE account_id=?")) {
              return {
                results: [...database.rows.values()]
                  .filter(row => row.account_id === values[0])
                  .map(row => ({
                    provider: row.provider,
                    account_label: row.account_label,
                    catalog_mode: row.catalog_mode,
                    api_version: row.api_version,
                    connected_at: row.connected_at,
                    updated_at: row.updated_at,
                    verified_at: row.verified_at
                  }))
              };
            }
            throw new Error("Unexpected SQL all: " + sql);
          }
        };
      }
    };
  }
}

function encryptionEnvironment() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return { PROVIDER_CREDENTIALS_ENCRYPTION_KEY: Buffer.from(bytes).toString("base64") };
}

test("provider credentials are encrypted at rest and can be restored by the same account", async () => {
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  const secret = JSON.stringify({ username: "demo-kaggle", token: "never-store-this-in-plaintext" });

  const saved = await saveProviderConnection(
    db, env, "account-a", "kaggle", secret, { username: "demo-kaggle" }, "notebooks"
  );
  const row = db.rows.get("account-a::kaggle");

  assert.ok(saved.connectedAt);
  assert.ok(row);
  assert.notEqual(row.credential_ciphertext, secret);
  assert.equal(row.credential_ciphertext.includes("never-store-this-in-plaintext"), false);
  assert.equal(await getProviderConnectionCredential(db, env, "account-a", "kaggle"), secret);

  const metadata = await getProviderConnection(db, "account-a", "kaggle");
  assert.equal(metadata.accountLabel, "demo-kaggle");
  assert.equal(metadata.catalogMode, "notebooks");
});

test("provider connections persist and restore the selected Daytona API generation", async () => {
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  const token = "daytona-org-api-key-example-123456";
  await saveProviderConnection(
    db,
    env,
    "account-a",
    "daytona",
    token,
    { account: "Daytona Org", organizationId: "org-123" },
    "sandboxes",
    "v0"
  );

  const row = db.rows.get("account-a::daytona");
  assert.equal(row.api_version, "v0");
  assert.equal(await getProviderConnectionCredential(db, env, "account-a", "daytona"), token);
  assert.equal((await getProviderConnection(db, "account-a", "daytona")).apiVersion, "v0");
  assert.equal((await listProviderConnections(db, "account-a"))[0].apiVersion, "v0");

  await saveProviderConnection(
    db,
    env,
    "account-a",
    "daytona",
    "dtn_project_key_example_123456789",
    { project: "Daytona Project", projectId: "project-123" },
    "sandboxes",
    "v2"
  );
  assert.equal((await getProviderConnection(db, "account-a", "daytona")).apiVersion, "v2");
  assert.equal(await getProviderConnectionCredential(db, env, "account-a", "daytona"), "dtn_project_key_example_123456789");
});

test("provider credentials cannot be decrypted under a different account identity", async () => {
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  const secret = "provider-api-token-with-enough-length";
  await saveProviderConnection(db, env, "account-a", "digitalocean", secret, { account: "team-a" }, "plans");

  const original = db.rows.get("account-a::digitalocean");
  db.rows.set("account-b::digitalocean", { ...original, account_id: "account-b" });

  await assert.rejects(
    getProviderConnectionCredential(db, env, "account-b", "digitalocean"),
    error => error.status === 503 && /could not be decrypted/.test(error.message)
  );
  assert.equal(await getProviderConnectionCredential(db, env, "account-b", "hetzner"), null);
});

test("provider connection listing and disconnect are isolated to the selected account", async () => {
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  await saveProviderConnection(db, env, "account-a", "digitalocean", "token-digitalocean-123", { account: "A" }, "plans");
  await saveProviderConnection(db, env, "account-a", "hetzner", "token-hetzner-123456", { account: "A" }, "plans");
  await saveProviderConnection(db, env, "account-b", "kaggle", "token-kaggle-123456", { username: "B" }, "notebooks");

  const accountA = await listProviderConnections(db, "account-a");
  assert.deepEqual(accountA.map(item => item.provider).sort(), ["digitalocean", "hetzner"]);
  assert.equal(await deleteProviderConnection(db, "account-a", "digitalocean"), true);
  assert.equal(await deleteProviderConnection(db, "account-a", "digitalocean"), false);
  assert.equal(await getProviderConnection(db, "account-a", "digitalocean"), null);
  assert.equal(await getProviderConnection(db, "account-b", "kaggle") !== null, true);
});

test("provider credential encryption fails closed without the Worker secret", async () => {
  const db = new MemoryD1();
  await assert.rejects(
    saveProviderConnection(db, {}, "account-a", "kaggle", "provider-token-123456", {}, "notebooks"),
    error => error.status === 503 && /not configured/.test(error.message)
  );
});
