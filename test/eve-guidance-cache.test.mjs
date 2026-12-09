import test from "node:test";
import assert from "node:assert/strict";
import {
  getCachedEveGuidance,
  saveEveGuidance,
  providerSetupCacheKey
} from "../lib/eve-guidance-cache.mjs";

class MemoryD1 {
  constructor() { this.rows = new Map(); }
  prepare(sql) {
    const db = this;
    return {
      bind(...values) {
        return {
          async first() {
            if (sql.includes("SELECT answer")) {
              const row = db.rows.get(values[0]);
              if (!row || row.expires_at <= values[1]) return null;
              return { ...row };
            }
            return null;
          },
          async run() {
            if (sql.includes("INSERT INTO eve_intelligence_guidance_cache")) {
              const [key, provider, version, answer, model, created, updated, expires] = values;
              db.rows.set(key, { cache_key:key, provider_id:provider, guidance_version:version, answer, model,
                created_at:created, updated_at:updated, expires_at:expires, hit_count:0 });
              return { meta: { changes: 1 } };
            }
            if (sql.includes("UPDATE eve_intelligence_guidance_cache SET hit_count")) {
              const row = db.rows.get(values[1]);
              if (row) { row.hit_count += 1; row.updated_at = values[0]; }
              return { meta: { changes: row ? 1 : 0 } };
            }
            return { meta: { changes: 0 } };
          }
        };
      }
    };
  }
}

test("provider setup guidance is cached globally by provider and guidance version", async () => {
  const db = new MemoryD1();
  const key = providerSetupCacheKey("hetzner");
  assert.equal(key, providerSetupCacheKey("hetzner"));
  assert.notEqual(key, providerSetupCacheKey("digitalocean"));
  await saveEveGuidance(db, {
    cacheKey:key, providerId:"hetzner", version:"provider-setup-v2",
    answer:"Use a scoped token and verify the project.", model:"eve-model",
    ttlMs: 10_000, now: 100
  });
  const first = await getCachedEveGuidance(db, key, 200);
  const second = await getCachedEveGuidance(db, key, 300);
  assert.equal(first.answer, "Use a scoped token and verify the project.");
  assert.equal(first.cached, true);
  assert.equal(second.hitCount, 2);
  assert.equal(await getCachedEveGuidance(db, key, 20_000), null);
});
