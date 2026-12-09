const DEFAULT_ORDER = ["gemini", "grok", "cloudflare", "cohere"];
const PROVIDER_LABELS = {
  gemini: "Google Gemini",
  grok: "Grok",
  cloudflare: "Cloudflare Workers AI",
  cohere: "Cohere"
};
const DEFAULT_MODELS = {
  gemini: "gemini-3.8-flash",
  grok: "grok-4.7",
  cloudflare: "@cf/openai/gpt-oss-120b",
  cohere: "command-a-plus-05-2026"
};
const MAX_RESPONSE_TOKENS = 2048;
const REQUEST_TIMEOUT_MS = 35_000;

function envString(env, ...names) {
  for (const name of names) {
    const value = String(env?.[name] || "").trim();
    if (value) return value;
  }
  return "";
}

function providerOrder(env = {}) {
  const requested = envString(env, "EVE_AI_PROVIDER_ORDER")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(value => DEFAULT_ORDER.includes(value));
  const order = [...new Set([...requested, ...DEFAULT_ORDER])];
  const primary = envString(env, "EVE_AI_PRIMARY_PROVIDER").toLowerCase();
  return DEFAULT_ORDER.includes(primary)
    ? [primary, ...order.filter(item => item !== primary)]
    : order;
}

function providerConfig(env = {}) {
  const appEnv = envString(env, "APP_ENV").toLowerCase();
  const grokKey = envString(env, "XAI_API_KEY", "GROK_API_KEY");
  const grokBillingAllowed = envString(env, "EVE_GROK_ALLOW_BILLABLE").toLowerCase() === "true";
  const cohereProductionConfirmed = envString(env, "EVE_COHERE_PRODUCTION_KEY_CONFIRMED").toLowerCase() === "true";
  const cohereTrialAllowed = envString(env, "EVE_COHERE_ALLOW_TRIAL").toLowerCase() === "true" && appEnv !== "production";
  const coherePaidKey = cohereProductionConfirmed ? envString(env, "COHERE_API_KEY") : "";
  const cohereTrialKey = cohereTrialAllowed ? envString(env, "COHERE_TRIAL_API_KEY") : "";
  const cohereKey = coherePaidKey || cohereTrialKey;

  return {
    gemini: {
      configured: Boolean(envString(env, "GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY")),
      key: envString(env, "GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY"),
      model: envString(env, "EVE_GEMINI_MODEL") || DEFAULT_MODELS.gemini
    },
    grok: {
      configured: Boolean(grokKey && grokBillingAllowed),
      key: grokBillingAllowed ? grokKey : "",
      model: envString(env, "EVE_GROK_MODEL") || DEFAULT_MODELS.grok
    },
    cloudflare: {
      configured: Boolean(env?.AI && typeof env.AI.run === "function"),
      model: envString(env, "EVE_CLOUDFLARE_AI_MODEL") || DEFAULT_MODELS.cloudflare
    },
    cohere: {
      configured: Boolean(cohereKey),
      key: cohereKey,
      model: envString(env, "EVE_COHERE_MODEL") || DEFAULT_MODELS.cohere
    }
  };
}

function nextUtcDay(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

function nextUtcMonth(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function quotaCooldown(provider, message, retryAfter, now = Date.now()) {
  const text = String(message || "").toLowerCase();
  if (/monthly|per month|monthly limit/.test(text)) return nextUtcMonth(now);
  if (/daily|per day|daily limit|neurons|free tier/.test(text)) return nextUtcDay(now);

  const seconds = Number(String(retryAfter || "").replace(/s$/i, ""));
  if (Number.isFinite(seconds) && seconds > 0) return now + Math.min(seconds, 86_400) * 1000;
  if (retryAfter) {
    const parsed = Date.parse(retryAfter);
    if (Number.isFinite(parsed) && parsed > now) return Math.min(parsed, now + 86_400_000);
  }

  if (/quota|resource_exhausted|usage limit|exhausted/.test(text)) {
    if (provider === "cohere") return nextUtcMonth(now);
    if (provider === "grok") return now + 60 * 60 * 1000;
    return nextUtcDay(now);
  }
  return now + 60_000;
}

export function classifyProviderError(status, payload = {}) {
  const body = JSON.stringify(payload || {}).slice(0, 4_000);
  const detail = String(payload?.error?.message || payload?.message || payload?.error || body);
  const code = String(payload?.error?.status || payload?.error?.code || payload?.code || "").toUpperCase();
  const combined = (detail + " " + code).toLowerCase();
  const exhausted = /resource_exhausted|quota|daily limit|monthly limit|neuron limit|usage limit|exhausted|free tier.*(limit|exceed)/.test(combined);

  if (status === 429 || exhausted) {
    return {
      kind: exhausted ? "quota_exhausted" : "rate_limited",
      retryable: true,
      message: detail.slice(0, 500)
    };
  }
  if (status === 401 || status === 403 || /invalid api key|authentication|unauthorized|permission denied/.test(combined)) {
    return { kind: "credentials_or_permission", retryable: false, message: detail.slice(0, 500) };
  }
  if (status >= 500 || status === 408 || /timeout|temporarily unavailable|overloaded/.test(combined)) {
    return { kind: "provider_unavailable", retryable: true, message: detail.slice(0, 500) };
  }
  return { kind: "provider_error", retryable: true, message: detail.slice(0, 500) };
}

function retryAfterValue(headers, payload = {}) {
  const header = headers?.get?.("retry-after");
  if (header) return header;
  const details = payload?.error?.details || payload?.details || [];
  const retry = Array.isArray(details)
    ? details.find(item => item?.retryDelay)?.retryDelay
    : "";
  return String(retry || "");
}

async function fetchJson(url, options, provider) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = { error: { message: "Provider returned an unreadable response." } };
    }
    if (!response.ok) {
      const classified = classifyProviderError(response.status, payload);
      throw Object.assign(new Error(classified.message), {
        provider,
        status: response.status,
        kind: classified.kind,
        retryable: classified.retryable,
        retryAfter: retryAfterValue(response.headers, payload)
      });
    }
    return payload;
  } catch (error) {
    if (error?.provider) throw error;
    const timedOut = error?.name === "AbortError";
    throw Object.assign(new Error(timedOut ? "Provider request timed out." : "Provider request failed."), {
      provider,
      kind: timedOut ? "timeout" : "network_error",
      retryable: true
    });
  } finally {
    clearTimeout(timeout);
  }
}

