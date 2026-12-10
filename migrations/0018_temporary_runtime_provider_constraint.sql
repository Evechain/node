-- Expand temporary node deployments to all supported temporary runtimes.
-- Rebuild the table because SQLite cannot alter a CHECK constraint in place.
-- Existing Daytona jobs and all job metadata are preserved.
DROP TABLE IF EXISTS temporary_runtime_node_jobs_rebuild;

CREATE TABLE temporary_runtime_node_jobs_rebuild (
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

INSERT INTO temporary_runtime_node_jobs_rebuild (
  job_id,account_id,provider,resource_id,status,stage,message,process_id,
  bootstrap_token_hash,created_at,updated_at,completed_at
)
SELECT
  job_id,account_id,provider,resource_id,status,stage,message,process_id,
  bootstrap_token_hash,created_at,updated_at,completed_at
FROM temporary_runtime_node_jobs;

DROP TABLE temporary_runtime_node_jobs;
ALTER TABLE temporary_runtime_node_jobs_rebuild RENAME TO temporary_runtime_node_jobs;

CREATE INDEX IF NOT EXISTS temporary_runtime_node_jobs_account
  ON temporary_runtime_node_jobs(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS temporary_runtime_node_jobs_resource
  ON temporary_runtime_node_jobs(provider, resource_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_one_active_per_provider
  ON temporary_runtime_node_jobs(account_id, provider)
  WHERE status IN ('queued','running','ready');
