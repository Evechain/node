import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectProvider,
  listProviders,
  runProviderSessionAction
} from "../lib/cloud-providers.mjs";
import {
  startGitHubCodespacesOAuth,
  findGitHubCodespacesOAuthState,
  finishGitHubCodespacesOAuth,
  validateGitHubCodespacesToken
} from "../lib/github-codespaces.mjs";
import { getProviderConnectionCredential } from "../lib/provider-connections.mjs";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";

const TOKEN = "gho_evechain_test_codespaces_token_123456";

test("GitHub Codespaces verifies the account and exposes managed temporary compute", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let state = "Available";
  let created = false;

  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const method = options.method || "GET";
    calls.push({ path: parsed.pathname, method, body: options.body ? JSON.parse(options.body) : null });
    assert.equal(options.headers?.authorization, "Bearer " + TOKEN);
    assert.equal(options.headers?.["x-github-api-version"], "2026-03-10");

    if (parsed.pathname === "/user" && method === "GET") {
      return Response.json({ id: 1234, login: "evechain-operator", email: "operator@example.com" });
    }
    if (parsed.pathname === "/user/codespaces" && method === "GET") {
      return Response.json({ codespaces: created ? [{
        name: "swift-forest-123456",
        display_name: "Evechain temporary node workspace",
        state,
        repository: { id: 123, full_name: "Evechain/node" },
        machine: { name: "basicLinux32gb", display_name: "4-core" },
        web_url: "https://github.com/codespaces/swift-forest-123456",
        idle_timeout_minutes: 30
      }] : [] });
    }
    if (parsed.pathname === "/repos/Evechain/node" && method === "GET") {
      return Response.json({ id: 123, full_name: "Evechain/node", default_branch: "main", archived: false });
    }
    if (parsed.pathname === "/user/codespaces" && method === "POST") {
      assert.deepEqual(options.body ? JSON.parse(options.body) : null, {
        repository_id: 123,
        ref: "main",
        idle_timeout_minutes: 30,
        retention_period_minutes: 43200,
        display_name: "Evechain node workspace",
        devcontainer_path: ".devcontainer/devcontainer.json"
      });
      created = true;
      state = "Available";
      return Response.json({
        name: "swift-forest-123456",
        display_name: "Evechain temporary node workspace",
        state,
        repository: { id: 123, full_name: "Evechain/node" },
        web_url: "https://github.com/codespaces/swift-forest-123456"
      }, { status: 201 });
    }
    if (parsed.pathname === "/user/codespaces/swift-forest-123456/start" && method === "POST") {
      state = "Available";
      return new Response(null, { status: 202 });
    }
    if (parsed.pathname === "/user/codespaces/swift-forest-123456/stop" && method === "POST") {
      state = "Shutdown";
      return new Response(null, { status: 202 });
    }
    if (parsed.pathname === "/user/codespaces/swift-forest-123456" && method === "GET") {
      return Response.json({
        name: "swift-forest-123456",
        display_name: "Evechain temporary node workspace",
        state,
        repository: { id: 123, full_name: "Evechain/node" },
        web_url: "https://github.com/codespaces/swift-forest-123456"
      });
    }
    if (parsed.pathname === "/user/codespaces/swift-forest-123456" && method === "DELETE") {
      created = false;
      return new Response(null, { status: 204 });
    }
    return Response.json({ message: "unexpected route " + method + " " + parsed.pathname }, { status: 404 });
  };

  try {
    const provider = listProviders().find(item => item.id === "github-codespaces");
    assert.ok(provider);
    assert.equal(provider.catalogMode, "sandboxes");
    assert.equal(provider.sandboxProvisioning, true);
    assert.equal(provider.serverProvisioning, false);
    const directoryEntry = FREE_COMPUTE_CATALOG.find(item => item.providerId === "github-codespaces");
    assert.ok(directoryEntry, "GitHub Codespaces must be visible in the connected-provider directory");
    assert.equal(directoryEntry.integrated, true);
    assert.equal(directoryEntry.catalogMode, "sandboxes");
    assert.match(directoryEntry.caveat, /12-hour maximum active lifetime/i);

    const inspected = await inspectProvider("github-codespaces", TOKEN);
    assert.equal(calls.filter(call => call.path === "/user").length, 1, "provider inspection should verify the GitHub identity only once");
    assert.equal(inspected.account.username, "evechain-operator");
    assert.equal(inspected.resourceType, "codespaces");
    assert.equal(inspected.maxLifetimeHours, 12);
    assert.deepEqual(inspected.sandboxes, []);

    const createdResult = await runProviderSessionAction("github-codespaces", TOKEN, "createSandbox", {
      repository: "Evechain/node",
      ref: "main",
      idleTimeoutMinutes: 30,
      autoDeployNode: true
    });
    assert.equal(createdResult.accepted, true);
    assert.equal(createdResult.sandbox.id, "swift-forest-123456");
    assert.equal(createdResult.sandbox.webUrl, "https://github.com/codespaces/swift-forest-123456");
    assert.equal(createdResult.maxLifetimeHours, 12);
    assert.equal(createdResult.nodeBootstrap, "automatic");

    const started = await runProviderSessionAction("github-codespaces", TOKEN, "startSandbox", "swift-forest-123456");
    assert.equal(started.status, "available");
    const stopped = await runProviderSessionAction("github-codespaces", TOKEN, "stopSandbox", "swift-forest-123456");
    assert.equal(stopped.status, "shutdown");
    const deleted = await runProviderSessionAction("github-codespaces", TOKEN, "deleteSandbox", "swift-forest-123456");
    assert.equal(deleted.deleted, true);
    assert.ok(calls.some(call => call.method === "POST" && call.path.endsWith("/start")));
    assert.ok(calls.some(call => call.method === "POST" && call.path.endsWith("/stop")));
    assert.ok(calls.some(call => call.method === "DELETE" && call.path.endsWith("/swift-forest-123456")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

class MemoryD1 {
  constructor() {
    this.oauth = new Map();
    this.connections = new Map();
  }
  prepare(sql) {
    const db = this;
    return {
      bind(...values) {
        return {
          async run() {
            if (sql.startsWith("DELETE FROM evechain_oauth_states WHERE expires_at")) {
              for (const [key, row] of db.oauth) if (row.expires_at <= values[0]) db.oauth.delete(key);
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith("INSERT INTO evechain_oauth_states")) {
              const [hash, provider, verifier, created, expires] = values;
              db.oauth.set(hash, { provider, code_verifier: verifier, created_at: created, expires_at: expires });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith("DELETE FROM evechain_oauth_states WHERE state_hash")) {
              const changed = db.oauth.delete(values[0]);
              return { meta: { changes: changed ? 1 : 0 } };
            }
            if (sql.startsWith("INSERT INTO evechain_provider_connections")) {
              const [accountId, provider, ciphertext, iv, label, mode, apiVersion, connectedAt, updatedAt, verifiedAt] = values;
              db.connections.set(accountId + "::" + provider, {
                account_id: accountId, provider, credential_ciphertext: ciphertext, credential_iv: iv,
                account_label: label, catalog_mode: mode, api_version: apiVersion,
                connected_at: connectedAt, updated_at: updatedAt, verified_at: verifiedAt
              });
              return { meta: { changes: 1 } };
            }
            throw new Error("Unexpected SQL run: " + sql);
          },
          async first() {
            if (sql.startsWith("SELECT provider,code_verifier FROM evechain_oauth_states")) {
              const row = db.oauth.get(values[0]);
              return row && row.expires_at > values[1] ? { provider: row.provider, code_verifier: row.code_verifier } : null;
            }
            if (sql.startsWith("SELECT code_verifier FROM evechain_oauth_states")) {
              const row = db.oauth.get(values[0]);
              return row && row.provider === "github" && row.expires_at > values[1]
                ? { code_verifier: row.code_verifier }
                : null;
            }
            if (sql.includes("FROM evechain_provider_connections WHERE account_id=? AND provider=?") && sql.includes("credential_ciphertext")) {
              const row = db.connections.get(values[0] + "::" + values[1]);
              return row ? { credential_ciphertext: row.credential_ciphertext, credential_iv: row.credential_iv } : null;
            }
            throw new Error("Unexpected SQL first: " + sql);
          }
        };
      }
    };
  }
}

test("GitHub Codespaces OAuth uses the existing GitHub callback and stores the token encrypted", async () => {
  const originalFetch = globalThis.fetch;
  const db = new MemoryD1();
  const encryptionKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
  const env = {
    GITHUB_OAUTH_CLIENT_ID: "github-oauth-client",
    GITHUB_OAUTH_CLIENT_SECRET: "github-oauth-secret",
    PUBLIC_APP_URL: "https://node.evechain.org",
    PROVIDER_CREDENTIALS_ENCRYPTION_KEY: encryptionKey
  };

  try {
    const start = await startGitHubCodespacesOAuth(db, new Request("https://node.evechain.org/api/providers/github-codespaces/oauth/start", { method: "POST" }), env, "evechain-account-1");
    const authorization = new URL(start.authorizationUrl);
    const state = authorization.searchParams.get("state");
    assert.equal(authorization.searchParams.get("redirect_uri"), "https://node.evechain.org/api/account/oauth/github/callback");
    assert.equal(authorization.searchParams.get("scope"), "read:user codespace");
    assert.match(start.cookie, /evechain_github_codespaces_state=/);
    assert.equal(await findGitHubCodespacesOAuthState(db, new Request("https://node.evechain.org/api/account/oauth/github/callback?state=" + state)), true);

    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target === "https://github.com/login/oauth/access_token") {
        const body = JSON.parse(options.body);
        assert.equal(body.client_id, env.GITHUB_OAUTH_CLIENT_ID);
        assert.equal(body.redirect_uri, "https://node.evechain.org/api/account/oauth/github/callback");
        return new Response(
          "access_token=" + encodeURIComponent(TOKEN) + "&token_type=bearer&scope=" + encodeURIComponent("read:user,codespace"),
          { status: 200, headers: { "content-type": "application/x-www-form-urlencoded" } }
        );
      }
      if (target === "https://api.github.com/user") {
        assert.equal(options.headers.authorization, "Bearer " + TOKEN);
        return Response.json({ id: 1234, login: "evechain-operator", email: "operator@example.com" });
      }
      throw new Error("Unexpected OAuth request: " + target);
    };

    const cookie = start.cookie.split(";")[0];
    const callback = new Request(
      "https://node.evechain.org/api/account/oauth/github/callback?code=oauth-code&state=" + encodeURIComponent(state),
      { headers: { cookie } }
    );
    const finished = await finishGitHubCodespacesOAuth(db, callback, env, "evechain-account-1");
    assert.equal(finished.account.username, "evechain-operator");
    assert.equal(finished.connection.provider, "github-codespaces");
    assert.match(finished.clearCookie, /Max-Age=0/);
    assert.equal(await getProviderConnectionCredential(db, env, "evechain-account-1", "github-codespaces"), TOKEN);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("GitHub Codespaces reports operation and request diagnostics for repeated non-JSON gateway errors", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response("upstream gateway failure", {
      status: 502,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "x-github-request-id": "TEST-REQUEST-123"
      }
    });
  };

  try {
    await assert.rejects(
      validateGitHubCodespacesToken(TOKEN),
      error => error.status === 502 &&
        /upstream server\/gateway error/i.test(error.message) &&
        /GET \/user/i.test(error.message) &&
        /HTTP 502/i.test(error.message) &&
        /text\/plain/i.test(error.message) &&
        /TEST-REQUEST-123/.test(error.message) &&
        /Attempts: 3/.test(error.message)
    );
    assert.equal(attempts, 3, "safe GitHub GET requests should be retried twice after the initial attempt");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("GitHub Codespaces keeps a verified OAuth connection when only inventory is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    calls.push(parsed.pathname);
    assert.equal(options.headers?.authorization, "Bearer " + TOKEN);
    assert.equal(options.headers?.["x-github-api-version"], "2026-03-10");
    if (parsed.pathname === "/user/codespaces") {
      return new Response("gateway unavailable", {
        status: 502,
        headers: { "content-type": "text/plain" }
      });
    }
    throw new Error("The saved OAuth account label should avoid a redundant profile request.");
  };

  try {
    const inspected = await inspectProvider("github-codespaces", TOKEN, {
      accountLabel: "evechain-operator"
    });
    assert.equal(inspected.account.username, "evechain-operator");
    assert.deepEqual(inspected.sandboxes, []);
    assert.match(inspected.catalogWarning, /GET \/user\/codespaces/i);
    assert.match(inspected.catalogWarning, /HTTP 502/i);
    assert.equal(calls.filter(path => path === "/user").length, 0);
    assert.equal(calls.filter(path => path === "/user/codespaces").length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("GitHub Codespaces does not replay a create request after an ambiguous gateway failure", async () => {
  const originalFetch = globalThis.fetch;
  let createAttempts = 0;
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === "/repos/Evechain/node" && options.method === "GET") {
      return Response.json({ id: 123, full_name: "Evechain/node", archived: false });
    }
    if (parsed.pathname === "/user/codespaces" && options.method === "POST") {
      createAttempts += 1;
      return new Response("gateway timeout", {
        status: 502,
        headers: { "content-type": "text/plain" }
      });
    }
    throw new Error("Unexpected request " + (options.method || "GET") + " " + parsed.pathname);
  };

  try {
    await assert.rejects(
      runProviderSessionAction("github-codespaces", TOKEN, "createSandbox", {
        repository: "Evechain/node",
        ref: "main",
        idleTimeoutMinutes: 30
      }),
      error => error.status === 502 &&
        /POST \/user\/codespaces/i.test(error.message) &&
        /not retried/i.test(error.message)
    );
    assert.equal(createAttempts, 1, "Codespace creation must not be duplicated by automatic retries");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("GitHub Codespaces only enables automatic Evechain bootstrap from the trusted Node main branch", async () => {
  await assert.rejects(
    runProviderSessionAction("github-codespaces", TOKEN, "createSandbox", {
      repository: "someone-else/project",
      ref: "main",
      idleTimeoutMinutes: 30,
      autoDeployNode: true
    }),
    error => error.status === 422 && /Evechain\/node on main/i.test(error.message)
  );
  await assert.rejects(
    runProviderSessionAction("github-codespaces", TOKEN, "createSandbox", {
      repository: "Evechain/node",
      ref: "feature/untrusted-bootstrap",
      idleTimeoutMinutes: 30,
      autoDeployNode: true
    }),
    error => error.status === 422 && /Evechain\/node on main/i.test(error.message)
  );
});
