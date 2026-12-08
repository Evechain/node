ALTER TABLE evechain_account_sessions
  ADD COLUMN absolute_expires_at INTEGER NOT NULL DEFAULT 0;

-- Existing sessions receive a six-month absolute cap while their seven-day
-- idle expiry is extended by the rolling-session logic after deployment.
UPDATE evechain_account_sessions
SET absolute_expires_at = expires_at + 15552000000
WHERE absolute_expires_at = 0;

CREATE TABLE IF NOT EXISTS evechain_provider_connections (
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  credential_ciphertext TEXT NOT NULL,
  credential_iv TEXT NOT NULL,
  account_label TEXT,
  catalog_mode TEXT,
  connected_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  verified_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, provider)
);

CREATE INDEX IF NOT EXISTS evechain_provider_connections_provider
  ON evechain_provider_connections(provider);
CREATE INDEX IF NOT EXISTS evechain_provider_connections_updated
  ON evechain_provider_connections(account_id, updated_at);
