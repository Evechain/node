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
  assert.match(page, /EVE Intelligence/);
  assert.match(page, /shouldAskEve/);
  assert.match(page, /api\/intelligence\/chat/);
  assert.doesNotMatch(page, /New chat|Eve Intelligence connected|Recent Eve conversations|RECENT/);
  assert.match(page, /sessionLocked/);
  assert.match(page, /Close search session/);
  assert.match(page, /conversationId: sessionId/);
  assert.match(page, /api\\/intelligence\\/sessions/);
  assert.match(header, /Session history/);
  assert.match(header, /eve-intelligence-open-session/);
  assert.match(page, /publicResearch/);
  assert.match(css, /\.eve-intelligence-composer/);
  assert.match(css, /\.eve-intelligence-results/);
  assert.match(page, /eve-intelligence-result-featured/);
  assert.match(page, /eve-intelligence-more-results/);
  assert.match(css, /\.eve-intelligence-more-results/);
  assert.match(css, /\.eve-intelligence-answer::before/);
});

test("workspace search is the single Eve intelligence route", async () => {
  const page = await fs.readFile(path.join(root, "app/search/page.tsx"), "utf8");
  const oldWorkspaceRoute = await fs.readFile(path.join(root, "app/search/workspace/page.tsx"), "utf8");
  assert.match(page, /import SearchPanel/);
  assert.match(page, /return <SearchPanel \/>/);
  assert.match(oldWorkspaceRoute, /redirect/);
  assert.match(oldWorkspaceRoute, /\/search/);
});
