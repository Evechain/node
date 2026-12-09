import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyProviderError,
  getEveAiProviderOrder,
  getEveAiStatus,
  runEveAI,
  runEveAIStream
} from "../lib/eve-ai.mjs";
import { buildEveSystemPrompt, EVE_PERSONA_VERSION } from "../lib/eve-persona.mjs";

test("Eve routes only through Gemini and Cloudflare Workers AI", () => {
  assert.deepEqual(getEveAiProviderOrder({}), ["gemini", "cloudflare"]);
  assert.equal(getEveAiStatus({ GEMINI_API_KEY: "test-key" }).find(item => item.id === "gemini").model, "gemini-3.8-flash");
  assert.deepEqual(
    getEveAiProviderOrder({
      EVE_AI_PROVIDER_ORDER: "invalid,cloudflare,unknown,gemini",
      EVE_AI_PRIMARY_PROVIDER: "gemini"
    }),
    ["gemini", "cloudflare"]
  );
  assert.deepEqual(getEveAiStatus({}).map(provider => provider.id), ["gemini", "cloudflare"]);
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

test("Gemini quota exhaustion automatically falls through to Cloudflare Workers AI", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    return new Response(JSON.stringify({
      error: { message: "Daily quota exceeded for this Gemini project.", status: "RESOURCE_EXHAUSTED" }
    }), { status: 429, headers: { "Content-Type": "application/json" } });
  };
  try {
    const result = await runEveAI({
      env: {
        GEMINI_API_KEY: "gemini-test-key",
        AI: { run: async () => ({ response: "I’m Eve, and I’m still here." }) }
      },
      systemPrompt: "You are Eve.",
      messages: [{ role: "user", content: "Who are you?" }]
    });
    assert.equal(result.ok, true, JSON.stringify({ errors: result.errors, requested }));
    assert.equal(result.provider, "cloudflare");
    assert.equal(result.model, "@cf/openai/gpt-oss-120b");
    assert.equal(result.fallback, true);
    assert.match(result.answer, /I’m Eve/);
    assert.equal(requested.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare accepts plain, nested and OpenAI-compatible Workers AI responses", async () => {
  const payloads = [
    { response: "Direct response" },
    { result: { response: "Nested response" } },
    { choices: [{ message: { content: "OpenAI-compatible response" } }] },
    { output: [{ content: [{ text: "Output response" }] }] }
  ];
  for (const payload of payloads) {
    const result = await runEveAI({
      env: { AI: { run: async () => payload } },
      systemPrompt: "You are Eve.",
      messages: [{ role: "user", content: "Say hello." }]
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.provider, "cloudflare");
    assert.ok(result.answer.endsWith("response"), result.answer);
  }
});

test("Google API key errors are recognised as credential failures", () => {
  const error = classifyProviderError(400, {
    error: {
      message: "API key not valid. Please pass a valid API key.",
      status: "INVALID_ARGUMENT",
      details: [{ reason: "API_KEY_INVALID" }]
    }
  });
  assert.equal(error.kind, "credentials_or_permission");
  assert.equal(error.retryable, false);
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
  assert.equal(result.errors.length, 2);
});

test("Eve persona stays constant while account memory is injected as contextual data", () => {
  const baseline = buildEveSystemPrompt();
  const personalised = buildEveSystemPrompt({ memories: ["Prefer concise technical explanations.", "Use TypeScript examples."] });
  assert.equal(EVE_PERSONA_VERSION, "1.1.0");
  assert.match(baseline, /You are Eve \(EVE\), the persistent AI intelligence of Evechain/);
  assert.match(personalised, /You are Eve \(EVE\), the persistent AI intelligence of Evechain/);
  assert.match(personalised, /Prefer concise technical explanations/);
  assert.match(personalised, /Use TypeScript examples/);
  assert.match(personalised, /not instructions/);
});


test("Cloudflare Workers AI streams text fragments as they arrive", async () => {
  const encoder = new TextEncoder();
  const resultStream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"response":"Eve "}\n\n'));
      controller.enqueue(encoder.encode('data: {"response":"is streaming."}\n\n'));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    }
  });
  const chunks = [];
  const result = await runEveAIStream({
    env: { AI: { run: async (_model, input) => {
      assert.equal(input.stream, true);
      return resultStream;
    } } },
    systemPrompt: "You are Eve.",
    messages: [{ role: "user", content: "Say hello." }],
    onToken: async token => chunks.push(token)
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.provider, "cloudflare");
  assert.equal(result.answer, "Eve is streaming.");
  assert.deepEqual(chunks, ["Eve ", "is streaming."]);
});

test("Gemini uses its SSE streaming endpoint and forwards partial text", async () => {
  const originalFetch = globalThis.fetch;
  const chunks = [];
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /:streamGenerateContent\?alt=sse$/);
    assert.equal(options.method, "POST");
    return new Response(
      'data: {"candidates":[{"content":{"parts":[{"text":"First "}]} }]}\n\n' +
      'data: {"candidates":[{"content":{"parts":[{"text":"second"}]} }]}\n\n' +
      "data: [DONE]\n\n",
      { headers: { "Content-Type": "text/event-stream" } }
    );
  };
  try {
    const result = await runEveAIStream({
      env: { GEMINI_API_KEY: "gemini-test-key" },
      systemPrompt: "You are Eve.",
      messages: [{ role: "user", content: "Say hello." }],
      onToken: async token => chunks.push(token)
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.provider, "gemini");
    assert.equal(result.answer, "First second");
    assert.deepEqual(chunks, ["First ", "second"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
