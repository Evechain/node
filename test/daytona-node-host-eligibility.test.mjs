import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { listProviders } from "../lib/cloud-providers.mjs";

test("Daytona is sandbox-capable but is not advertised as a public Evechain node host", async () => {
  const daytona = listProviders().find(provider => provider.id === "daytona");
  assert.ok(daytona, "Daytona must remain available in the provider directory");
  assert.equal(daytona.sandboxProvisioning, true);
  assert.equal(daytona.serverProvisioning, false);

  const center = await fs.readFile(new URL("../app/components/deployment-center.tsx", import.meta.url), "utf8");
  assert.match(center, /if \(!provider\.canRunNode\) return;/);
  assert.match(center, /disabled=\{Boolean\(feedback\?\.loading\) \|\| !provider\.canRunNode\}/);
  assert.match(center, /provider\.isSandboxRuntime\s*\?\s*"Not a VPS host"/);
  assert.match(center, /!provider\.canRunNode \? <Link href="\/providers"/);

  const wizard = await fs.readFile(new URL("../app/components/deploy-wizard.tsx", import.meta.url), "utf8");
  assert.match(wizard, /const canRunNode = Boolean\(canProvision && selected\?\.serverProvisioning\);/);
  assert.match(wizard, /Browse VPS hosts/);
});
