import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("EVE Intelligence presents the hybrid workspace and uses the existing workspace search UI", async () => {
  const header = await fs.readFile(path.join(root, "app/components/site-header.tsx"), "utf8");
  const page = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");

  assert.match(header, /label: "Search", subtitle: "EVE Intelligence", icon: Search/);
  assert.ok(header.includes('href: "/search"'));
  assert.match(page, /EVE INTELLIGENCE/);
  assert.match(page, /shouldAskEve/);
  assert.match(page, /api\/intelligence\/chat/);
  assert.match(page, /New chat/);
  assert.match(page, /Recent Eve conversations/);
  assert.match(page, /publicResearch/);
  assert.match(css, /\.eve-intelligence-composer/);
  assert.match(css, /\.eve-intelligence-results/);
});

test("workspace search is the single Eve intelligence route", async () => {
  const page = await fs.readFile(path.join(root, "app/search/page.tsx"), "utf8");
  const oldWorkspaceRoute = await fs.readFile(path.join(root, "app/search/workspace/page.tsx"), "utf8");
  assert.match(page, /import SearchPanel/);
  assert.match(page, /return <SearchPanel \/>/);
  assert.match(oldWorkspaceRoute, /redirect/);
  assert.match(oldWorkspaceRoute, /\/search/);
});
