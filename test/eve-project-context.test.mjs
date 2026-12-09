import test from "node:test";
import assert from "node:assert/strict";
import { buildEveProjectContext, EVE_PROJECT_CONTEXT_VERSION } from "../lib/eve-project-context.mjs";

test("Eve always receives the Evechain Node project model", () => {
  const context = buildEveProjectContext({ query: "Explain recursion" });
  assert.match(context, /ACTIVE PROJECT CONTEXT — EVECHAIN NODE/);
  assert.match(context, /Evechain\/core is the network protocol/);
  assert.match(context, /Evechain\/node is the Node Console/);
  assert.match(context, /provider account connected/);
  assert.match(context, /not automatically a signer/);
  assert.match(context, /PROJECT-FIRST ANSWERING RULE/);
  assert.doesNotMatch(context, /PROVIDER CAPABILITY SNAPSHOT/);
  assert.equal(EVE_PROJECT_CONTEXT_VERSION, "1.0.0");
});

test("provider recommendations receive the real provider capability boundaries", () => {
  const context = buildEveProjectContext({ query: "Which provider should I use?" });
  assert.match(context, /PROVIDER CAPABILITY SNAPSHOT/);
  assert.match(context, /DigitalOcean Droplets/);
  assert.match(context, /VM creation is not enabled/);
  assert.match(context, /existing-instance inventory only/);
  assert.match(context, /Daytona Linux VMs/);
  assert.match(context, /60-minute inactivity auto-pause/);
  assert.match(context, /GitHub Codespaces/);
  assert.match(context, /reference listing only; no native connector marked/);
});

test("infrastructure workspace matches also activate provider context", () => {
  const context = buildEveProjectContext({
    query: "Which one is best?",
    localMatches: [{ title: "Cloud providers", category: "Infrastructure" }]
  });
  assert.match(context, /PROVIDER CAPABILITY SNAPSHOT/);
});
