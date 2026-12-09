ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN agent_last_seen_at INTEGER NOT NULL DEFAULT 0;

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN wake_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN last_wake_at INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_agent_heartbeat
  ON evechain_codespaces_node_jobs(codespace_name, status, agent_last_seen_at);
