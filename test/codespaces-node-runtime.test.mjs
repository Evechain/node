import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const devcontainer = JSON.parse(await fs.readFile(new URL("../.devcontainer/devcontainer.json", import.meta.url), "utf8"));
const bootstrap = await fs.readFile(new URL("../scripts/bootstrap-codespaces-node.sh", import.meta.url), "utf8");

test("Evechain Codespaces Dev Container bootstraps and resumes the Node runtime", () => {
  assert.match(devcontainer.image, /javascript-node:1-22/);
  assert.deepEqual(devcontainer.forwardPorts, [8787, 8080, 9000]);
  assert.equal(devcontainer.postCreateCommand, "bash scripts/bootstrap-codespaces-node.sh install");
  assert.equal(devcontainer.postStartCommand, "bash scripts/bootstrap-codespaces-node.sh start");
  assert.match(bootstrap, /cargo build|build-core\.mjs/);
  assert.match(bootstrap, /EVECHAIN_BETA_GENESIS_COMMITMENT/);
  assert.match(bootstrap, /bootstrap-beta-node\.mjs/);
  assert.match(bootstrap, /watchdog/);
  assert.match(bootstrap, /remove_used_setup_token/);
  assert.match(bootstrap, /public-network/);
  assert.match(bootstrap, /gh codespace ports visibility 8787:public 8080:public 9000:public/);
});

test("Codespaces bootstrap never invents shared Beta trust material", () => {
  assert.match(bootstrap, /Node creation is blocked/i);
  assert.match(bootstrap, /EVECHAIN_BETA_NETWORK_ID/);
  assert.match(bootstrap, /EVECHAIN_BETA_BOOTSTRAP_PEERS/);
});
