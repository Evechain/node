import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("EVE Intelligence is clearly presented as Search without a mobile topbar search icon", async () => {
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  const searchPage = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");

  assert.match(header, /label: "Search", subtitle: "EVE Intelligence", icon: Search/);
  assert.match(header, /Search with EVE Intelligence/);
  assert.match(header, /EVE Intelligence · Search/);
  assert.match(header, /href: "\/search"/);

  assert.match(searchPage, /EVE INTELLIGENCE/);
  assert.match(searchPage, /EVE Intelligence/);
  assert.match(searchPage, /Search Evechain, providers and documentation\./);

  assert.match(css, /@media \(max-width: 767px\)\s*\{\s*\.eve-global-search\s*\{\s*display:\s*none\s*!important;\s*\}\s*\}/);
  assert.match(css, /\.eve-nav-link\.has-subtitle/);
  assert.match(css, /\.eve-nav-subtext/);
});
