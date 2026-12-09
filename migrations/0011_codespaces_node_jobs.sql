CREATE TABLE IF NOT EXISTS evechain_codespaces_node_jobs (
  job_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES evechain_accounts(id) ON DELETE CASCADE,
  codespace_name TEXT NOT NULL,
  github_user_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','ready','blocked','failed')),
  stage TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_account
  ON evechain_codespaces_node_jobs(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_agent
  ON evechain_codespaces_node_jobs(codespace_name, status, expires_at);

-- One active deployment job per Evechain account and per Codespace.
CREATE UNIQUE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_one_per_account
  ON evechain_codespaces_node_jobs(account_id)
  WHERE status IN ('queued','running');

CREATE UNIQUE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_one_per_codespace
  ON evechain_codespaces_node_jobs(codespace_name)
  WHERE status IN ('queued','running');
