ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN stage_started_at INTEGER NOT NULL DEFAULT 0;

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN deploy_attempts INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_running_heartbeat
  ON evechain_codespaces_node_jobs(status, agent_last_seen_at, updated_at);
