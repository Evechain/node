CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  region TEXT NOT NULL,
  plan TEXT NOT NULL,
  provider_resource_id TEXT,
  public_ipv4 TEXT,
  public_ipv6 TEXT,
  node_agent_url TEXT,
  bootstrap_token_hash TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS deployments_status_created ON deployments(status, created_at);
CREATE INDEX IF NOT EXISTS deployments_provider_resource ON deployments(provider, provider_resource_id);
CREATE TABLE IF NOT EXISTS deployment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deployment_id TEXT NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  message TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deployment_events_lookup ON deployment_events(deployment_id, id);
CREATE TABLE IF NOT EXISTS deployment_rate_limits (
  key_hash TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL
);
