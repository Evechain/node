CREATE TABLE IF NOT EXISTS evechain_daytona_device_flows (
  flow_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  issuer TEXT NOT NULL,
  token_endpoint TEXT NOT NULL,
  client_id TEXT NOT NULL,
  audience TEXT,
  scope TEXT,
  device_code_ciphertext TEXT NOT NULL,
  device_code_iv TEXT NOT NULL,
  verification_uri TEXT NOT NULL,
  verification_uri_complete TEXT,
  user_code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  interval_seconds INTEGER NOT NULL,
  last_polled_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS evechain_daytona_device_flows_account
  ON evechain_daytona_device_flows(account_id, created_at);

CREATE INDEX IF NOT EXISTS evechain_daytona_device_flows_expiry
  ON evechain_daytona_device_flows(expires_at);
