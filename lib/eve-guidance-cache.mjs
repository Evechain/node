export const EVE_GUIDANCE_CACHE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
export const EVE_GUIDANCE_CACHE_VERSION = "provider-setup-v2";

export function providerSetupCacheKey(providerId) {
  const id = String(providerId || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{2,64}$/.test(id)) throw new Error("Invalid provider cache identifier.");
  return "provider-setup:" + EVE_GUIDANCE_CACHE_VERSION + ":" + id;
}

export async function getCachedEveGuidance(db, cacheKey, now = Date.now()) {
  if (!db || typeof cacheKey !== "string") return null;
  try {
    const row = await db.prepare(
      "SELECT answer,model,created_at,expires_at,hit_count FROM eve_intelligence_guidance_cache WHERE cache_key=? AND expires_at>? LIMIT 1"
    ).bind(cacheKey, now).first();
    if (!row || typeof row.answer !== "string" || !row.answer.trim()) return null;
    await db.prepare(
      "UPDATE eve_intelligence_guidance_cache SET hit_count=hit_count+1,updated_at=? WHERE cache_key=?"
    ).bind(now, cacheKey).run();
    return {
      answer: row.answer,
      model: row.model || null,
      createdAt: Number(row.created_at) || null,
      expiresAt: Number(row.expires_at) || null,
      hitCount: Number(row.hit_count || 0) + 1,
      cached: true
    };
  } catch {
    // Missing migration or temporary D1 trouble must not prevent guidance.
    return null;
  }
}

export async function saveEveGuidance(db, {
  cacheKey, providerId, version = EVE_GUIDANCE_CACHE_VERSION,
  answer, model = null, ttlMs = EVE_GUIDANCE_CACHE_TTL_MS, now = Date.now()
} = {}) {
  if (!db || typeof cacheKey !== "string" || typeof providerId !== "string" ||
      typeof answer !== "string" || !answer.trim()) return false;
  try {
    await db.prepare(
      "INSERT INTO eve_intelligence_guidance_cache " +
      "(cache_key,provider_id,guidance_version,answer,model,created_at,updated_at,expires_at,hit_count) " +
      "VALUES(?,?,?,?,?,?,?,?,0) " +
      "ON CONFLICT(cache_key) DO UPDATE SET provider_id=excluded.provider_id," +
      "guidance_version=excluded.guidance_version,answer=excluded.answer,model=excluded.model," +
      "created_at=excluded.created_at,updated_at=excluded.updated_at,expires_at=excluded.expires_at,hit_count=0"
    ).bind(cacheKey, providerId, version, answer.trim(), model, now, now, now + ttlMs).run();
    return true;
  } catch {
    return false;
  }
}
