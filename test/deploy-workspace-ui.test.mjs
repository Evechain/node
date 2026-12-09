import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("Deploy workspace stays responsive and keeps operational details concise", async () => {
  const source = await fs.readFile(path.join(root, "app/components/deploy-workspace.tsx"), "utf8");

  assert.match(source, /grid-cols-2 gap-3 xl:grid-cols-4/);
  assert.match(source, /sm:grid-cols-2/);
  assert.match(source, /xl:grid-cols-\[minmax\(0,1\.55fr\)_minmax\(290px,\.85fr\)\]/);
  assert.match(source, /min-w-0/);
  assert.match(source, /min-h-10/);
  assert.match(source, /rounded-3xl bg-gradient-to-br/);
  assert.match(source, /text-ellipsis|truncate/);
  assert.match(source, /Launch checks/);
  assert.match(source, /Recent deployments/);
  assert.match(source, /Run a node on /);

  assert.doesNotMatch(source, /Live provider connections and node launch readiness/);
  assert.doesNotMatch(source, /Run a live launch check against an account you connected/);
  assert.doesNotMatch(source, /Temporary sessions\. Persistent node uptime is not guaranteed/);
  assert.doesNotMatch(source, /Latest account activity/);

  assert.match(source, /\/api\/providers/);
  assert.match(source, /\/api\/deployments\?limit=10/);
  assert.match(source, /\/api\/deployment\/capabilities/);
  assert.match(source, /setInterval\(\(\) => void loadWorkspace\(true\), 20000\)/);
  assert.match(source, /noServerCreated/);
  assert.match(source, /chargesIncurred/);
});

test("EVE operation feedback uses a draggable intelligence sheet and embedded diagnostic copy field", async () => {
  const overlay = await fs.readFile(path.join(root, "app/components/operation-overlay.tsx"), "utf8");
  const styles = await fs.readFile(path.join(root, "app/globals.css"), "utf8");

  assert.match(overlay, /eve-operation-sheet-expanded/);
  assert.match(overlay, /eve-operation-sheet-collapsed/);
  assert.match(overlay, /onPointerDown={beginDrag}/);
  assert.match(overlay, /onPointerMove={moveDrag}/);
  assert.match(overlay, /onPointerUp={endDrag}/);
  assert.match(overlay, /DRAG UP TO EXPAND/);
  assert.match(overlay, /variant === "intelligence"/);
  assert.match(overlay, /eve-generation-preview/);
  assert.match(overlay, /eve-generation-shimmer/);
  assert.match(overlay, /LoaderCircle/);
  assert.match(overlay, /eve-error-field/);
  assert.match(overlay, /aria-label="Copy complete error details"/);
  assert.match(overlay, /variant = "standard"/);
  assert.doesNotMatch(overlay, /eve-intelligence-orbit|eve-intelligence-visual|toast-progress-fill|Operation in progress/);
  const search = await fs.readFile(path.join(root, "app/components/search-panel.tsx"), "utf8");
  assert.match(search, /<OperationOverlay\s+variant="intelligence"/);

  assert.match(styles, /@keyframes eve-sheet-arrive/);
  assert.match(styles, /@keyframes eve-generation-sweep/);
  assert.match(styles, /\.eve-operation-sheet-expanded/);
  assert.match(styles, /\.eve-error-field/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});

test("EVE Intelligence uses a restrained neutral visual system for search and operation states", async () => {
  const overlay = await fs.readFile(path.join(root, "app/components/operation-overlay.tsx"), "utf8");
  const styles = await fs.readFile(path.join(root, "app/globals.css"), "utf8");

  assert.doesNotMatch(overlay, /tone\.accent|h-1 " \+ tone\.accent/);
  assert.doesNotMatch(overlay, /border-rose-|text-rose-|bg-rose-|border-emerald-|text-emerald-|bg-emerald-/);
  assert.match(overlay, /border-slate-200 dark:border-slate-800/);
  assert.match(styles, /EVE Intelligence visual refinement — restrained graphite/);
  assert.match(styles, /eve-intelligence-filter\.is-active \{ border-color: #d6dbe0/);
  assert.match(styles, /eve-generation-preview/);
  assert.match(styles, /eve-error-field/);
});
