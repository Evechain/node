import test from "node:test";
import assert from "node:assert/strict";
import { buildIntelligenceSummary } from "../lib/eve-intelligence-summary.mjs";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";
import { listProviders } from "../lib/cloud-providers.mjs";

const ADAPTER_PROVIDER_IDS = new Set(listProviders().map(provider => provider.id));
const CONNECTABLE_CATALOG = FREE_COMPUTE_CATALOG.filter(entry =>
  entry.group === "providers" && entry.integrated === true && ADAPTER_PROVIDER_IDS.has(entry.providerId)
);

test("does not recommend no-card offers that Evechain cannot connect to", () => {
  const summary = buildIntelligenceSummary("Can I get a free VPS without a card?", [], CONNECTABLE_CATALOG);
  assert.match(summary.title, /No connected no-card VPS/);
  assert.match(summary.body, /do not currently include a verified no-card VPS offer/);
  assert.equal(summary.details.length, 0);
});

test("does not show unrelated trial offers outside the connectable provider set", () => {
  const summary = buildIntelligenceSummary("Which cloud VPS trials are available?", [], CONNECTABLE_CATALOG);
  assert.match(summary.title, /No connected-provider trial/);
  assert.match(summary.body, /do not have a verified trial offer/);
  assert.equal(summary.details.length, 0);
});

test("summarizes a directly matched connected provider with its actual limitations", () => {
  const hetzner = CONNECTABLE_CATALOG.find(entry => entry.id === "hetzner-cloud");
  assert.ok(hetzner);
  const summary = buildIntelligenceSummary("Hetzner", [{ title: hetzner.name, catalogEntry: hetzner }], CONNECTABLE_CATALOG);
  assert.equal(summary.title, hetzner.name);
  assert.match(summary.body, /server types/i);
  assert.match(summary.details.join(" "), /Paid infrastructure|VM creation is not enabled/i);
});

test("returns a useful recovery prompt when the local index has no match", () => {
  const summary = buildIntelligenceSummary("intergalactic toaster", [], CONNECTABLE_CATALOG);
  assert.match(summary.title, /No indexed match/);
  assert.match(summary.body, /supported provider name/);
});
