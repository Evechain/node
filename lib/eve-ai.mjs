const DEFAULT_ORDER = ["gemini", "cloudflare"];
const PROVIDER_LABELS = {
  gemini: "Google Gemini",
  cloudflare: "Cloudflare Workers AI"
};
const DEFAULT_MODELS = {
  gemini: "gemini-3.8-flash",
  cloudflare: "@cf/openai/gpt-oss-120b"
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
  const geminiKey = envString(env, "GEMINI_API_KEY", "GOOGLE_GEMINI_API_KEY");
  return {
    gemini: {
      configured: Boolean(geminiKey),
      key: geminiKey,
      model: envString(env, "EVE_GEMINI_MODEL") || DEFAULT_MODELS.gemini
    },
    cloudflare: {
      configured: Boolean(env?.AI && typeof env.AI.run === "function"),
      model: envString(env, "EVE_CLOUDFLARE_AI_MODEL") || DEFAULT_MODELS.cloudflare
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

  if (/quota|resource_exhausted|usage limit|exhausted/.test(text)) return nextUtcDay(now);
  return now + 60_000;
}

export function classifyProviderError(status, payload = {}) {
  const body = JSON.stringify(payload || {}).slice(0, 4_000);
  const detail = String(payload?.error?.message || payload?.message || payload?.error || body);
  const code = String(payload?.error?.status || payload?.error?.code || payload?.code || "").toUpperCase();
  const combined = (detail + " " + code + " " + body).toLowerCase();
  const exhausted = /resource_exhausted|quota|daily limit|monthly limit|neuron limit|usage limit|exhausted|free tier.*(limit|exceed)/.test(combined);
  if (/api[_\s-]*key[_\s-]*(invalid|not[_\s-]*valid)|invalid[_\s-]*api[_\s-]*key|api key.*(invalid|not valid)|api_key_invalid|unauthorized|permission denied/.test(combined) || status===401 || status===403) {
    return { kind:"credentials_or_permission", retryable:false, message:detail.slice(0,500) };
  }
  if (status===404 || /model.{0,40}(not found|not available|unsupported|does not exist)|unknown model/.test(combined)) {
    return { kind:"configuration_error", retryable:false, message:detail.slice(0,500) };
  }
  if (status===429 || exhausted) {
    return { kind:exhausted?"quota_exhausted":"rate_limited", retryable:true, message:detail.slice(0,500) };
  }
  if (status>=500 || status===408 || /timeout|temporarily unavailable|overloaded/.test(combined)) {
    return { kind:"provider_unavailable", retryable:true, message:detail.slice(0,500) };
  }
  return { kind:"provider_error", retryable:status===0 || status>=500, message:detail.slice(0,500) };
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

function extractNestedText(value, depth = 0) {
  if (depth > 6 || value == null) return "";
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(item => extractNestedText(item, depth+1)).filter(Boolean).join("\n").trim();
  if (typeof value !== "object") return "";
  const candidates = [
    value.response, value.output_text, value.generated_text, value.text,
    value.content, value.parts, value.message?.content,
    value.choices?.[0]?.message?.content, value.choices?.[0]?.text,
    value.candidates?.[0]?.content?.parts, value.output, value.result
  ];
  for (const candidate of candidates) {
    const text = extractNestedText(candidate, depth+1);
    if (text) return text;
  }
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
  if (!text) {
    const blocked = String(payload?.promptFeedback?.blockReason || "");
    throw Object.assign(new Error(blocked ? "Gemini blocked the response: " + blocked : "Gemini returned an empty answer."), {
      provider: "gemini", kind: blocked ? "blocked_response" : "empty_response", retryable: true
    });
  }
  return { text, usage: payload.usageMetadata || null };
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
  const text = extractNestedText(result);
  if (!text) throw Object.assign(new Error("Cloudflare Workers AI returned an empty answer."), {
    provider: "cloudflare", kind: "empty_response", retryable: true
  });
  return { text, usage: result?.usage || null };
}


function streamTextDelta(payload, provider) {
  if (!payload || typeof payload !== "object") return "";
  if (provider === "gemini") {
    return (payload?.candidates?.[0]?.content?.parts || [])
      .map(part => typeof part.text === "string" ? part.text : "")
      .filter(Boolean).join("");
  }
  const delta = payload.choices?.[0]?.delta?.content;
  if (typeof delta === "string") return delta;
  if (Array.isArray(delta)) return delta.map(item => item?.text || "").join("");
  if (typeof payload.response === "string") return payload.response;
  if (typeof payload.output_text === "string") return payload.output_text;
  if (typeof payload.text === "string") return payload.text;
  const message = payload.choices?.[0]?.message?.content;
  if (typeof message === "string") return message;
  return "";
}

async function consumeProviderEventStream(stream, provider, onToken) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  let usage = null;

  const processFrame = async frame => {
    const data = frame.split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart())
      .join("\n");
    if (!data || data.trim() === "[DONE]") return;
    let payload;
    try { payload = JSON.parse(data); } catch { return; }
    if (payload?.error) {
      const status = Number(payload.error.status || payload.status || 0);
      const classified = classifyProviderError(status, payload);
      throw Object.assign(new Error(classified.message || String(payload.error.message || "AI stream failed.")), {
        provider, status: status || null, kind: classified.kind, retryable: classified.retryable
      });
    }
    const token = streamTextDelta(payload, provider);
    if (token) {
      answer += token;
      await onToken(token);
    }
    usage = payload.usageMetadata || payload.usage || usage;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const frame = buffer.slice(0, boundary);
        const separator = buffer.slice(boundary).startsWith("\r\n\r\n") ? 4 : 2;
        buffer = buffer.slice(boundary + separator);
        await processFrame(frame);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) await processFrame(buffer);
  } catch (error) {
    try { await reader.cancel(error); } catch {}
    throw error;
  }
  return { text: answer.trim(), usage };
}

