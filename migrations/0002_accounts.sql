CREATE TABLE IF NOT EXISTS evechain_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS evechain_accounts_created ON evechain_accounts(created_at);
CREATE TABLE IF NOT EXISTS evechain_account_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS evechain_account_sessions_account ON evechain_account_sessions(account_id);
CREATE INDEX IF NOT EXISTS evechain_account_sessions_expiry ON evechain_account_sessions(expires_at);
