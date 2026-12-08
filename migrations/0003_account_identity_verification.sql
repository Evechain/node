ALTER TABLE evechain_accounts ADD COLUMN email_verified_at INTEGER;
ALTER TABLE evechain_accounts ADD COLUMN phone_e164 TEXT;
ALTER TABLE evechain_accounts ADD COLUMN phone_verified_at INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS evechain_accounts_phone_unique
  ON evechain_accounts(phone_e164) WHERE phone_e164 IS NOT NULL;

CREATE TABLE IF NOT EXISTS evechain_account_identities (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('github','google')),
  provider_subject TEXT NOT NULL,
  provider_email TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, provider_subject)
);
CREATE INDEX IF NOT EXISTS evechain_account_identities_account ON evechain_account_identities(account_id);

CREATE TABLE IF NOT EXISTS evechain_oauth_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('github','google')),
  code_verifier TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS evechain_oauth_states_expiry ON evechain_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS evechain_verifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('email','phone')),
  destination TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('gmail','telegram')),
  display_name TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  link_token_hash TEXT,
  telegram_chat_id TEXT,
  telegram_user_id TEXT,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS evechain_verifications_destination ON evechain_verifications(kind, destination, created_at);
CREATE INDEX IF NOT EXISTS evechain_verifications_expiry ON evechain_verifications(expires_at);
CREATE INDEX IF NOT EXISTS evechain_verifications_telegram ON evechain_verifications(telegram_chat_id, telegram_user_id, state);
