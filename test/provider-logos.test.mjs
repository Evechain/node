import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FREE_COMPUTE_CATALOG } from "../lib/free-compute-catalog.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("every VPS and compute listing resolves to its provider's official website logo", async () => {
  const component = await fs.readFile(path.join(root, "app/components/provider-logo.tsx"), "utf8");
  const domainPairs = [...component.matchAll(/"([^"]+)":\s*"([^"]+)"/g)];
  const domains = new Map(domainPairs.map(([, id, domain]) => [id, domain]));
  const providerIds = [...new Set(FREE_COMPUTE_CATALOG.map(item => item.providerId))];

  assert.ok(component.includes("www.google.com/s2/favicons?domain="), "Official-site favicon renderer is missing");
  for (const id of providerIds) {
    assert.ok(domains.has(id), `No official logo domain is configured for ${id}`);
    assert.match(domains.get(id), /^[a-z0-9.-]+\.[a-z]{2,}$/i, `Invalid logo domain for ${id}`);
  }
});

test("EVE Intelligence consistently uses the Evechain mark without a separate AI logo", async () => {
  const surfaces = [
    "app/components/search-panel.tsx",
    "app/components/dashboard-panel.tsx",
    "app/components/site-header.tsx",
    "app/components/settings-panel.tsx"
  ];
  for (const relative of surfaces) {
    const source = await fs.readFile(path.join(root, relative), "utf8");
    assert.doesNotMatch(source, /Ever Intelligent/, `Old name remains in ${relative}`);
  }

  const search = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  assert.match(search, /EVE Intelligence/);
  assert.match(search, /evechain-mark\.svg/);
  assert.doesNotMatch(search, /eve-intelligence-ai\.svg/);
});
