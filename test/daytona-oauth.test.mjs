import test from "node:test";
import assert from "node:assert/strict";
import {
  startDaytonaDeviceAuthorization,
  pollDaytonaDeviceAuthorization,
  getDaytonaApiCredential
} from "../lib/daytona-oauth.mjs";
import {
  encryptProviderSecret,
  getProviderConnectionCredential,
  saveProviderConnection
} from "../lib/provider-connections.mjs";

class MemoryD1 {
  constructor() {
    this.flows = new Map();
    this.connections = new Map();
  }

  prepare(sql) {
    const db = this;
    return {
      bind(...values) {
        return {
          async run() {
            if (sql.startsWith("INSERT INTO evechain_daytona_device_flows")) {
              const [flowId, accountId, issuer, tokenEndpoint, clientId, audience, scope,
                deviceCiphertext, deviceIv, verificationUri, verificationUriComplete,
                userCode, expiresAt, intervalSeconds, lastPolledAt, createdAt] = values;
              db.flows.set(flowId, {
                flow_id: flowId, account_id: accountId, issuer, token_endpoint: tokenEndpoint,
                client_id: clientId, audience, scope, device_code_ciphertext: deviceCiphertext,
                device_code_iv: deviceIv, verification_uri: verificationUri,
                verification_uri_complete: verificationUriComplete, user_code: userCode,
                expires_at: expiresAt, interval_seconds: intervalSeconds,
                last_polled_at: lastPolledAt, created_at: createdAt
              });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith("UPDATE evechain_daytona_device_flows SET last_polled_at")) {
              const [lastPolledAt, flowId, accountId] = values;
              const row = db.flows.get(flowId);
              if (row?.account_id === accountId) row.last_polled_at = lastPolledAt;
              return { meta: { changes: row?.account_id === accountId ? 1 : 0 } };
            }
            if (sql.startsWith("UPDATE evechain_daytona_device_flows SET interval_seconds")) {
              const [intervalSeconds, flowId, accountId] = values;
              const row = db.flows.get(flowId);
              if (row?.account_id === accountId) row.interval_seconds = intervalSeconds;
              return { meta: { changes: row?.account_id === accountId ? 1 : 0 } };
            }
            if (sql.startsWith("DELETE FROM evechain_daytona_device_flows WHERE expires_at<=")) {
              const [now] = values;
              let changes = 0;
              for (const [flowId, row] of db.flows.entries()) {
                if (Number(row.expires_at) <= Number(now)) {
                  db.flows.delete(flowId);
                  changes += 1;
                }
              }
              return { meta: { changes } };
            }
            if (sql.startsWith("DELETE FROM evechain_daytona_device_flows")) {
              const [flowId, accountId] = values;
              const row = db.flows.get(flowId);
              if (row?.account_id === accountId) db.flows.delete(flowId);
              return { meta: { changes: row?.account_id === accountId ? 1 : 0 } };
            }
            if (sql.startsWith("INSERT INTO evechain_provider_connections")) {
              const [accountId, provider, ciphertext, iv, label, mode, apiVersion, connectedAt, updatedAt, verifiedAt] = values;
              db.connections.set(accountId + "::" + provider, {
                account_id: accountId, provider, credential_ciphertext: ciphertext,
                credential_iv: iv, account_label: label, catalog_mode: mode,
                api_version: apiVersion, connected_at: connectedAt, updated_at: updatedAt,
                verified_at: verifiedAt
              });
              return { meta: { changes: 1 } };
            }
            throw new Error("Unexpected D1 run: " + sql);
          },
          async first() {
            if (sql.includes("FROM evechain_daytona_device_flows")) {
              const row = db.flows.get(values[0]);
              return row?.account_id === values[1] ? { ...row } : null;
            }
            if (sql.includes("FROM evechain_provider_connections")) {
              const row = db.connections.get(values[0] + "::" + values[1]);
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
            throw new Error("Unexpected D1 first: " + sql);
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

function json(body, status = 200) {
  return Response.json(body, { status });
}

test("Daytona OAuth device login discovers the official endpoints and keeps device codes encrypted", async () => {
  const originalFetch = globalThis.fetch;
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  const calls = [];
  const deviceCode = "daytona-private-device-code-do-not-store-in-plaintext";
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push({ url: parsed.toString(), options });
    if (parsed.href === "https://api.daytona.com/config") {
      return json({ oidc: {
        issuer: "https://login.daytona.example",
        cli_client_id: "daytona-cli-public-client",
        audience: "https://api.daytona.com",
        scope: "openid profile email",
        provider: "oidc"
      } });
    }
    if (parsed.href === "https://login.daytona.example/.well-known/openid-configuration") {
      return json({
        issuer: "https://login.daytona.example",
        authorization_endpoint: "https://login.daytona.example/oauth/authorize",
        token_endpoint: "https://login.daytona.example/oauth/token",
        device_authorization_endpoint: "https://login.daytona.example/oauth/device"
      });
    }
    if (parsed.href === "https://login.daytona.example/oauth/device") {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get("client_id"), "daytona-cli-public-client");
      assert.match(form.get("scope"), /offline_access/);
      assert.equal(form.get("audience"), "https://api.daytona.com");
      return json({
        device_code: deviceCode,
        user_code: "ABCD-EFGH",
        verification_uri: "https://login.daytona.example/device",
        verification_uri_complete: "https://login.daytona.example/device?user_code=ABCD-EFGH",
        expires_in: 600,
        interval: 5
      });
    }
    throw new Error("Unexpected request: " + parsed.href);
  };

  try {
    const flow = await startDaytonaDeviceAuthorization(db, env, "evechain-account-123");
    assert.ok(flow.flowId);
    assert.equal(flow.userCode, "ABCD-EFGH");
    assert.equal(flow.intervalSeconds, 5);
    assert.equal(flow.verificationUriComplete, "https://login.daytona.example/device?user_code=ABCD-EFGH");
    const row = db.flows.get(flow.flowId);
    assert.ok(row);
    assert.notEqual(row.device_code_ciphertext, deviceCode);
    assert.equal(row.device_code_ciphertext.includes(deviceCode), false);
    assert.equal(row.account_id, "evechain-account-123");
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona OAuth exchanges the user's session for short-lived project tokens without creating an API key", async () => {
  const originalFetch = globalThis.fetch;
  const db = new MemoryD1();
  const env = encryptionEnvironment();
  const flowId = crypto.randomUUID();
  const deviceCode = "approved-device-code";
  const oidcAccessToken = "eyJ.daytona-oidc-access-token.signature";
  const refreshedOidcAccessToken = "eyJ.daytona-oidc-refreshed-access-token.signature";
  const projectToken = "eyJ.daytona-project-scoped-access-token.signature";
  const initialRefreshToken = "refresh-token-for-daytona-session";
  const rotatedRefreshToken = "rotated-refresh-token-for-daytona-session";
  const apiCalls = [];
  const now = Date.now();
  db.flows.set(flowId, {
    flow_id: flowId,
    account_id: "evechain-account-123",
    issuer: "https://login.daytona.example",
    token_endpoint: "https://login.daytona.example/oauth/token",
    client_id: "daytona-cli-public-client",
    audience: "https://api.daytona.com",
    scope: "openid profile email offline_access",
    device_code_ciphertext: null,
    device_code_iv: null,
    verification_uri: "https://login.daytona.example/device",
    verification_uri_complete: null,
    user_code: "ABCD-EFGH",
    expires_at: now + 600000,
    interval_seconds: 5,
    last_polled_at: 0,
    created_at: now
  });
  const encrypted = await encryptProviderSecret(env, "evechain-account-123", "daytona-device:" + flowId, deviceCode);
  Object.assign(db.flows.get(flowId), {
    device_code_ciphertext: encrypted.ciphertext,
    device_code_iv: encrypted.iv
  });

  let tokenPolls = 0;
  let refreshCalls = 0;
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const method = options.method || "GET";
    apiCalls.push({ url: parsed.toString(), method, options });

    if (parsed.href === "https://login.daytona.example/oauth/token") {
      const form = new URLSearchParams(options.body);
      if (form.get("grant_type") === "urn:ietf:params:oauth:grant-type:device_code") {
        assert.equal(form.get("device_code"), deviceCode);
        tokenPolls += 1;
        if (tokenPolls === 1) return json({ error: "authorization_pending" }, 400);
        if (tokenPolls === 2) return json({ error: "slow_down" }, 400);
        return json({
          access_token: oidcAccessToken,
          refresh_token: initialRefreshToken,
          token_type: "Bearer",
          expires_in: 300,
          scope: "openid profile email offline_access"
        });
      }
      if (form.get("grant_type") === "refresh_token") {
        assert.equal(form.get("client_id"), "daytona-cli-public-client");
        assert.equal(form.get("refresh_token"), initialRefreshToken);
        refreshCalls += 1;
        return json({
          access_token: refreshedOidcAccessToken,
          refresh_token: rotatedRefreshToken,
          token_type: "Bearer",
          expires_in: 300
        });
      }
      throw new Error("Unexpected Daytona OIDC grant: " + form.get("grant_type"));
    }

    if (parsed.origin !== "https://api.daytona.com") {
      throw new Error("Unexpected origin " + parsed.origin);
    }
    if (parsed.pathname === "/me") return json({ id: "user-1", email: "owner@example.test" });
    if (parsed.pathname === "/orgs") return json({ organizations: [
      { id: "org-1", name: "Personal Daytona", personal: true, membership: { default_project_id: "project-secondary" } }
    ], next_cursor: null });
    if (parsed.pathname === "/orgs/org-1/projects") return json({ projects: [
      { id: "project-secondary", name: "staging", default: false },
      { id: "project-1", name: "default", default: true }
    ], next_cursor: null });
    if (parsed.pathname === "/auth/token" && method === "POST") {
      const body = JSON.parse(options.body);
      const bearer = String(options.headers.Authorization || "").replace(/^Bearer\s+/, "");
      assert.equal(body.grant_type, "urn:ietf:params:oauth:grant-type:token-exchange");
      assert.equal(body.subject_token_type, "urn:ietf:params:oauth:token-type:access_token");
      assert.equal(body.subject_token, bearer);
      assert.equal(body.project_id, "project-secondary");
      assert.ok([oidcAccessToken, refreshedOidcAccessToken].includes(bearer));
      return json({
        access_token: projectToken,
        issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
        token_type: "Bearer",
        expires_in: 300
      });
    }
    if (parsed.pathname === "/sandboxes/search") return json({ items: [] });
    if (parsed.pathname === "/regions") return json({ items: [{ id: "us-east", name: "US East" }] });
    if (parsed.pathname === "/images/search") {
      assert.equal(parsed.searchParams.get("class"), "linux");
      assert.equal(parsed.searchParams.get("status"), "ready");
      assert.equal(parsed.searchParams.get("limit"), "200");
      if (parsed.searchParams.get("platform") === "true") {
        return json({ images: [{
          id: "img-ubuntu-2404",
          name: "ubuntu:24.04",
          status: "ready",
          class: "linux",
          region_ids: ["us-east"],
          platform: true,
          default: true
        }], next_cursor: null });
      }
      if (parsed.searchParams.get("platform") === "false") {
        return json({ images: [], next_cursor: null });
      }
    }
    if (parsed.pathname.includes("/api-keys")) {
      throw new Error("OAuth session must not create or inspect project API keys.");
    }
    throw new Error("Unexpected API request: " + method + " " + parsed.href);
  };

  try {
    const pending = await pollDaytonaDeviceAuthorization(db, env, "evechain-account-123", flowId);
    assert.equal(pending.status, "pending");
    db.flows.get(flowId).last_polled_at = 0;
    const slowDown = await pollDaytonaDeviceAuthorization(db, env, "evechain-account-123", flowId);
    assert.equal(slowDown.status, "pending");
    assert.equal(slowDown.intervalSeconds, 10);
    db.flows.get(flowId).last_polled_at = 0;

    const connected = await pollDaytonaDeviceAuthorization(db, env, "evechain-account-123", flowId);
    assert.equal(connected.status, "connected");
    assert.equal(connected.result.apiVersion, "v2");
    assert.equal(connected.result.authMethod, "daytona-oauth");
    assert.equal(connected.result.account.organizationId, "org-1");
    assert.equal(connected.result.account.projectId, "project-secondary");
    assert.equal(connected.result.account.project, "staging");
    assert.equal(connected.result.identity.email, "owner@example.test");
    assert.ok(connected.result.canCreateSandbox);
    assert.equal(db.flows.has(flowId), false);

    const saved = db.connections.get("evechain-account-123::daytona");
    assert.ok(saved);
    assert.equal(saved.api_version, "v2");
    assert.equal(saved.account_label, "owner@example.test");
    assert.notEqual(saved.credential_ciphertext, projectToken);
    assert.equal(JSON.stringify(connected).includes(projectToken), false);

    let stored = await getProviderConnectionCredential(db, env, "evechain-account-123", "daytona");
    assert.match(stored, /^evechain-daytona-oauth:v1:/);
    let session = JSON.parse(stored.slice("evechain-daytona-oauth:v1:".length));
    assert.equal(session.authMethod, "daytona-oauth");
    assert.equal(session.projectId, "project-secondary");
    assert.equal(session.refreshToken, initialRefreshToken);
    assert.equal(session.accessToken, oidcAccessToken);

    const resolved = await getDaytonaApiCredential(db, env, "evechain-account-123");
    assert.equal(resolved.credential, projectToken);
    assert.equal(resolved.options.apiVersion, "v2");
    assert.equal(resolved.options.daytonaAuthMethod, "oauth");

    session.accessTokenExpiresAt = Date.now() - 1000;
    await saveProviderConnection(
      db, env, "evechain-account-123", "daytona",
      "evechain-daytona-oauth:v1:" + JSON.stringify(session),
      { account: "Personal Daytona", organizationId: "org-1", project: "staging", projectId: "project-secondary" },
      "sandboxes",
      "v2"
    );
    const refreshed = await getDaytonaApiCredential(db, env, "evechain-account-123");
    assert.equal(refreshed.credential, projectToken);
    assert.equal(refreshCalls, 1);
    stored = await getProviderConnectionCredential(db, env, "evechain-account-123", "daytona");
    session = JSON.parse(stored.slice("evechain-daytona-oauth:v1:".length));
    assert.equal(session.accessToken, refreshedOidcAccessToken);
    assert.equal(session.refreshToken, rotatedRefreshToken);

    assert.ok(apiCalls.some(call => call.url === "https://api.daytona.com/orgs/org-1/projects?limit=200"));
    assert.ok(apiCalls.some(call => call.url === "https://api.daytona.com/auth/token"));
    assert.equal(apiCalls.some(call => call.url.includes("/projects/project-secondary/api-keys")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