function toGeminiMessages(messages) {
  return (messages || []).map(message => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: String(message.content || "") }]
  }));
}

function extractGeminiText(payload) {
  return (payload?.candidates?.[0]?.content?.parts || [])
    .map(part => typeof part.text === "string" ? part.text : "")
    .filter(Boolean)
    .join("\n")
    .trim();
}

function extractOpenAiText(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map(item => item?.text || "").join("\n").trim();
  return "";
}

function extractCohereText(payload) {
  const content = payload?.message?.content || [];
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map(item => item?.text || "").filter(Boolean).join("\n").trim();
  return "";
}

async function callGemini(env, config, systemPrompt, messages) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(config.model) + ":generateContent";
  const payload = await fetchJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: toGeminiMessages(messages),
      generationConfig: { temperature: 0.7, maxOutputTokens: MAX_RESPONSE_TOKENS }
    })
  }, "gemini");
  const text = extractGeminiText(payload);
  if (!text) throw Object.assign(new Error("Gemini returned an empty answer."), {
    provider: "gemini", kind: "empty_response", retryable: true
  });
  return { text, usage: payload.usageMetadata || null };
}

async function callGrok(env, config, systemPrompt, messages) {
  const payload = await fetchJson("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.key },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map(item => ({ role: item.role, content: item.content }))
      ],
      temperature: 0.7,
      max_tokens: MAX_RESPONSE_TOKENS
    })
  }, "grok");
  const text = extractOpenAiText(payload);
  if (!text) throw Object.assign(new Error("Grok returned an empty answer."), {
    provider: "grok", kind: "empty_response", retryable: true
  });
  return { text, usage: payload.usage || null };
}

async function callCloudflare(env, config, systemPrompt, messages) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(Object.assign(new Error("Cloudflare Workers AI request timed out."), {
      provider: "cloudflare", kind: "timeout", retryable: true
    })), REQUEST_TIMEOUT_MS);
  });
  let result;
  try {
    result = await Promise.race([
      env.AI.run(config.model, {
        messages: [
          { role: "system", content: systemPrompt },
          ...messages.map(item => ({ role: item.role, content: item.content }))
        ],
        temperature: 0.7,
        max_tokens: MAX_RESPONSE_TOKENS
      }),
      timeoutPromise
    ]);
  } catch (error) {
    if (error?.provider) throw error;
    const message = String(error?.message || "Cloudflare Workers AI request failed.").slice(0, 500);
    const status = Number(error?.status || error?.statusCode || 0);
    const classified = classifyProviderError(status, { error: { message } });
    throw Object.assign(new Error(message), {
      provider: "cloudflare",
      status,
      kind: classified.kind,
      retryable: true
    });
  } finally {
    clearTimeout(timeoutId);
  }
  const text = String(result?.response || result?.result?.response || result?.output_text || "").trim();
  if (!text) throw Object.assign(new Error("Cloudflare Workers AI returned an empty answer."), {
    provider: "cloudflare", kind: "empty_response", retryable: true
  });
  return { text, usage: result?.usage || null };
}
async function callCohere(env, config, systemPrompt, messages) {
  const payload = await fetchJson("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.key },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map(item => ({ role: item.role, content: item.content }))
      ],
      temperature: 0.7,
      max_tokens: MAX_RESPONSE_TOKENS
    })
  }, "cohere");
  const text = extractCohereText(payload);
  if (!text) throw Object.assign(new Error("Cohere returned an empty answer."), {
    provider: "cohere", kind: "empty_response", retryable: true
  });
  return { text, usage: payload.usage || null };
}

const CALLERS = {
  gemini: callGemini,
  grok: callGrok,
  cloudflare: callCloudflare,
  cohere: callCohere
};