async function streamGemini(env, config, systemPrompt, messages, onToken) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(config.model) + ":streamGenerateContent?alt=sse";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: toGeminiMessages(messages),
        generationConfig: { temperature: 0.7, maxOutputTokens: MAX_RESPONSE_TOKENS }
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      let payload = {};
      try { payload = await response.json(); } catch {}
      const classified = classifyProviderError(response.status, payload);
      throw Object.assign(new Error(classified.message), {
        provider: "gemini", status: response.status, kind: classified.kind,
        retryable: classified.retryable, retryAfter: retryAfterValue(response.headers, payload)
      });
    }
    if (!response.body) throw Object.assign(new Error("Gemini returned no response stream."), {
      provider: "gemini", kind: "empty_response", retryable: true
    });
    return await consumeProviderEventStream(response.body, "gemini", onToken);
  } catch (error) {
    if (error?.provider) throw error;
    const timedOut = error?.name === "AbortError";
    throw Object.assign(new Error(timedOut ? "Gemini stream timed out." : "Gemini stream could not be reached."), {
      provider: "gemini", kind: timedOut ? "timeout" : "network_error", retryable: true
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function streamCloudflare(env, config, systemPrompt, messages, onToken) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(Object.assign(new Error("Cloudflare Workers AI stream timed out."), {
      provider: "cloudflare", kind: "timeout", retryable: true
    })), REQUEST_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([
      env.AI.run(config.model, {
        messages: [
          { role: "system", content: systemPrompt },
          ...messages.map(item => ({ role: item.role, content: item.content }))
        ],
        temperature: 0.7,
        max_tokens: MAX_RESPONSE_TOKENS,
        stream: true
      }),
      timeoutPromise
    ]);
    const stream = result?.body && typeof result.body.getReader === "function" ? result.body : result;
    if (stream && typeof stream.getReader === "function") {
      return await Promise.race([consumeProviderEventStream(stream, "cloudflare", onToken), timeoutPromise]);
    }
    const text = extractNestedText(result);
    if (!text) throw Object.assign(new Error("Cloudflare Workers AI returned an empty stream."), {
      provider: "cloudflare", kind: "empty_response", retryable: true
    });
    await onToken(text);
    return { text, usage: result?.usage || null };
  } catch (error) {
    if (error?.provider) throw error;
    const message = String(error?.message || "Cloudflare Workers AI stream failed.").slice(0, 500);
    const status = Number(error?.status || error?.statusCode || 0);
    const classified = classifyProviderError(status, { error: { message } });
    throw Object.assign(new Error(message), {
      provider: "cloudflare", status: status || null, kind: classified.kind, retryable: true
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

const STREAM_CALLERS = {
  gemini: streamGemini,
  cloudflare: streamCloudflare
};

const CALLERS = {
  gemini: callGemini,
  cloudflare: callCloudflare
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
  return providerOrder(env).map(id => {
    const cooldownUntil = Number(states[id]?.cooldown_until || 0) || null;
    const lastErrorCode = String(states[id]?.last_error_code || "") || null;
    const inCooldown = Boolean(cooldownUntil && cooldownUntil > Date.now());
    return {
      id, label:PROVIDER_LABELS[id], model:configs[id].model,
      configured:configs[id].configured,
      available:configs[id].configured && !inCooldown && !lastErrorCode,
      cooldownUntil, lastErrorCode,
      lastErrorAt:Number(states[id]?.last_error_at || 0) || null
    };
  });
}

export async function getEveAiStatusFromDb(env = {}, db = null) {
  const states = {};
  if (db) {
    try {
      const result = await db.prepare("SELECT provider,cooldown_until,last_error_code,last_error_at FROM eve_ai_provider_state").all();
      for (const row of result.results || []) {
        states[row.provider] = {
          cooldown_until:Number(row.cooldown_until || 0),
          last_error_code:String(row.last_error_code || ""),
          last_error_at:Number(row.last_error_at || 0)
        };
      }
    } catch {}
  }
  return getEveAiStatus(env, states);
}

export async function runEveAIStream({ env = {}, db = null, systemPrompt, messages = [], onToken = async () => {} } = {}) {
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

    let streamedText = "";
    const emit = async token => {
      const value = String(token || "");
      if (!value) return;
      streamedText += value;
      await onToken(value);
    };

    try {
      const result = await STREAM_CALLERS[id](env, configs[id], systemPrompt, messages, emit);
      if (!streamedText && !result.text) {
        throw Object.assign(new Error("The AI provider returned no usable text."), {
          provider: id, kind: "empty_response", retryable: true
        });
      }
      await recordUsage(db, id, true, result.usage);
      await saveProviderState(db, id, 0, "");
      return {
        ok: true, answer: streamedText || result.text, provider: id,
        providerLabel: PROVIDER_LABELS[id], model: configs[id].model,
        fallback: id !== order[0], partial: false, errors
      };
    } catch (error) {
      const kind = String(error?.kind || "provider_error");
      let cooldownUntil = 0;
      if (kind === "quota_exhausted" || kind === "rate_limited") {
        cooldownUntil = quotaCooldown(id, error?.message, error?.retryAfter);
      } else if (kind === "provider_unavailable" || kind === "timeout" || kind === "network_error") {
        cooldownUntil = Date.now() + 30_000;
      } else if (kind === "credentials_or_permission" || kind === "configuration_error") {
        cooldownUntil = Date.now() + 5 * 60_000;
      } else {
        cooldownUntil = Date.now() + 60_000;
      }
      const status = Number(error?.status || 0) || null;
      await saveProviderState(db, id, cooldownUntil, kind + (status ? ":" + status : ""));
      await recordUsage(db, id, false, null);
      errors.push({ provider: id, kind, status });
      if (streamedText) {
        return {
          ok: true, answer: streamedText, provider: id,
          providerLabel: PROVIDER_LABELS[id], model: configs[id].model,
          fallback: id !== order[0], partial: true, errors
        };
      }
    }
  }

  return {
    ok: false, answer: "", provider: null, providerLabel: null,
    model: null, fallback: false, partial: false, errors
  };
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
      } else if (kind === "credentials_or_permission" || kind === "configuration_error") {
        cooldownUntil = Date.now() + 5 * 60_000;
      } else {
        cooldownUntil = Date.now() + 60_000;
      }
      const status = Number(error?.status || 0) || null;
      await saveProviderState(db, id, cooldownUntil, kind + (status ? ":" + status : ""));
      await recordUsage(db, id, false, null);
      errors.push({ provider: id, kind, status });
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
