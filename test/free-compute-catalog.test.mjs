import test from "node:test";
import assert from "node:assert/strict";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";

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
