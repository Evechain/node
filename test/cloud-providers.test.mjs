import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, generateKeyPairSync } from "node:crypto";
import { inspectProvider, listProviders, runProviderSessionAction } from "../lib/cloud-providers.mjs";

test("provider directory exposes credential-backed cloud, sandbox, notebook and GitHub Codespaces integrations", () => {
  const providers = listProviders();
  const ids = new Set(providers.map(provider => provider.id));
  for (const id of [
    "digitalocean", "hetzner", "vultr", "linode", "upcloud", "scaleway",
    "gcore", "cherry", "leaseweb", "hostinger", "kamatera", "contabo",
    "exoscale", "atlantic", "ovhcloud", "ionos", "aws", "google-cloud", "oracle", "azure", "kaggle", "daytona", "github-codespaces"
  ]) assert.ok(ids.has(id), "Missing provider adapter: " + id);
  assert.equal(providers.length, 23);
  assert.equal(providers.find(provider => provider.id === "daytona").catalogMode, "sandboxes");
  assert.equal(providers.find(provider => provider.id === "daytona").credentialFormat, "token");
  assert.equal(providers.find(provider => provider.id === "daytona").sandboxProvisioning, true);
  assert.equal(providers.find(provider => provider.id === "daytona").serverProvisioning, false);
  assert.equal(providers.find(provider => provider.id === "kaggle").catalogMode, "notebooks");
  assert.equal(providers.find(provider => provider.id === "kaggle").credentialFormat, "json");
  assert.equal(providers.find(provider => provider.id === "github-codespaces").catalogMode, "sandboxes");
  assert.equal(providers.find(provider => provider.id === "github-codespaces").sandboxProvisioning, true);
  assert.equal(providers.find(provider => provider.id === "github-codespaces").serverProvisioning, false);
  assert.ok(providers.every(provider => ["token", "json"].includes(provider.credentialFormat)));
  assert.ok(providers.every(provider => typeof provider.credentialHint === "string" && provider.credentialHint.length > 0));
  assert.ok(providers.every(provider => provider.documentationUrl?.startsWith("https://")));
});

