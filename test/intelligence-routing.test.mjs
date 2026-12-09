import test from "node:test";
import assert from "node:assert/strict";
import { shouldAskEve, shouldResearchPublicWeb } from "../lib/intelligence-routing.mjs";

test("Eve keeps clear workspace actions and high-confidence local searches on the local index", () => {
  assert.equal(shouldResearchPublicWeb("Connect a VPS provider", [{ score: 54 }]), false);
  assert.equal(shouldResearchPublicWeb("How do I open the node console?", [{ score: 48 }]), false);
  assert.equal(shouldResearchPublicWeb("What VPS providers can Evechain connect to?", [{ score: 44 }]), false);
  assert.equal(shouldResearchPublicWeb("network status"), false);
});

test("Eve automatically researches external facts and questions that need current evidence", () => {
  assert.equal(shouldResearchPublicWeb("What is Kubernetes?", []), true);
  assert.equal(shouldResearchPublicWeb("What is a VPS?", [{ score: 54 }]), true);
  assert.equal(shouldResearchPublicWeb("Explain the CAP theorem", []), true);
  assert.equal(shouldResearchPublicWeb("What is the latest Rust release?", [{ score: 42 }]), true);
  assert.equal(shouldResearchPublicWeb("How do I check the latest Rust release?", [{ score: 38 }]), true);
  assert.equal(shouldResearchPublicWeb("Compare Docker and Podman", []), true);
  assert.equal(shouldResearchPublicWeb("Best VPS providers in 2026", [{ score: 55 }]), true);
});

test("Eve does not start public research for empty text or ordinary search phrases", () => {
  assert.equal(shouldResearchPublicWeb("", []), false);
  assert.equal(shouldResearchPublicWeb("Hetzner VPS", [{ score: 32 }]), false);
  assert.equal(shouldResearchPublicWeb("Ethereum", []), true);
  assert.equal(shouldResearchPublicWeb("free VPS no card", [{ score: 45 }]), false);
  assert.equal(shouldResearchPublicWeb("cloud providers", [{ score: 38 }]), false);
});


test("Eve uses the local index for navigation and reasoning for questions or unmatched topics", () => {
  assert.equal(shouldAskEve("Cloud providers", [{ score: 42 }]), false);
  assert.equal(shouldAskEve("Open the Node Console", [{ score: 48 }]), false);
  assert.equal(shouldAskEve("Connect a VPS provider", [{ score: 54 }]), false);
  assert.equal(shouldAskEve("How do I create an Evechain node?", [{ score: 38 }]), true);
  assert.equal(shouldAskEve("Compare cloud hosting options", [{ score: 32 }]), true);
  assert.equal(shouldAskEve("Help me debug this deployment", []), true);
  assert.equal(shouldAskEve("Ethereum", []), true);
});
