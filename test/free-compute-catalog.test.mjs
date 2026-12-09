import test from "node:test";
import assert from "node:assert/strict";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";
import { listProviders } from "../lib/cloud-providers.mjs";

test("no-card listings distinguish persistent VPS options from temporary and managed compute", () => {
  const noCard = FREE_COMPUTE_CATALOG.filter(item => item.tags.includes("No card"));
  for (const id of ["simafri-free-vps", "freevps-community", "railway-anonymous-vm", "railway-free-plan"]) {
    assert.ok(noCard.some(item => item.id === id), "Missing " + id);
  }
  assert.match(FREE_COMPUTE_CATALOG.find(item => item.id === "simafri-free-vps").kind, /Persistent Linux VPS/);
  assert.match(FREE_COMPUTE_CATALOG.find(item => item.id === "railway-anonymous-vm").kind, /Temporary/);
  assert.match(FREE_COMPUTE_CATALOG.find(item => item.id === "railway-free-plan").kind, /not a root VPS/);
});

test("payment-card trials are never labelled no-card", () => {
  for (const id of ["google-compute-engine", "oracle-cloud-free", "azure-virtual-machines", "kamatera-trial", "akamai-cloud-trial", "vultr-trial", "digitalocean-trial"]) {
    const item = FREE_COMPUTE_CATALOG.find(entry => entry.id === id);
    assert.ok(item, "Missing offer " + id);
    assert.ok(!item.tags.includes("No card"), id + " must not have the No card tag");
  }
  assert.ok(FREE_COMPUTE_CATALOG.find(item => item.id === "aws-ec2-free-plan").tags.includes("Usually no card"));
});

test("managed free tiers disclose required payment verification", () => {
  const koyeb = FREE_COMPUTE_CATALOG.find(item => item.id === "koyeb-free");
  const northflank = FREE_COMPUTE_CATALOG.find(item => item.id === "northflank-sandbox");
  const fly = FREE_COMPUTE_CATALOG.find(item => item.id === "fly-machines");
  assert.ok(koyeb.tags.includes("Card required"));
  assert.match(koyeb.terms, /\$29 pre-authorisation hold/);
  assert.ok(northflank.tags.includes("Payment method required"));
  assert.match(northflank.terms, /valid payment method is required/);
  assert.ok(fly.tags.includes("Card required"));
});

test("wide VPS catalogue has official sites and no unsupported speed/security claims", () => {
  assert.ok(FREE_COMPUTE_CATALOG.filter(item => item.group === "providers").length >= 20);
  for (const item of FREE_COMPUTE_CATALOG) {
    assert.ok(item.officialUrl.startsWith("https://"), item.id + " missing official URL");
    assert.ok(!item.tags.includes("Fast"), item.id + " has unverified speed tag");
    assert.ok(!item.tags.includes("Secure"), item.id + " has unverified security tag");
  }
});


test("connected free VPS allowances carry payment requirements and only known tags", () => {
  const connected = FREE_COMPUTE_CATALOG.filter(item => item.group === "providers" && item.integrated);
  const google = connected.find(item => item.providerId === "google-cloud");
  const oracle = connected.find(item => item.providerId === "oracle");
  const aws = connected.find(item => item.providerId === "aws");
  assert.ok(google?.tags.includes("Free"));
  assert.ok(google?.tags.includes("Payment card required"));
  assert.ok(oracle?.tags.includes("Free"));
  assert.ok(oracle?.tags.includes("Payment card required"));
  assert.ok(aws?.tags.includes("Recommended"));
  assert.ok(aws?.tags.includes("Trial"));
  assert.ok(connected.some(item => item.tags.includes("Trial")));
  const daytona = connected.find(item => item.providerId === "daytona");
  assert.ok(daytona, "Daytona should appear as a connected compute provider");
  assert.ok(daytona.tags.includes("Free"));
  assert.ok(daytona.tags.includes("Trial"));
  assert.ok(daytona.tags.includes("No card"));
  assert.match(daytona.kind, /Persistent Linux VM/);
  assert.match(daytona.terms, /one-time credit, not a recurring monthly allowance/);
  assert.match(daytona.terms, /reserved disk remains billable/);
  assert.match(daytona.caveat, /60-minute inactivity auto-pause/i);
  const kaggle = connected.find(item => item.providerId === "kaggle");
  assert.ok(kaggle, "Kaggle should appear as a connected compute provider");
  assert.ok(kaggle.tags.includes("Free"));
  assert.match(kaggle.kind, /not a VPS/);
  assert.match(kaggle.caveat, /not a persistent VPS/);
  assert.equal(connected.length, 23);
  for (const item of connected) {
    assert.ok(!item.tags.includes("Fast"), item.id + " has unverified speed tag");
    assert.ok(!item.tags.includes("Secure"), item.id + " has unverified security tag");
  }
});

test("Evechain VPS directory and intelligence catalogue follow the real provider adapter registry", () => {
  const adapterIds = new Set(listProviders().map(provider => provider.id));
  const integratedIds = new Set(
    FREE_COMPUTE_CATALOG
      .filter(item => item.group === "providers" && item.integrated === true)
      .map(item => item.providerId)
  );

  assert.ok(adapterIds.size >= 1, "at least one provider adapter should be available");
  for (const id of adapterIds) {
    assert.ok(integratedIds.has(id), "Adapter " + id + " must have a connectable VPS directory entry");
  }
  for (const id of integratedIds) {
    assert.ok(adapterIds.has(id), "Catalogue entry " + id + " must have a real provider adapter");
  }
});
