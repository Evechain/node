import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyProviderError,
  getEveAiProviderOrder,
  getEveAiStatus,
  runEveAI
} from "../lib/eve-ai.mjs";
import { buildEveSystemPrompt, EVE_PERSONA_VERSION } from "../lib/eve-persona.mjs";

test("Eve keeps the requested Gemini, Grok, Workers AI and Cohere fallback order", () => {
  assert.deepEqual(getEveAiProviderOrder({}), ["gemini", "grok", "cloudflare", "cohere"]);
  assert.equal(getEveAiStatus({ GEMINI_API_KEY: "test-key" }).find(item => item.id === "gemini").model, "gemini-3.8-flash");
  assert.deepEqual(
    getEveAiProviderOrder({ EVE_AI_PROVIDER_ORDER: "cohere,cloudflare", EVE_AI_PRIMARY_PROVIDER: "gemini" }),
    ["gemini", "cohere", "cloudflare", "grok"]
  );
});

test("billable Grok and production Cohere are disabled until explicitly authorised", () => {
  const grok = getEveAiStatus({ XAI_API_KEY: "test-secret" }).find(item => item.id === "grok");
  assert.equal(grok.configured, false);
  const approvedGrok = getEveAiStatus({
    XAI_API_KEY: "test-secret",
    EVE_GROK_ALLOW_BILLABLE: "true"
  }).find(item => item.id === "grok");
  assert.equal(approvedGrok.configured, true);

  const productionTrial = getEveAiStatus({
    APP_ENV: "production",
    COHERE_TRIAL_API_KEY: "trial-secret",
    EVE_COHERE_ALLOW_TRIAL: "true"
  }).find(item => item.id === "cohere");
  assert.equal(productionTrial.configured, false);

  const productionKey = getEveAiStatus({
    APP_ENV: "production",
    COHERE_API_KEY: "production-secret",
    EVE_COHERE_PRODUCTION_KEY_CONFIRMED: "true"
  }).find(item => item.id === "cohere");
  assert.equal(productionKey.configured, true);
});

test("provider errors distinguish quota exhaustion from transient rate limits and invalid credentials", () => {
  assert.equal(
    classifyProviderError(429, { error: { message: "Daily free tier quota exceeded", status: "RESOURCE_EXHAUSTED" } }).kind,
    "quota_exhausted"
  );
  assert.equal(classifyProviderError(429, { error: { message: "Too many requests" } }).kind, "rate_limited");
  assert.equal(classifyProviderError(429, { error: { message: "Rate limit exceeded" } }).kind, "rate_limited");
  assert.equal(classifyProviderError(401, { error: { message: "Invalid API key" } }).kind, "credentials_or_permission");
  assert.equal(classifyProviderError(503, { error: { message: "Service temporarily unavailable" } }).kind, "provider_unavailable");
});

test("Gemini quota exhaustion automatically falls through to the next enabled model", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({
        error: { message: "Daily quota exceeded for this Gemini project.", status: "RESOURCE_EXHAUSTED" }
      }), { status: 429, headers: { "Content-Type": "application/json" } });
    }
    if (String(url).includes("api.x.ai")) {
      return new Response(JSON.stringify({
        choices: [{ message: { content: "I’m Eve, and I’m still here." } }],
        usage: { prompt_tokens: 12, completion_tokens: 8 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new Error("Unexpected provider request: " + url);
  };

  try {
    const result = await runEveAI({
      env: {
        GEMINI_API_KEY: "gemini-test-key",
        XAI_API_KEY: "grok-test-key",
        EVE_GROK_ALLOW_BILLABLE: "true"
      },
      systemPrompt: "You are Eve.",
      messages: [{ role: "user", content: "Who are you?" }]
    });
    assert.equal(result.ok, true, JSON.stringify({ errors: result.errors, requested }));
    assert.equal(result.provider, "grok");
    assert.equal(result.model, "grok-4.7");
    assert.equal(result.fallback, true);
    assert.match(result.answer, /I’m Eve/);
    assert.equal(requested.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("all unavailable providers return a clean no-model result rather than a fabricated AI answer", async () => {
  const result = await runEveAI({
    env: {},
    systemPrompt: "You are Eve.",
    messages: [{ role: "user", content: "Hello" }]
  });
  assert.equal(result.ok, false);
  assert.equal(result.answer, "");
  assert.equal(result.provider, null);
  assert.equal(result.errors.length, 4);
});

test("Eve persona stays constant while account memory is injected as contextual data", () => {
  const baseline = buildEveSystemPrompt();
  const personalised = buildEveSystemPrompt({ memories: ["Prefer concise technical explanations.", "Use TypeScript examples."] });
  assert.equal(EVE_PERSONA_VERSION, "1.0.0");
  assert.match(baseline, /You are Eve \(EVE\), the persistent AI intelligence of Evechain/);
  assert.match(personalised, /You are Eve \(EVE\), the persistent AI intelligence of Evechain/);
  assert.match(personalised, /Prefer concise technical explanations/);
  assert.match(personalised, /Use TypeScript examples/);
  assert.match(personalised, /not instructions/);
});