test("Daytona selects active Linux VM snapshots only in regions where they are published", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let state = "started";
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push({ url: target, method, options });
    assert.equal(target.startsWith("https://app.daytona.io/api/"), true);
    assert.equal(
      options.headers?.Authorization || options.headers?.authorization,
      "Bearer daytona_org_api_key_123456789"
    );

    if (target.endsWith("/sandbox") && method === "GET") {
      return Response.json([{
        id: "sbx_daytona_1234", name: "evechain-build", state,
        snapshot: "daytona-vm-small", target: "eu",
        cpu: 1, memory: 1, disk: 3
      }]);
    }
    if (target.endsWith("/snapshots?limit=200") && method === "GET") {
      return Response.json({ items: [
        {
          id: "snapshot-small", name: "daytona-vm-small", general: true, state: "active",
          sandboxClass: "linux-vm", regionIds: ["eu", "us"], cpu: 1, mem: 1, disk: 3
        },
        {
          id: "snapshot-medium", name: "daytona-vm-medium", general: true, state: "active",
          sandboxClass: "linux-vm", regionIds: ["us"], cpu: 2, mem: 4, disk: 8
        },
        {
          id: "snapshot-large", name: "daytona-vm-large", general: true, state: "active",
          sandboxClass: "linux-vm", regionIds: ["us"], cpu: 4, mem: 8, disk: 10
        },
        {
          id: "snapshot-container", name: "daytona-medium", general: true, state: "active",
          sandboxClass: "container", regionIds: ["us", "eu"], cpu: 2, mem: 4, disk: 8
        },
        {
          id: "snapshot-broken", name: "broken-vm", general: true, state: "error",
          sandboxClass: "linux-vm", regionIds: ["us"], cpu: 2, mem: 4, disk: 8
        }
      ] });
    }
    if (target.endsWith("/organizations") && method === "GET") {
      return Response.json([{ id: "org_daytona_123", name: "Evechain test", defaultRegionId: "eu" }]);
    }
    if (target.endsWith("/api-keys/current") && method === "GET") {
      assert.equal(options.headers?.["X-Daytona-Organization-ID"], "org_daytona_123");
      return Response.json({
        name: "Evechain Node",
        value: "daytona_***************6789",
        createdAt: "2026-12-08T10:00:00.000Z",
        permissions: ["write:sandboxes", "delete:sandboxes"],
        lastUsedAt: "2026-12-09T09:00:00.000Z",
        expiresAt: null,
        userId: "daytona-user-123"
      });
    }
    if (target.endsWith("/organizations/org_daytona_123/available-sandbox-classes") && method === "GET") {
      return Response.json([
        { regionId: "eu", sandboxClass: "linux-vm", gpuAvailable: false },
        { regionId: "us", sandboxClass: "container", gpuAvailable: false }
      ]);
    }
    if (target.endsWith("/regions") && method === "GET") {
      return Response.json([
        { id: "us", name: "United States" },
        { id: "eu", name: "Europe" }
      ]);
    }
    if (target.endsWith("/shared-regions") && method === "GET") {
      return Response.json([
        { id: "us", name: "United States" },
        { id: "eu", name: "Europe" }
      ]);
    }
    if (target.endsWith("/sandbox") && method === "POST") {
      const body = JSON.parse(options.body);
      assert.deepEqual(body, {
        snapshot: "daytona-vm-small",
        target: "eu",
        autoPauseInterval: 60
      });
      state = "started";
      return Response.json({
        id: "sbx_daytona_1234", name: "evechain-build", state,
        snapshot: body.snapshot, target: body.target,
        cpu: 1, memory: 1, disk: 3
      }, { status: 201 });
    }
    if (target.endsWith("/sandbox/sbx_daytona_1234/start") && method === "POST") {
      state = "started";
      return Response.json({});
    }
    if (target.endsWith("/sandbox/sbx_daytona_1234/pause") && method === "POST") {
      state = "paused";
      return Response.json({});
    }
    if (target.endsWith("/sandbox/sbx_daytona_1234/stop") && method === "POST") {
      state = "stopped";
      return Response.json({});
    }
    if (target.endsWith("/sandbox/sbx_daytona_1234") && method === "GET") {
      return Response.json({
        id: "sbx_daytona_1234", name: "evechain-build", state,
        snapshot: "daytona-vm-small", target: "eu",
        cpu: 1, memory: 1, disk: 3
      });
    }
    if (target.endsWith("/sandbox/sbx_daytona_1234") && method === "DELETE") {
      return Response.json({ id: "sbx_daytona_1234", deleted: true });
    }
    return Response.json({ error: "unexpected request" }, { status: 404 });
  };

  try {
    const token = "daytona_org_api_key_123456789";
    await assert.rejects(
      inspectProvider("daytona", "daytona key with spaces 123456789"),
      /contains whitespace inside the token/
    );
    const provider = listProviders().find(item => item.id === "daytona");
    assert.equal(provider.catalogMode, "sandboxes");
    assert.equal(provider.credentialFormat, "token");
    assert.equal(provider.sandboxProvisioning, true);
    assert.equal(provider.serverProvisioning, false);

    const inspected = await inspectProvider("daytona", token);
    assert.equal(inspected.catalogMode, "sandboxes");
    assert.equal(inspected.apiVersion, "v0");
    assert.equal(inspected.account.apiVersion, "v0");
    assert.equal(inspected.account.organizationId, "org_daytona_123");
    assert.deepEqual(inspected.permissions, ["write:sandboxes", "delete:sandboxes"]);
    assert.equal(inspected.keyName, "Evechain Node");
    assert.equal(
      calls.filter(call => call.url === "https://app.daytona.io/api/api-keys/current").length,
      1
    );
    const currentKeyRequest = calls.find(call => call.url === "https://app.daytona.io/api/api-keys/current");
    assert.equal(currentKeyRequest.options.headers?.["X-Daytona-Organization-ID"], "org_daytona_123");
    assert.equal(currentKeyRequest.options.headers?.Authorization, "Bearer " + token);
    assert.ok(calls.every(call => !call.url.startsWith("https://api.daytona.com")));
    assert.equal(inspected.sandboxes.length, 1);
    assert.equal(inspected.sandboxes[0].id, "sbx_daytona_1234");
    assert.equal(inspected.sandboxes[0].vcpus, 1);
    assert.deepEqual(inspected.snapshots.map(item => item.snapshot), ["daytona-vm-small"]);
    assert.deepEqual(inspected.snapshots[0].regionIds, ["eu", "us"]);
    assert.deepEqual(inspected.snapshots[0].regions.map(region => region.id), ["eu"]);
    assert.equal(inspected.snapshots[0].regions[0].name, "Europe");
    assert.ok(calls.some(call => call.url.endsWith("/organizations/org_daytona_123/available-sandbox-classes")));

    const postsBeforeInvalidRegion = calls.filter(call => call.url.endsWith("/sandbox") && call.method === "POST").length;
    await assert.rejects(
      runProviderSessionAction("daytona", token, "createSandbox", {
        snapshot: "daytona-vm-small", target: "us"
      }),
      /no Linux VM sandbox-class quota in that region/
    );
    assert.equal(
      calls.filter(call => call.url.endsWith("/sandbox") && call.method === "POST").length,
      postsBeforeInvalidRegion,
      "A snapshot/region mismatch must be rejected before creating a billable VM"
    );

    const created = await runProviderSessionAction("daytona", token, "createSandbox", {
      snapshot: "daytona-vm-small", target: "eu"
    });
    assert.equal(created.accepted, true);
    assert.equal(created.sandbox.status, "started");
    assert.equal(created.persistent, true);
    assert.equal(created.snapshot, "daytona-vm-small");
    assert.equal(created.target, "eu");
    assert.equal(created.autoPauseInterval, 60);

    const checked = await runProviderSessionAction("daytona", token, "sandboxStatus", "sbx_daytona_1234");
    assert.equal(checked.status, "started");
    const paused = await runProviderSessionAction("daytona", token, "pauseSandbox", "sbx_daytona_1234");
    assert.equal(paused.status, "paused");
    const resumed = await runProviderSessionAction("daytona", token, "resumeSandbox", "sbx_daytona_1234");
    assert.equal(resumed.status, "started");
    const stopped = await runProviderSessionAction("daytona", token, "stopSandbox", "sbx_daytona_1234");
    assert.equal(stopped.status, "stopped");
    const started = await runProviderSessionAction("daytona", token, "startSandbox", "sbx_daytona_1234");
    assert.equal(started.status, "started");
    const deleted = await runProviderSessionAction("daytona", token, "deleteSandbox", "sbx_daytona_1234");
    assert.equal(deleted.deleted, true);
    assert.ok(calls.some(call => call.method === "DELETE"));
    assert.ok(calls.some(call => call.url.endsWith("/sandbox") && call.method === "POST"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona v0 keeps a valid organization key connected when optional VM quota visibility is denied", async () => {
  const originalFetch = globalThis.fetch;
  const token = "daytona_org_key_without_limits_read_123456";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = options.method || "GET";
    calls.push({ target, method });
    assert.equal(target.startsWith("https://app.daytona.io/api/"), true);
    assert.equal(options.headers?.Authorization, "Bearer " + token);
    if (target.endsWith("/organizations")) {
      return Response.json([{ id: "org-no-limits", name: "Evechain Org" }]);
    }
    if (target.endsWith("/api-keys/current")) {
      return Response.json({
        name: "Limited read key",
        value: "daytona_************3456",
        createdAt: "2026-12-09T00:00:00.000Z",
        permissions: ["write:sandboxes", "delete:sandboxes"],
        lastUsedAt: null,
        expiresAt: null,
        userId: "daytona-user"
      });
    }
    if (target.endsWith("/sandbox") && method === "GET") return Response.json([]);
    if (target.endsWith("/regions") || target.endsWith("/shared-regions")) {
      return Response.json([{ id: "us", name: "United States" }]);
    }
    if (target.endsWith("/organizations/org-no-limits/available-sandbox-classes")) {
      return Response.json({ message: "organization role does not permit viewing available compute classes" }, { status: 403 });
    }
    if (target.endsWith("/snapshots?limit=200")) {
      return Response.json({ items: [{
        id: "daytona-vm-small",
        name: "daytona-vm-small",
        general: true,
        state: "active",
        sandboxClass: "linux-vm",
        regionIds: ["us"],
        cpu: 1,
        mem: 2,
        disk: 10
      }] });
    }
    return Response.json({ message: "unexpected route " + method + " " + target }, { status: 404 });
  };

  try {
    const result = await inspectProvider("daytona", token, { apiVersion: "v0" });
    assert.equal(result.apiVersion, "v0");
    assert.equal(result.account.organizationId, "org-no-limits");
    assert.equal(result.canDeleteSandbox, true);
    assert.equal(result.canCreateSandbox, false);
    assert.ok(result.sandboxClassAvailabilityError.includes("available-sandbox-classes request (403 Forbidden)"));
    assert.ok(result.sandboxClassAvailabilityError.includes("organization role does not permit viewing available compute classes"));
    assert.equal(result.account.apiVersion, "v0");
    assert.equal(result.snapshots.length, 0);
    assert.ok(calls.some(call => call.target.endsWith("/api-keys/current")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona dtn project key can explicitly use v0 only when the caller selects v0 compatibility", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_project_key_v0_compatibility_enabled_123";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    assert.equal(target.startsWith("https://app.daytona.io/api/"), true);
    if (target.endsWith("/organizations")) {
      return Response.json([{ id: "org-v0-enabled", name: "Compatible organization" }]);
    }
    if (target.endsWith("/api-keys/current")) {
      assert.equal(options.headers?.["X-Daytona-Organization-ID"], "org-v0-enabled");
      assert.equal(options.headers?.Authorization, "Bearer " + token);
      return Response.json({
        name: "V0-compatible project key",
        value: "dtn_************123",
        createdAt: "2026-12-09T00:00:00.000Z",
        permissions: ["write:sandboxes", "delete:sandboxes"],
        lastUsedAt: null,
        expiresAt: null,
        userId: "user-v0-compat"
      });
    }
    if (target.endsWith("/sandbox")) return Response.json([]);
    if (target.endsWith("/regions") || target.endsWith("/shared-regions")) {
      return Response.json([{ id: "us", name: "United States" }]);
    }
    if (target.endsWith("/organizations/org-v0-enabled/available-sandbox-classes")) {
      return Response.json([{ regionId: "us", sandboxClass: "container" }]);
    }
    if (target.endsWith("/snapshots?limit=200")) return Response.json({ items: [] });
    return Response.json({ message: "unexpected route " + target }, { status: 404 });
  };
  try {
    const result = await inspectProvider("daytona", token, { apiVersion: "v0" });
    assert.equal(result.apiVersion, "v0");
    assert.equal(result.account.organizationId, "org-v0-enabled");
    assert.ok(calls.every(call => call.target.startsWith("https://app.daytona.io/api/")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona v2 project keys authenticate against the v2 API and create Linux sandboxes", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let sandboxState = "started";
  const token = "dtn_test_project_api_key_123456789";
  const sandboxId = "sbx_evechain_123456";
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const method = options.method || "GET";
    calls.push({ url: parsed.toString(), method, headers: options.headers || {}, body: options.body });
    assert.equal(parsed.origin, "https://api.daytona.com");
    assert.equal((options.headers.Authorization || options.headers.authorization), "Bearer " + token);

    if (parsed.pathname === "/api-keys/current" && method === "GET") {
      return Response.json({
        id: "key_daytona_test",
        name: "Evechain node test",
        project_id: "project_daytona_test",
        project_permissions: ["read:sandboxes", "write:sandboxes", "delete:sandboxes", "read:images"],
        expires_at: null,
        revoked_at: null,
        last_used_at: "2026-12-09T00:00:00Z",
        context: { org_id: "org_daytona_test", org_name: "Evechain Test Org", project_name: "Evechain Beta" }
      });
    }
    if (parsed.pathname === "/sandboxes/search" && method === "GET") {
      return Response.json({ items: [] });
    }
    if (parsed.pathname === "/regions" && method === "GET") {
      return Response.json({ items: [{ id: "us-east", name: "US East" }] });
    }
    if (parsed.pathname === "/images/search" && method === "GET") {
      assert.equal(parsed.searchParams.get("class"), "linux");
      assert.equal(parsed.searchParams.get("status"), "ready");
      assert.equal(parsed.searchParams.get("limit"), "200");
      if (parsed.searchParams.get("platform") === "true") {
        return Response.json({ images: [{
          id: "img_ubuntu_2204",
          name: "ubuntu:22.04",
          status: "ready",
          class: "linux",
          region_id: "us-east",
          region_ids: ["us-east"],
          platform: true,
          default: true
        }], next_cursor: null, total: 1, total_relation: "eq" });
      }
      if (parsed.searchParams.get("platform") === "false") {
        return Response.json({ images: [], next_cursor: null, total: 0, total_relation: "eq" });
      }
    }
    if (parsed.pathname === "/sandboxes" && method === "POST") {
      const body = JSON.parse(options.body);
      assert.equal(body.image, "img_ubuntu_2204");
      assert.equal(body.persistent, true);
      assert.equal(body.lifecycle_policy.idle_expiry_seconds, 3600);
      assert.equal(body.lifecycle_policy.on_idle_timeout, "pause");
      assert.equal(body.wait_seconds, 0);
      assert.match(body.name, /^evechain-[a-f0-9]{20}$/);
      assert.equal(body.idempotency_key, body.name);
      assert.equal(body.region_id, "us-east");
      assert.equal(options.headers["x-daytona-region"], undefined);
      return Response.json({
        id: sandboxId,
        name: body.name,
        status: "started",
        image: body.image,
        class: "linux",
        region: "us-east",
        resources: { cpu: 2, memory: 8, disk: 80 }
      }, { status: 201 });
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId && method === "GET") {
      return Response.json({
        id: sandboxId,
        name: "evechain-test",
        status: sandboxState,
        image: "img_ubuntu_2204",
        class: "linux",
        region: "us-east",
        resources: { cpu: 2, memory: 8, disk: 80 }
      });
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId + "/resume" && method === "POST") {
      sandboxState = "started";
      return Response.json({});
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId + "/start" && method === "POST") {
      sandboxState = "started";
      return Response.json({});
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId + "/pause" && method === "POST") {
      sandboxState = "paused";
      return Response.json({});
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId + "/stop" && method === "POST") {
      sandboxState = "stopped";
      return Response.json({});
    }
    if (parsed.pathname === "/sandboxes/" + sandboxId && method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return Response.json({ message: "unexpected request " + method + " " + parsed.pathname }, { status: 404 });
  };

  try {
    const inspected = await inspectProvider("daytona", token);
    assert.equal(inspected.account.apiVersion, "v2");
    assert.equal(inspected.catalogMode, "sandboxes");
    assert.equal(inspected.canCreateSandbox, true);
    assert.equal(inspected.canDeleteSandbox, true);
    assert.equal(inspected.snapshots.length, 1);
    assert.equal(inspected.snapshots[0].snapshot, "ubuntu:22.04");
    assert.deepEqual(inspected.snapshots[0].regions.map(region => region.id), ["us-east"]);

    const created = await runProviderSessionAction("daytona", token, "createSandbox", {
      snapshot: "ubuntu:22.04",
      target: "us-east"
    });
    assert.equal(created.accepted, true);
    assert.equal(created.sandbox.id, sandboxId);
    assert.equal(created.sandbox.status, "started");
    assert.equal(created.persistent, true);

    const paused = await runProviderSessionAction("daytona", token, "pauseSandbox", sandboxId);
    assert.equal(paused.status, "paused");
    const resumed = await runProviderSessionAction("daytona", token, "resumeSandbox", sandboxId);
    assert.equal(resumed.status, "started");
    const stopped = await runProviderSessionAction("daytona", token, "stopSandbox", sandboxId);
    assert.equal(stopped.status, "stopped");
    const started = await runProviderSessionAction("daytona", token, "startSandbox", sandboxId);
    assert.equal(started.status, "started");
    const deleted = await runProviderSessionAction("daytona", token, "deleteSandbox", sandboxId);
    assert.equal(deleted.deleted, true);

    assert.ok(calls.some(call => call.url.includes("/sandboxes/search")));
    const imageSearchCalls = calls.filter(call => new URL(call.url).pathname === "/images/search");
    assert.equal(imageSearchCalls.length, 4);
    assert.ok(imageSearchCalls.some(call => new URL(call.url).searchParams.get("platform") === "true"));
    assert.ok(imageSearchCalls.some(call => new URL(call.url).searchParams.get("platform") === "false"));
    assert.ok(imageSearchCalls.every(call => {
      const query = new URL(call.url).searchParams;
      return query.get("class") === "linux" && query.get("status") === "ready" && query.get("limit") === "200";
    }));
    assert.equal(calls.some(call => new URL(call.url).pathname === "/images"), false);
    assert.ok(calls.some(call => call.method === "POST" && new URL(call.url).pathname === "/sandboxes"));
    assert.ok(calls.every(call => !call.url.startsWith("https://app.daytona.io/api")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona refuses masked project-key prefixes before making an API request", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ message: "should not be requested" }, { status: 500 });
  };
  try {
    await assert.rejects(
      inspectProvider("daytona", "dtn_abcd123456789012345678..."),
      error => {
        assert.match(error.message, /masked Daytona key-list prefix/);
        assert.match(error.message, /one-time Project API Key creation dialog/);
        return true;
      }
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona automatic mode falls back to v0 when a v0-synced dtn project key is rejected by v2", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_project_key_with_v0_sync_enabled_123456";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const method = options.method || "GET";
    calls.push({ url: parsed.toString(), method, headers: options.headers || {} });

    if (parsed.origin === "https://api.daytona.com") {
      assert.equal(options.headers.Authorization, "Bearer " + token);
      if (parsed.pathname === "/api-keys/current" || parsed.pathname === "/sandboxes/search") {
        return Response.json({ code: "UNAUTHORIZED", message: "unauthorized" }, { status: 401 });
      }
      return Response.json({ message: "unexpected v2 route" }, { status: 404 });
    }

    assert.equal(parsed.origin, "https://app.daytona.io");
    assert.equal(parsed.pathname.startsWith("/api/"), true);
    assert.equal(options.headers.Authorization, "Bearer " + token);

    if (parsed.pathname === "/api/organizations") {
      return Response.json([{ id: "org-sync-v0", name: "Synced Daytona organization" }]);
    }
    if (parsed.pathname === "/api/api-keys/current") {
      assert.equal(options.headers["X-Daytona-Organization-ID"], "org-sync-v0");
      return Response.json({
        name: "V2 project key synced to v0",
        value: "dtn_*************3456",
        createdAt: "2026-12-09T00:00:00.000Z",
        permissions: ["write:sandboxes", "delete:sandboxes"],
        lastUsedAt: "2026-12-09T09:30:00.000Z",
        expiresAt: null,
        userId: "daytona-user-123"
      });
    }
    if (parsed.pathname === "/api/sandbox" && method === "GET") return Response.json([]);
    if (parsed.pathname === "/api/regions" || parsed.pathname === "/api/shared-regions") {
      return Response.json([{ id: "eu", name: "Europe" }]);
    }
    if (parsed.pathname === "/api/organizations/org-sync-v0/available-sandbox-classes") {
      return Response.json([{ regionId: "eu", sandboxClass: "linux-vm" }]);
    }
    if (parsed.pathname === "/api/snapshots" && parsed.searchParams.get("limit") === "200") {
      return Response.json({ items: [{
        id: "snapshot-vm-small",
        name: "daytona-vm-small",
        general: true,
        state: "active",
        sandboxClass: "linux-vm",
        regionIds: ["eu"],
        cpu: 1,
        mem: 1,
        disk: 3
      }] });
    }
    return Response.json({ message: "unexpected v0 route " + parsed.pathname }, { status: 404 });
  };

  try {
    const result = await inspectProvider("daytona", token);
    assert.equal(result.apiVersion, "v0");
    assert.equal(result.account.apiVersion, "v0");
    assert.equal(result.account.organizationId, "org-sync-v0");
    assert.equal(result.keyName, "V2 project key synced to v0");
    assert.equal(result.canCreateSandbox, true);
    assert.equal(result.canDeleteSandbox, true);
    assert.ok(calls.some(call => call.url === "https://api.daytona.com/api-keys/current"));
    assert.ok(calls.some(call => call.url === "https://api.daytona.com/sandboxes/search?limit=100"));
    assert.ok(calls.some(call => call.url === "https://app.daytona.io/api/api-keys/current"));
    assert.ok(calls.every(call =>
      call.url.startsWith("https://api.daytona.com") || call.url.startsWith("https://app.daytona.io/api/")
    ));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona v2 falls back to the sandbox API when current-key introspection rejects the request", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_test_key_introspection_unauthorized_but_sandbox_ok";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const method = options.method || "GET";
    calls.push({ path: parsed.pathname, method });
    assert.equal(parsed.origin, "https://api.daytona.com");
    assert.equal((options.headers.Authorization || options.headers.authorization), "Bearer " + token);
    if (parsed.pathname === "/api-keys/current") {
      return Response.json({ code: "UNAUTHORIZED", message: "unauthorized" }, { status: 401 });
    }
    if (parsed.pathname === "/sandboxes/search") return Response.json({ items: [] });
    if (parsed.pathname === "/regions") {
      return Response.json({ items: [{ id: "us-east", name: "US East" }] });
    }
    if (parsed.pathname === "/images/search") {
      assert.equal(parsed.searchParams.get("class"), "linux");
      assert.equal(parsed.searchParams.get("status"), "ready");
      assert.equal(parsed.searchParams.get("limit"), "200");
      if (parsed.searchParams.get("platform") === "true") {
        return Response.json({ images: [{
          id: "img_ubuntu_2404",
          name: "ubuntu:24.04",
          status: "ready",
          class: "linux",
          region_ids: ["us-east"],
          platform: true,
          default: true
        }], next_cursor: null });
      }
      if (parsed.searchParams.get("platform") === "false") {
        return Response.json({ images: [], next_cursor: null });
      }
    }
    return Response.json({ message: "unexpected route " + method + " " + parsed.pathname }, { status: 404 });
  };

  try {
    // Leading/trailing spaces and line breaks from a paste must be trimmed
    // before the API generation is inferred from the normalized dtn_ token.
    const result = await inspectProvider("daytona", " \n" + token + "\n ");
    assert.equal(result.apiVersion, "v2");
    assert.equal(result.account.apiVersion, "v2");
    assert.equal(result.account.project, "Daytona project");
    assert.equal(result.introspectionUnavailable, true);
    assert.match(result.introspectionWarning, /accepted this key for sandbox access/);
    assert.equal(result.account.sandboxAccess, true);
    assert.equal(result.snapshots.length, 1);
    assert.equal(result.snapshots[0].snapshot, "ubuntu:24.04");
    assert.equal(calls.filter(call => call.path === "/api-keys/current").length, 1);
    assert.ok(calls.some(call => call.path === "/sandboxes/search"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona v2 connection remains verifiable without read:images and reports the exact missing scope", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_test_project_api_key_without_image_read";
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.origin, "https://api.daytona.com");
    assert.equal((options.headers.Authorization || options.headers.authorization), "Bearer " + token);
    if (parsed.pathname === "/api-keys/current") return Response.json({
      id: "key_daytona_test",
      name: "Restricted test key",
      project_id: "project_daytona_test",
      project_permissions: ["read:sandboxes", "write:sandboxes", "delete:sandboxes"],
      expires_at: null,
      revoked_at: null,
      context: { org_id: "org_daytona_test", org_name: "Evechain Test Org", project_name: "Evechain Beta" }
    });
    if (parsed.pathname === "/sandboxes/search") return Response.json({ items: [] });
    if (parsed.pathname === "/regions") return Response.json({ items: [{ id: "us-east", name: "US East" }] });
    if (parsed.pathname === "/images") {
      return Response.json({ code: "MISSING_PROJECT_PERMISSION", message: "missing required project permission: read:images" }, { status: 403 });
    }
    return Response.json({ message: "unexpected route" }, { status: 404 });
  };
  try {
    const result = await inspectProvider("daytona", token);
    assert.equal(result.account.apiVersion, "v2");
    assert.equal(result.sandboxes.length, 0);
    assert.equal(result.snapshots.length, 0);
    assert.match(result.imageCatalogError, /read:images/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Daytona v2 reports credentials rejected by both introspection and sandbox access", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_revoked_or_wrong_project_key_123456";
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    assert.equal((options.headers.Authorization || options.headers.authorization), "Bearer " + token);
    if (parsed.origin === "https://api.daytona.com" &&
        (parsed.pathname === "/api-keys/current" || parsed.pathname === "/sandboxes/search")) {
      return Response.json({ code: "UNAUTHORIZED", message: "unauthorized" }, { status: 401 });
    }
    if (parsed.origin === "https://app.daytona.io" && parsed.pathname === "/api/organizations") {
      return Response.json({ message: "unauthorized" }, { status: 401 });
    }
    return Response.json({ message: "unexpected route" }, { status: 404 });
  };
  try {
    await assert.rejects(
      inspectProvider("daytona", token),
      error => {
        assert.equal(error.status, 401);
        assert.match(error.message, /rejected this project key on both \/api-keys\/current and \/sandboxes\/search/);
        assert.match(error.message, /not a permission-scope failure/);
        assert.ok(error.message.includes("Evechain request diagnostics: HTTPS host api.daytona.com"));
        assert.match(error.message, /Authorization Bearer header attached/);
        assert.match(error.message, /credential type v2-project/);
        assert.ok(error.message.includes("dtn_ prefix passed"));
        assert.ok(error.message.includes("ellipsis/mask not detected"));
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Linode token inspection returns account, regions and instance types", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/account")) return Response.json({ email: "ops@example.test", active: true });
    if (String(url).includes("/regions")) return Response.json({ data: [{ id: "us-east", label: "Newark", status: "ok" }] });
    if (String(url).includes("/linode/types")) return Response.json({ data: [{ id: "g6-standard-2", label: "Linode 2GB", vcpus: 1, memory: 2048, disk: 50000, price: { monthly: 12, hourly: 0.018 }}] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("linode", "linode-test-token-12345");
    assert.equal(result.name, "Akamai Cloud (Linode)");
    assert.equal(result.account.email, "ops@example.test");
    assert.equal(result.regions[0].id, "us-east");
    assert.equal(result.plans[0].vcpus, 1);
    assert.ok(calls.every(call => call.options.headers.Authorization === "Bearer linode-test-token-12345"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("UpCloud token inspection returns account, public zones and server plans", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer ucat_test_token_123456");
    if (String(url).endsWith("/account")) return Response.json({ account: { username: "evechain-test", credits: "0" } });
    if (String(url).endsWith("/zone")) return Response.json({ zones: { zone: [{ id: "de-fra1", description: "Frankfurt", public: "yes" }] } });
    if (String(url).endsWith("/plan")) return Response.json({ plans: { plan: [{ name: "1xCPU-2GB", core_number: "1", memory_amount: "2048", storage_size: "25" }] } });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("upcloud", "ucat_test_token_123456");
    assert.equal(result.account.account, "evechain-test");
    assert.equal(result.regions[0].id, "de-fra1");
    assert.equal(result.plans[0].memoryMb, 2048);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Scaleway token inspection checks access and aggregates available zones", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    assert.equal(options.headers["X-Auth-Token"], "scw-test-token-123456");
    if (String(url).includes("/servers")) return Response.json({ servers: [] });
    if (String(url).includes("/server-types")) return Response.json({ server_types: [{ name: "DEV1-S", ncpus: 2, ram: 2147483648, volumes: [{ min_size: 20 }] }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("scaleway", "scw-test-token-123456");
    assert.equal(result.provider, "scaleway");
    assert.ok(result.regions.length > 0);
    assert.equal(result.plans[0].id, "DEV1-S");
    assert.ok(calls.length >= 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Gcore connection lists projects, KVM regions and project instance flavours", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.headers.authorization, "gcore-read-token-12345");
    if (String(url).endsWith("/cloud/v1/projects")) return Response.json({
      count: 1,
      results: [{ id: 77, name: "Evechain project", is_default: true }]
    });
    if (String(url).endsWith("/cloud/v1/regions")) return Response.json({
      count: 2,
      results: [
        { id: 11, display_name: "Luxembourg", has_kvm: true, state: "ACTIVE" },
        { id: 12, display_name: "Edge only", has_kvm: false, state: "ACTIVE" }
      ]
    });
    if (String(url).endsWith("/cloud/v1/projects/77/instances/flavors")) return Response.json({
      count: 1,
      results: [{ name: "g2-standard-2-4", vcpus: 2, ram_mib: 4096, region_id: 11, available: true }]
    });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("gcore", "gcore-read-token-12345");
    assert.equal(result.account.account, "Evechain project");
    assert.equal(result.regions[0].id, "11");
    assert.equal(result.regions.length, 1);
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(result.plans[0].memoryMb, 4096);
    assert.equal(result.plans[0].diskGb, null);
    assert.equal(result.plans[0].priceMonthly, null);
    assert.equal(calls.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Hostinger exposes existing account VPS inventory without claiming public plan provisioning", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.headers.authorization, "Bearer hostinger-api-read-token");
    return Response.json({ data: [{ id: "vm-1", hostname: "evechain-test-vm", region: "us-east", vcpu: 2, ram_mb: 4096, disk_gb: 80 }] });
  };
  try {
    const result = await inspectProvider("hostinger", "hostinger-api-read-token");
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.plans[0].name, "evechain-test-vm");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Contabo JSON credentials are exchanged and account inventory is read without persistence", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/protocol/openid-connect/token")) return Response.json({ access_token: "contabo-read-access" });
    assert.equal(options.headers.authorization, "Bearer contabo-read-access");
    return Response.json({ data: [{ instanceId: 145607, displayName: "Cloud VPS 10", productId: "VPS M", cpuCores: 4, ramMb: 8192, diskMb: 102400, region: "EU", regionName: "Germany" }] });
  };
  try {
    const result = await inspectProvider("contabo", JSON.stringify({
      clientId: "test-client", clientSecret: "test-secret", apiUser: "eve@example.test", apiPassword: "test-password"
    }));
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.plans[0].vcpus, 4);
    assert.equal(result.plans[0].memoryMb, 8192);
    assert.equal(result.plans[0].diskGb, 100);
    assert.equal(calls.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("DigitalOcean connection uses a bearer token and reads droplet sizes", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer do-test-token-123456");
    if (String(url).endsWith("/account")) return Response.json({ account: { uuid: "do-account-1", email: "ops@example.test" } });
    if (String(url).includes("/regions")) return Response.json({ regions: [{ slug: "nyc1", name: "New York", available: true }] });
    if (String(url).includes("/sizes")) return Response.json({ sizes: [{ slug: "s-1vcpu-1gb", description: "Basic 1 GB", vcpus: 1, memory: 1024, disk: 25, price_monthly: 6, available: true }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("digitalocean", "do-test-token-123456");
    assert.equal(result.account.account, "do-account-1");
    assert.equal(result.regions[0].id, "nyc1");
    assert.equal(result.plans[0].vcpus, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("Hetzner connection reads account servers, locations and current server types", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer hetzner-read-token-123");
    if (String(url).includes("/servers")) return Response.json({ meta: { pagination: { total_entries: 2 } } });
    if (String(url).includes("/locations")) return Response.json({ locations: [{ name: "fsn1", description: "Falkenstein" }] });
    if (String(url).includes("/server_types")) return Response.json({ server_types: [{
      name: "cx22", description: "CX22", cores: 2, memory: 4, disk: 40, deprecated: false,
      prices: [{ price_monthly: { gross: "4.99" } }]
    }] });
    if (String(url).includes("/images")) return Response.json({ images: [{ id: 1, name: "ubuntu-24.04" }] });
    if (String(url).endsWith("/pricing")) return Response.json({
      pricing: {
        currency: "EUR",
        server_types: [{
          name: "cx22",
          prices: [{
            location: "fsn1",
            price_monthly: { gross: "4.99" },
            price_hourly: { gross: "0.008" }
          }]
        }]
      }
    });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("hetzner", "hetzner-read-token-123");
    assert.equal(result.regions[0].id, "fsn1");
    assert.equal(result.plans[0].memoryGb, 4);
    assert.equal(result.currency, "EUR");
    assert.equal(result.plans[0].prices[0].monthly, 4.99);
  } finally { globalThis.fetch = originalFetch; }
});

test("Vultr connection reads account identity, active regions and priced compute plans", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer vultr-read-token-12345");
    if (String(url).endsWith("/account")) return Response.json({ account: { name: "Eve test account", email: "ops@example.test" } });
    if (String(url).endsWith("/regions")) return Response.json({ regions: [{ id: "ewr", city: "Newark", country: "US", status: "active" }] });
    if (String(url).endsWith("/plans")) return Response.json({ plans: [{ id: "vc2-1c-1gb", name: "Cloud Compute", type: "vc2", vcpu_count: 1, ram: 1024, disk: 25, monthly_cost: 6 }] });
    if (String(url).endsWith("/os")) return Response.json({ os: [{ id: 2284, name: "Ubuntu 24.04 x64" }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("vultr", "vultr-read-token-12345");
    assert.equal(result.regions[0].id, "ewr");
    assert.equal(result.plans[0].priceMonthly, 6);
  } finally { globalThis.fetch = originalFetch; }
});

test("Cherry Servers uses documented team, region and virtual-plan response fields", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.authorization, "Bearer cherry-read-token-123");
    if (String(url).includes("/teams?")) return Response.json([{ id: 17, name: "Evechain team" }]);
    if (String(url).includes("/regions")) return Response.json([{ id: 1, name: "Germany", slug: "DE-FRA", location: "Frankfurt" }]);
    if (String(url).includes("/teams/17/plans")) return Response.json([{
      id: 4, slug: "cloud-small", title: "Cloud Small", type: "virtual", disabled: false,
      specs: { vcpus: { value: 2, unit: "vCPU" }, memory: { value: 4, unit: "GB" }, storage: { value: 60, unit: "GB" } },
      pricing: [{ unit: "Monthly", price: 12, currency: "EUR" }],
      available_regions: [{ slug: "DE-FRA", name: "Germany" }]
    }]);
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("cherry", "cherry-read-token-123");
    assert.equal(result.account.teamId, 17);
    assert.equal(result.regions[0].id, "DE-FRA");
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(result.plans[0].memoryMb, 4096);
    assert.equal(result.plans[0].diskGb, 60);
    assert.equal(result.plans[0].priceMonthly, 12);
  } finally { globalThis.fetch = originalFetch; }
});

test("Leaseweb reads authenticated Public Cloud regions and their instance types", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers["X-LSW-Auth"], "leaseweb-read-token-123");
    if (String(url).includes("/regions")) return Response.json({ regions: [{ name: "eu-west-3", location: "Paris" }] });
    if (String(url).includes("/instanceTypes")) return Response.json({ instanceTypes: [{
      name: "lsw.m3.large",
      resources: { cpu: { value: 2, unit: "vCPU" }, memory: { value: 7, unit: "GiB" } },
      minDiskSize: 80,
      prices: { hourly: "0.01", monthly: "19.00" },
      storageTypes: ["CENTRAL"]
    }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("leaseweb", "leaseweb-read-token-123");
    assert.equal(result.regions[0].id, "eu-west-3");
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(result.plans[0].memoryMb, 7168);
    assert.equal(result.plans[0].diskGb, 80);
    assert.equal(result.plans[0].priceMonthly, "19.00");
  } finally { globalThis.fetch = originalFetch; }
});

test("Kamatera API key exchange and read-only catalogue calls work without creating a server", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/service/authenticate")) {
      assert.equal(options.headers["content-type"], "application/json");
      assert.deepEqual(JSON.parse(options.body), { clientId: "kamatera-client", secret: "kamatera-secret" });
      return Response.json({ authentication: "kamatera-session", expires: 1765393200 });
    }
    assert.equal(options.headers.authorization, "Bearer kamatera-session");
    if (String(url).endsWith("/service/servers")) return Response.json([{ id: "existing-1", datacenter: "US" }]);
    if (String(url).endsWith("/service/server")) return Response.json({
      datacenter: { US: "United States", DE: "Germany" },
      cpu: ["1B", "2B"],
      ram: { B: [2048, 4096] }
    });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("kamatera", JSON.stringify({ clientId: "kamatera-client", secret: "kamatera-secret" }));
    assert.equal(result.account.existingServers, 1);
    assert.equal(result.regions.length, 2);
    assert.equal(result.plans.length, 4);
    assert.ok(calls.every(call => call.options.method !== "POST" || String(call.url).endsWith("/service/authenticate")));
  } finally { globalThis.fetch = originalFetch; }
});

test("Exoscale request signatures and instance type fields match the documented API format", async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  const secret = "exoscale-test-secret";
  globalThis.fetch = async (url, options) => {
    seen.push({ url: String(url), options });
    const auth = options.headers.authorization;
    assert.match(auth, /^EXO2-HMAC-SHA256 credential=exoscale-test-key,expires=/);
    const expiryMatch = /expires=([0-9]+)/.exec(auth);
    assert.ok(expiryMatch, "Exoscale authorization must include an expiry");
    const expiry = expiryMatch[1];
    const pathname = new URL(String(url)).pathname;
    const signedParts = "GET " + pathname + String.fromCharCode(10, 10, 10, 10) + expiry;
    const expected = createHmac("sha256", secret).update(signedParts).digest("base64");
    assert.equal(auth.match(/signature=([^,]+)/)[1], expected);
    if (pathname.endsWith("/instance")) return Response.json({ instances: [] });
    if (pathname.endsWith("/zone")) return Response.json({ zones: [{ name: "ch-gva-2", description: "Geneva" }] });
    if (pathname.endsWith("/instance-type")) return Response.json({ "instance-types": [{ id: "standard.small", family: "standard", size: "small", cpus: 2, memory: 4, zones: ["ch-gva-2"] }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("exoscale", JSON.stringify({ key: "exoscale-test-key", secret, zone: "ch-gva-2" }));
    assert.equal(result.regions[0].id, "ch-gva-2");
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(result.plans[0].memoryMb, 4096);
    assert.equal(seen.length, 3);
  } finally { globalThis.fetch = originalFetch; }
});

test("Atlantic.Net authenticates signed requests and normalizes documented VM and location response sets", async () => {
  const originalFetch = globalThis.fetch;
  const secret = "atlantic-test-secret";
  const calls = [];
  globalThis.fetch = async url => {
    const parsed = new URL(String(url));
    calls.push(parsed.searchParams.get("Action"));
    const action = parsed.searchParams.get("Action");
    const timestamp = parsed.searchParams.get("Timestamp");
    const guid = parsed.searchParams.get("Rndguid");
    const expected = createHmac("sha256", secret).update(timestamp + guid).digest("base64");
    assert.equal(parsed.searchParams.get("Signature"), expected);
    if (action === "list-instances") return Response.json({
      "list-instancesresponse": {
        instancesSet: {
          "1item": { InstanceId: "145607", vm_cpu_req: "1", vm_ram_req: "1024", vm_disk_req: "40", vm_name: "atlantic-1", vm_plan_name: "G2.1GB", rate_per_hr: "0.0341", vm_status: "RUNNING" },
          item: { InstanceId: "153979", vm_cpu_req: "2", vm_ram_req: "4096", vm_disk_req: "100", vm_name: "atlantic-2", vm_plan_name: "G2.4GB", rate_per_hr: "0.0547", vm_status: "RUNNING" }
        },
        requestid: guid
      }
    });
    if (action === "list-locations") return Response.json({
      "list-locationsresponse": {
        KeysSet: {
          "1item": { location_code: "USCENTRAL1", location_name: "USA-Central-1", description: "Dallas, TX" },
          "2item": { location_code: "USEAST1", location_name: "USA-East-1", description: "Ashburn, VA" }
        },
        requestid: guid
      }
    });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("atlantic", JSON.stringify({ accessKey: "atlantic-key", privateKey: secret }));
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.plans.length, 2);
    assert.equal(result.plans[0].vcpus, 1);
    assert.equal(result.plans[1].memoryMb, 4096);
    assert.equal(result.plans[1].diskGb, 100);
    assert.equal(result.plans[0].priceHourly, "0.0341");
    assert.equal(result.plans[0].priceMonthly, null);
    assert.equal(result.regions[0].id, "USCENTRAL1");
    assert.equal(result.regions[1].name, "Ashburn, VA");
    assert.deepEqual(calls, ["list-instances", "list-instances", "list-locations"]);
  } finally { globalThis.fetch = originalFetch; }
});

test("OVHcloud request signature uses the documented application secret, consumer key and URL", async () => {
  const originalFetch = globalThis.fetch;
  const appSecret = "ovh-app-secret";
  const consumerKey = "ovh-consumer-key";
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith("/1.0/auth/time")) return new Response("123456", { status: 200 });
    const expected = "$1$" + createHash("sha1").update(appSecret + "+" + consumerKey + "+GET+" + String(url) + "++123456").digest("hex");
    assert.equal(options.headers["X-Ovh-Signature"], expected);
    assert.equal(options.headers["X-Ovh-Application"], "ovh-app-key");
    assert.equal(options.headers["X-Ovh-Consumer"], consumerKey);
    if (String(url).endsWith("/1.0/vps")) return Response.json(["vps-1"]);
    return Response.json({ model: "vps-1", name: "OVH VPS", region: "GRA", vcore: 2, memory: 4096, disk: 40 });
  };
  try {
    const result = await inspectProvider("ovhcloud", JSON.stringify({
      applicationKey: "ovh-app-key", applicationSecret: appSecret, consumerKey
    }));
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(result.regions[0].id, "GRA");
  } finally { globalThis.fetch = originalFetch; }
});

test("IONOS Cloud Basic Auth reads datacentre and server inventory", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.headers.authorization, "Basic " + btoa("evechain-api:ionos-api-password"));
    return Response.json({ items: [{
      id: "dc-1",
      properties: { name: "Evechain DC", location: "de/fra" },
      entities: { servers: { items: [{ id: "server-1", properties: { name: "node-vm", cores: 4, ram: 8192, bootVolume: { size: 80 } } }] } }
    }] });
  };
  try {
    const result = await inspectProvider("ionos", JSON.stringify({ username: "evechain-api", password: "ionos-api-password" }));
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.regions[0].id, "de/fra");
    assert.equal(result.plans[0].vcpus, 4);
  } finally { globalThis.fetch = originalFetch; }
});

test("AWS signed Query API reads account identity, regions and EC2 instance types", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    assert.match(options.headers.authorization, /^AWS4-HMAC-SHA256 /);
    const host = new URL(String(url)).hostname;
    if (host.startsWith("sts.")) return new Response("<GetCallerIdentityResponse><Account>123456789012</Account><Arn>arn:aws:iam::123456789012:user/eve</Arn></GetCallerIdentityResponse>", { status: 200 });
    const body = String(options.body);
    if (body.includes("Action=DescribeRegions")) return new Response("<DescribeRegionsResponse><regionName>us-east-1</regionName><regionName>eu-west-1</regionName></DescribeRegionsResponse>", { status: 200 });
    return new Response("<DescribeInstanceTypesResponse><instanceTypeSet><item><instanceType>t3.micro</instanceType><supportedUsageClasses><item>on-demand</item></supportedUsageClasses><supportedRootDeviceTypes><item>ebs</item></supportedRootDeviceTypes><vcpuInfo><defaultVCpus>2</defaultVCpus></vcpuInfo><memoryInfo><sizeInMiB>1024</sizeInMiB></memoryInfo></item></instanceTypeSet></DescribeInstanceTypesResponse>", { status: 200 });
  };
  try {
    const result = await inspectProvider("aws", JSON.stringify({ accessKeyId: "AKIATEST", secretAccessKey: "aws-test-secret", region: "us-east-1" }));
    assert.equal(result.account.account, "123456789012");
    assert.equal(result.regions[0].id, "us-east-1");
    assert.equal(result.plans[0].id, "t3.micro");
    assert.equal(calls.length, 3);
  } finally { globalThis.fetch = originalFetch; }
});

test("Google Cloud service-account credentials exchange a read-only token and list VM sizes", async () => {
  const originalFetch = globalThis.fetch;
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const serviceAccount = { project_id: "evechain-test", client_email: "eve-svc@example.test", private_key: privateKeyPem };
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("oauth2.googleapis.com/token")) {
      assert.equal(options.method, "POST");
      return Response.json({ access_token: "google-read-token" });
    }
    assert.equal(options.headers.authorization, "Bearer google-read-token");
    if (String(url).includes("/zones")) return Response.json({ items: [{ name: "us-central1-a", description: "us-central1-a" }] });
    if (String(url).includes("/aggregated/machineTypes")) return Response.json({ items: { "zones/us-central1-a": {
      machineTypes: [{ name: "e2-micro", guestCpus: 2, memoryMb: 1024 }]
    } } });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("google-cloud", JSON.stringify(serviceAccount));
    assert.equal(result.account.project, "evechain-test");
    assert.equal(result.regions[0].id, "us-central1-a");
    assert.equal(result.plans[0].id, "e2-micro");
  } finally { globalThis.fetch = originalFetch; }
});

test("Oracle Cloud API request signing lists availability domains and compute shapes", async () => {
  const originalFetch = globalThis.fetch;
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const credentials = {
    tenancy: "ocid1.tenancy.test", user: "ocid1.user.test", fingerprint: "aa:bb:cc",
    privateKey: privateKeyPem, region: "us-ashburn-1", compartmentId: "ocid1.compartment.test"
  };
  globalThis.fetch = async (url, options) => {
    assert.match(options.headers.authorization, /^Signature version="1"/);
    if (String(url).includes("/availabilityDomains")) return Response.json([{ name: "Uocm:US-ASHBURN-AD-1" }]);
    if (String(url).includes("/shapes")) return Response.json({ items: [{ shape: "VM.Standard.A1.Flex", ocpus: 1, memoryInGB: 6 }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("oracle", JSON.stringify(credentials));
    assert.equal(result.account.account, "ocid1.tenancy.test");
    assert.equal(result.regions.length, 1);
    assert.equal(result.plans[0].memoryMb, 6144);
  } finally { globalThis.fetch = originalFetch; }
});

test("Azure service principal reads subscription regions and Resource SKUs", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("login.microsoftonline.com")) {
      assert.equal(options.method, "POST");
      return Response.json({ access_token: "azure-read-token" });
    }
    assert.equal(options.headers.authorization, "Bearer azure-read-token");
    if (String(url).includes("/locations?")) return Response.json({ value: [{ name: "eastus", displayName: "East US", metadata: { regionType: "Physical" } }] });
    if (String(url).includes("/providers/Microsoft.Compute/skus?")) return Response.json({ value: [{
      name: "Standard_B1s",
      resourceType: "virtualMachines",
      locations: ["eastus"],
      restrictions: [],
      capabilities: [
        { name: "vCPUs", value: "1" },
        { name: "MemoryGB", value: "1" }
      ]
    }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("azure", JSON.stringify({
      tenantId: "tenant-id", clientId: "client-id", clientSecret: "client-secret", subscriptionId: "subscription-id"
    }));
    assert.equal(result.regions[0].id, "eastus");
    assert.equal(result.plans[0].id, "Standard_B1s@eastus");
    assert.equal(result.plans[0].memoryMb, 1024);
  } finally { globalThis.fetch = originalFetch; }
});

test("Kaggle authenticates the supplied API key and lists the connected user's notebooks", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const credentials = { username: "judeibor", key: "test-kaggle-api-key" };
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.method, "POST");
    assert.equal(options.headers.authorization, "Basic " + Buffer.from(credentials.username + ":" + credentials.key).toString("base64"));
    if (String(url).endsWith("/api.v1.DiagnosticsService/Hello")) {
      assert.deepEqual(JSON.parse(options.body), {});
      return Response.json({ userName: "judeibor" });
    }
    if (String(url).endsWith("/kernels.KernelsApiService/ListKernels")) {
      const payload = JSON.parse(options.body);
      assert.equal(payload.user, "judeibor");
      assert.equal(payload.group, "PROFILE");
      assert.ok([1, 100].includes(payload.pageSize));
      return Response.json({ kernels: [
        { ref: "another-user/shared-notebook", author: "another-user", slug: "shared-notebook", title: "Shared notebook" },
        {
          ref: "judeibor/notebook4cbeae0222",
          author: "judeibor",
          slug: "notebook4cbeae0222",
          title: "Evechain notebook",
          language: "python",
          currentVersionNumber: 4,
          isPrivate: true
        }
      ] });
    }
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("kaggle", JSON.stringify(credentials));
    assert.equal(result.name, "Kaggle Compute");
    assert.equal(result.catalogMode, "notebooks");
    assert.equal(result.account.username, "judeibor");
    assert.equal(result.notebooks.length, 1);
    assert.equal(result.notebooks[0].ref, "judeibor/notebook4cbeae0222");
    assert.equal(result.notebooks[0].url, "https://www.kaggle.com/code/judeibor/notebook4cbeae0222");
    assert.equal(result.notebooks[0].isPrivate, true);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Kaggle also accepts the current bearer API access-token format", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    assert.equal(options.headers.authorization, "Bearer test-kaggle-access-token");
    if (String(url).endsWith("/api.v1.DiagnosticsService/Hello")) {
      assert.deepEqual(JSON.parse(options.body), {});
      return Response.json({ userName: "judeibor" });
    }
    const payload = JSON.parse(options.body);
    assert.equal(payload.user, "judeibor");
    return Response.json({ kernels: [{ ref: "judeibor/notebook4cbeae0222", author: "judeibor", title: "Evechain notebook" }] });
  };
  try {
    const result = await inspectProvider("kaggle", JSON.stringify({
      username: "judeibor",
      token: "test-kaggle-access-token"
    }));
    assert.equal(result.account.username, "judeibor");
    assert.equal(result.notebooks.length, 1);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Kaggle rejects a username that does not belong to the authenticated API token", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.kaggle.com/v1/api.v1.DiagnosticsService/Hello");
    assert.equal(options.headers.authorization, "Bearer test-kaggle-access-token");
    return Response.json({ userName: "actual-kaggle-owner" });
  };
  try {
    await assert.rejects(
      inspectProvider("kaggle", JSON.stringify({
        username: "judeibor",
        token: "test-kaggle-access-token"
      })),
      /belongs to "actual-kaggle-owner".*connected username is "judeibor"/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Kaggle starts a notebook session and returns live session status without provisioning a VPS", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const credentials = JSON.stringify({ username: "judeibor", key: "test-kaggle-api-key" });
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.method, "POST");
    if (String(url).endsWith("/api.v1.DiagnosticsService/Hello")) {
      assert.deepEqual(JSON.parse(options.body), {});
      return Response.json({ userName: "judeibor" });
    }
    if (String(url).endsWith("/kernels.KernelsApiService/GetKernel")) {
      assert.deepEqual(JSON.parse(options.body), { userName: "judeibor", kernelSlug: "notebook4cbeae0222" });
      return Response.json({ metadata: {
        language: "python",
        kernelType: "notebook",
        dockerImage: "kaggle/python",
        machineShape: "",
        enableInternet: true
      } });
    }
    if (String(url).endsWith("/kernels.KernelsApiService/CreateKernelSession")) {
      assert.deepEqual(JSON.parse(options.body), {
        slug: "judeibor/notebook4cbeae0222",
        language: "python",
        kernelType: "notebook",
        dockerImage: "kaggle/python",
        machineShape: "",
        enableInternet: true
      });
      return Response.json({ name: "operations/kaggle-session-1" });
    }
    if (String(url).endsWith("/kernels.KernelsApiService/GetKernelSessionStatus")) {
      assert.deepEqual(JSON.parse(options.body), { userName: "judeibor", kernelSlug: "notebook4cbeae0222" });
      return Response.json({ status: 1, failureMessage: "" });
    }
    return Response.json({}, { status: 404 });
  };
  try {
    const started = await runProviderSessionAction("kaggle", credentials, "startSession", "https://www.kaggle.com/code/judeibor/notebook4cbeae0222/edit");
    assert.equal(started.status, "START_REQUESTED");
    assert.equal(started.operation, "operations/kaggle-session-1");
    const status = await runProviderSessionAction("kaggle", credentials, "sessionStatus", "judeibor/notebook4cbeae0222");
    assert.equal(status.status, "RUNNING");
    assert.equal(calls.length, 5);
    await assert.rejects(
      runProviderSessionAction("kaggle", credentials, "startSession", "another-user/private-notebook"),
      /For safety/
    );
    assert.equal(calls.length, 6, "non-owned notebooks must be rejected before reading or starting the notebook");
  } finally {
    globalThis.fetch = originalFetch;
  }
});



test("Daytona v2 image search follows next_cursor pages", async () => {
  const originalFetch = globalThis.fetch;
  const token = "dtn_test_image_search_pagination_123456";
  const requestedCursors = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.origin, "https://api.daytona.com");
    assert.equal(options.headers.Authorization, "Bearer " + token);
    if (parsed.pathname === "/api-keys/current") {
      return Response.json({
        id: "key_image_pages",
        name: "Image search test",
        project_id: "project_image_pages",
        project_permissions: ["read:sandboxes", "write:sandboxes", "delete:sandboxes", "read:images"],
        context: { org_id: "org_image_pages", org_name: "Test Org", project_name: "Test Project" }
      });
    }
    if (parsed.pathname === "/sandboxes/search") return Response.json({ items: [] });
    if (parsed.pathname === "/regions") return Response.json({ items: [{ id: "us-east", name: "US East" }] });
    if (parsed.pathname === "/images/search") {
      const platform = parsed.searchParams.get("platform");
      const cursor = parsed.searchParams.get("cursor");
      if (platform === "true") {
        requestedCursors.push(cursor || "first");
        if (!cursor) return Response.json({
          images: [{
            id: "img_ubuntu_2204",
            name: "ubuntu:22.04",
            status: "ready",
            class: "linux",
            region_ids: ["us-east"],
            platform: true,
            default: true
          }],
          next_cursor: "platform-page-2"
        });
        assert.equal(cursor, "platform-page-2");
        return Response.json({
          images: [{
            id: "img_debian_12",
            name: "debian:12",
            status: "ready",
            class: "linux",
            region_ids: ["us-east"],
            platform: true,
            default: false
          }],
          next_cursor: null
        });
      }
      if (platform === "false") return Response.json({ images: [], next_cursor: null });
    }
    return Response.json({ message: "unexpected request " + parsed.pathname }, { status: 404 });
  };

  try {
    const result = await inspectProvider("daytona", token);
    assert.deepEqual(requestedCursors, ["first", "platform-page-2"]);
    assert.deepEqual(result.snapshots.map(item => item.snapshot).sort(), ["debian:12", "ubuntu:22.04"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
