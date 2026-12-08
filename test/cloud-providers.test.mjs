import test from "node:test";
import assert from "node:assert/strict";
import { inspectProvider, listProviders } from "../lib/cloud-providers.mjs";

test("provider directory exposes twenty credential-backed cloud integrations", () => {
  const providers = listProviders();
  const ids = new Set(providers.map(provider => provider.id));
  for (const id of [
    "digitalocean", "hetzner", "vultr", "linode", "upcloud", "scaleway",
    "gcore", "cherry", "leaseweb", "hostinger", "kamatera", "contabo",
    "exoscale", "atlantic", "ovhcloud", "ionos", "aws", "google-cloud", "oracle", "azure"
  ]) assert.ok(ids.has(id), "Missing provider adapter: " + id);
  assert.equal(providers.length, 20);
  assert.ok(providers.every(provider => ["token", "json"].includes(provider.credentialFormat)));
  assert.ok(providers.every(provider => typeof provider.credentialHint === "string" && provider.credentialHint.length > 0));
  assert.ok(providers.every(provider => provider.documentationUrl?.startsWith("https://")));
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
    assert.equal(options.headers.Authorization, "Basic " + btoa("evechain-test:ucat_test_password"));
    if (String(url).endsWith("/account")) return Response.json({ account: { username: "evechain-test", credits: "0" } });
    if (String(url).endsWith("/zone")) return Response.json({ zones: { zone: [{ id: "de-fra1", description: "Frankfurt", public: "yes" }] } });
    if (String(url).endsWith("/plan")) return Response.json({ plans: { plan: [{ name: "1xCPU-2GB", core_number: "1", memory_amount: "2048", storage_size: "25" }] } });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("upcloud", JSON.stringify({ username: "evechain-test", password: "ucat_test_password" }));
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


test("Gcore connection authenticates an API key and returns regions and flavour plans", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.headers.authorization, "APIKey gcore-read-token-12345");
    if (String(url).endsWith("/iam/clients/me")) return Response.json({ name: "Evechain Gcore account" });
    if (String(url).includes("/regions")) return Response.json({ results: [{ id: " Luxembourg ", name: "Luxembourg", display_name: "Luxembourg" }] });
    if (String(url).includes("/flavors")) return Response.json({ results: [{ name: "g1-standard-2-2", vcpus: 2, ram: 4096, disk: 40 }] });
    return Response.json({}, { status: 404 });
  };
  try {
    const result = await inspectProvider("gcore", "gcore-read-token-12345");
    assert.equal(result.account, "Evechain Gcore account");
    assert.equal(result.regions.length, 1);
    assert.equal(result.plans[0].vcpus, 2);
    assert.equal(calls.length, 3);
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
    return Response.json({ data: [{ instanceId: "cvps-1", productName: "Cloud VPS 10", cpuCores: 4, ramMb: 8192, diskSize: 100, region: "EU" }] });
  };
  try {
    const result = await inspectProvider("contabo", JSON.stringify({
      clientId: "test-client", clientSecret: "test-secret", apiUser: "eve@example.test", apiPassword: "test-password"
    }));
    assert.equal(result.catalogMode, "inventory");
    assert.equal(result.plans[0].vcpus, 4);
    assert.equal(calls.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
