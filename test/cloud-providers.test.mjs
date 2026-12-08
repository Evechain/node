import test from "node:test";
import assert from "node:assert/strict";
import { inspectProvider, listProviders } from "../lib/cloud-providers.mjs";

test("provider directory includes six token-based infrastructure integrations", () => {
  const providers = listProviders();
  const ids = providers.map(provider => provider.id);
  for (const id of ["digitalocean", "hetzner", "vultr", "linode", "upcloud", "scaleway"]) {
    assert.ok(ids.includes(id), `Missing provider: ${id}`);
  }
  assert.equal(providers.length, 6);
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
