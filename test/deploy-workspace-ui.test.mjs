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
  assert.match(overlay, /eve-intelligence-visual/);
  assert.match(overlay, /eve-intelligence-orbit/);
  assert.match(overlay, /eve-error-field/);
  assert.match(overlay, /aria-label="Copy complete error details"/);
  assert.doesNotMatch(overlay, /animate-spin|toast-progress-fill|Operation in progress/);

  assert.match(styles, /@keyframes eve-sheet-arrive/);
  assert.match(styles, /@keyframes eve-orbit-one/);
  assert.match(styles, /\.eve-operation-sheet-expanded/);
  assert.match(styles, /\.eve-error-field/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
});
