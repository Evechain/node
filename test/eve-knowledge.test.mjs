import test from "node:test";
import assert from "node:assert/strict";
import { getKnowledgeAnswer, isDefinitionQuestion } from "../lib/eve-knowledge.mjs";

test("Eve gives a direct explanation for a VPS definition question", () => {
  const answer = getKnowledgeAnswer("What is a vps?");
  assert.ok(answer);
  assert.equal(answer.title, "Virtual Private Server (VPS)");
  assert.match(answer.body, /virtual computer hosted on a physical server/i);
  assert.match(answer.body, /own operating system/i);
  assert.ok(answer.details.some(detail => /Common uses/i.test(detail)));
  assert.ok(answer.details.some(detail => /Evechain connection/i.test(detail)));
  assert.ok(answer.sections.length >= 4);
  assert.ok(answer.sections.some(section => /How a VPS works/i.test(section.heading)));
  assert.ok(answer.sections.some(section => /Evechain/i.test(section.heading)));
  assert.match(answer.sections.find(section => /How a VPS works/i.test(section.heading)).body, /hypervisor/i);
});

test("Eve recognizes common definition phrasings without confusing provider searches", () => {
  assert.equal(getKnowledgeAnswer("Define VPS")?.key, "vps");
  assert.equal(getKnowledgeAnswer("What does VPS stand for?")?.key, "vps");
  assert.equal(getKnowledgeAnswer("Can you explain what a virtual private server is?")?.key, "vps");
  assert.equal(isDefinitionQuestion("What is Kubernetes?"), true);
  assert.equal(getKnowledgeAnswer("VPS providers") , null);
  assert.equal(isDefinitionQuestion("Connect a VPS provider"), false);
});

test("the glossary covers common infrastructure and developer concepts", () => {
  for (const [query, key] of [
    ["What is a VM?", "virtual machine"],
    ["What is cloud computing?", "cloud computing"],
    ["What is an API?", "api"],
    ["What is SSH?", "ssh"],
    ["What is Docker?", "docker"],
    ["What is DNS?", "dns"],
    ["What is a blockchain node?", "blockchain node"],
    ["What is a validator?", "validator"]
  ]) {
    assert.equal(getKnowledgeAnswer(query)?.key, key, query);
  }
});

test("Eve does not invent a local definition for unknown concepts", () => {
  assert.equal(getKnowledgeAnswer("What is a zero trust overlay?"), null);
  assert.equal(isDefinitionQuestion("What is a zero trust overlay?"), true);
});
