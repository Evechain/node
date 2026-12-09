import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Eve Intelligence renders safe, structured Markdown with tables and copyable code", async () => {
  const component = await fs.readFile(path.join(root, "app/components/eve-markdown.tsx"), "utf8");
  const search = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  const chat = await fs.readFile(path.join(root, "app/components/eve-intelligence-chat.tsx"), "utf8");
  const css = await fs.readFile(path.join(root, "app/globals.css"), "utf8");
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));

  assert.match(component, /ReactMarkdown/);
  assert.match(component, /remarkGfm/);
  assert.match(component, /function CodeBlock/);
  assert.match(component, /navigator\.clipboard\.writeText/);
  assert.match(component, /table: /);
  assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  assert.match(search, /<EveMarkdown content=\{message\.content\}/);
  assert.match(chat, /<EveMarkdown content=\{message\.content\}/);
  assert.match(search, /Eve Intelligence/);
  assert.doesNotMatch(search, /message\.provider|message\.model/);
  assert.match(css, /\.eve-markdown-table-wrap/);
  assert.match(css, /\.eve-markdown-code-copy/);
  assert.equal(pkg.dependencies["react-markdown"], "10.1.0");
  assert.equal(pkg.dependencies["remark-gfm"], "4.0.1");
});
