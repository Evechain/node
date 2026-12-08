import test from "node:test";
import assert from "node:assert/strict";
import { buildIntelligenceSummary } from "../lib/eve-intelligence-summary.mjs";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";

test("summarizes no-card server choices and distinguishes persistent VPS from Railway compute", () => {
  const summary = buildIntelligenceSummary("Can I get a free VPS without a card?", [], FREE_COMPUTE_CATALOG);
  assert.match(summary.title, /No-card server options/);
  assert.match(summary.body, /4 no-card offers/);
  assert.match(summary.body, /2 are persistent VPS-style options/);
  assert.ok(summary.details.some(detail => /Simafri Free VPS/.test(detail)));
  assert.ok(summary.details.some(detail => /FreeVPS\.org/.test(detail)));
  assert.ok(summary.details.some(detail => /Railway/.test(detail) && /not an always-on root VPS/.test(detail)));
});

test("answers a provider-specific no-card question from that provider's terms", () => {
  const summary = buildIntelligenceSummary("Does Google Cloud need a card?", [], FREE_COMPUTE_CATALOG);
  assert.equal(summary.title, "Google Cloud Compute Engine");
  assert.match(summary.details.join(" "), /credit card or another supported payment method/);
  assert.match(summary.body, /\$300 welcome credit/);
});

test("explains that promotional trials have different payment verification requirements", () => {
  const summary = buildIntelligenceSummary("Which cloud VPS trials are available?", [], FREE_COMPUTE_CATALOG);
  assert.match(summary.title, /Trial credits/);
  assert.match(summary.body, /8 introductory compute offers/);
  assert.match(summary.details.join(" "), /AWS/);
});

test("summarizes a direct provider result with its limits and signup caveat", () => {
  const simafri = FREE_COMPUTE_CATALOG.find(entry => entry.id === "simafri-free-vps");
  const summary = buildIntelligenceSummary("Simafri", [{ title: simafri.name, catalogEntry: simafri }], FREE_COMPUTE_CATALOG);
  assert.equal(summary.title, simafri.name);
  assert.match(summary.body, /512 MB RAM/);
  assert.match(summary.details.join(" "), /domain you own|DNS verification/i);
});

test("returns a useful recovery prompt when the local index has no match", () => {
  const summary = buildIntelligenceSummary("intergalactic toaster", [], FREE_COMPUTE_CATALOG);
  assert.match(summary.title, /No indexed match/);
  assert.match(summary.body, /free VPS/);
});
