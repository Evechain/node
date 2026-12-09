CREATE TABLE IF NOT EXISTS eve_ai_conversations (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS eve_ai_conversations_account_updated
  ON eve_ai_conversations(account_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS eve_ai_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES eve_ai_conversations(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS eve_ai_messages_conversation_created
  ON eve_ai_messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS eve_ai_messages_account_created
  ON eve_ai_messages(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS eve_ai_memories (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(account_id, content)
);
CREATE INDEX IF NOT EXISTS eve_ai_memories_account_created
  ON eve_ai_memories(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS eve_ai_provider_usage (
  provider TEXT NOT NULL,
  day_key TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(provider, day_key)
);

CREATE TABLE IF NOT EXISTS eve_ai_provider_state (
  provider TEXT PRIMARY KEY,
  cooldown_until INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  last_error_at INTEGER,
  updated_at INTEGER NOT NULL
);