async function loadCooldown(db, provider) {
  if (!db) return 0;
  try {
    const row = await db.prepare("SELECT cooldown_until FROM eve_ai_provider_state WHERE provider=?")
      .bind(provider).first();
    return Number(row?.cooldown_until || 0);
  } catch {
    return 0;
  }
}

async function saveProviderState(db, provider, cooldownUntil, kind) {
  if (!db) return;
  try {
    await db.prepare(
      "INSERT INTO eve_ai_provider_state(provider,cooldown_until,last_error_code,last_error_at,updated_at) " +
      "VALUES(?,?,?,?,?) ON CONFLICT(provider) DO UPDATE SET " +
      "cooldown_until=excluded.cooldown_until,last_error_code=excluded.last_error_code," +
      "last_error_at=excluded.last_error_at,updated_at=excluded.updated_at"
    ).bind(provider, cooldownUntil, String(kind || "").slice(0, 80), Date.now(), Date.now()).run();
  } catch {}
}

async function recordUsage(db, provider, success, usage) {
  if (!db) return;
  const day = new Date().toISOString().slice(0, 10);
  const inputTokens = Number(
    usage?.promptTokenCount ?? usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.tokens?.input_tokens ?? 0
  ) || 0;
  const outputTokens = Number(
    usage?.candidatesTokenCount ?? usage?.completion_tokens ?? usage?.output_tokens ?? usage?.tokens?.output_tokens ?? 0
  ) || 0;
  try {
    await db.prepare(
      "INSERT INTO eve_ai_provider_usage(provider,day_key,request_count,success_count,failure_count,input_tokens,output_tokens,updated_at) " +
      "VALUES(?,?,1,?,?,?,?,?) ON CONFLICT(provider,day_key) DO UPDATE SET " +
      "request_count=request_count+1,success_count=success_count+excluded.success_count," +
      "failure_count=failure_count+excluded.failure_count,input_tokens=input_tokens+excluded.input_tokens," +
      "output_tokens=output_tokens+excluded.output_tokens,updated_at=excluded.updated_at"
    ).bind(
      provider, day, success ? 1 : 0, success ? 0 : 1,
      inputTokens, outputTokens, Date.now()
    ).run();
  } catch {}
}

export function getEveAiProviderOrder(env = {}) {
  return [...providerOrder(env)];
}

export function getEveAiStatus(env = {}, states = {}) {
  const configs = providerConfig(env);
  return providerOrder(env).map(id => ({
    id,
    label: PROVIDER_LABELS[id],
    model: configs[id].model,
    configured: configs[id].configured,
    available: configs[id].configured && Number(states[id]?.cooldown_until || 0) <= Date.now(),
    cooldownUntil: Number(states[id]?.cooldown_until || 0) || null
  }));
}

export async function getEveAiStatusFromDb(env = {}, db = null) {
  const states = {};
  if (db) {
    try {
      const result = await db.prepare("SELECT provider,cooldown_until FROM eve_ai_provider_state").all();
      for (const row of result.results || []) {
        states[row.provider] = { cooldown_until: Number(row.cooldown_until || 0) };
      }
    } catch {}
  }
  return getEveAiStatus(env, states);
}

export async function runEveAI({ env = {}, db = null, systemPrompt, messages = [] } = {}) {
  const configs = providerConfig(env);
  const order = providerOrder(env);
  const errors = [];
  const now = Date.now();
  const states = {};

  for (const id of order) states[id] = await loadCooldown(db, id);

  for (const id of order) {
    if (!configs[id].configured) {
      errors.push({ provider: id, kind: "not_configured" });
      continue;
    }
    if (Number(states[id] || 0) > now) {
      errors.push({ provider: id, kind: "cooldown", cooldownUntil: states[id] });
      continue;
    }

    try {
      const result = await CALLERS[id](env, configs[id], systemPrompt, messages);
      await recordUsage(db, id, true, result.usage);
      await saveProviderState(db, id, 0, "");
      return {
        ok: true,
        answer: result.text,
        provider: id,
        providerLabel: PROVIDER_LABELS[id],
        model: configs[id].model,
        fallback: id !== order[0],
        errors
      };
    } catch (error) {
      const kind = String(error?.kind || "provider_error");
      let cooldownUntil = 0;
      if (kind === "quota_exhausted" || kind === "rate_limited") {
        cooldownUntil = quotaCooldown(id, error?.message, error?.retryAfter);
      } else if (kind === "provider_unavailable" || kind === "timeout" || kind === "network_error") {
        cooldownUntil = Date.now() + 30_000;
      } else if (kind === "credentials_or_permission") {
        cooldownUntil = Date.now() + 5 * 60_000;
      }
      await saveProviderState(db, id, cooldownUntil, kind);
      await recordUsage(db, id, false, null);
      errors.push({ provider: id, kind, status: Number(error?.status || 0) || null });
    }
  }

  return {
    ok: false,
    answer: "",
    provider: null,
    providerLabel: null,
    model: null,
    fallback: false,
    errors
  };
}
