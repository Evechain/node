CREATE TABLE IF NOT EXISTS eve_intelligence_guidance_cache (
  cache_key TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  guidance_version TEXT NOT NULL,
  answer TEXT NOT NULL,
  model TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS eve_intelligence_guidance_cache_expiry
  ON eve_intelligence_guidance_cache(expires_at);
