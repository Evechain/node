CREATE TABLE IF NOT EXISTS temporary_runtime_node_jobs (
  job_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('daytona','kaggle')),
  resource_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','ready','blocked','failed')),
  stage TEXT NOT NULL,
  message TEXT NOT NULL,
  process_id TEXT,
  bootstrap_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS temporary_runtime_node_jobs_account
  ON temporary_runtime_node_jobs(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS temporary_runtime_node_jobs_resource
  ON temporary_runtime_node_jobs(provider, resource_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_one_active_per_provider
  ON temporary_runtime_node_jobs(account_id, provider)
  WHERE status IN ('queued','running','ready');
