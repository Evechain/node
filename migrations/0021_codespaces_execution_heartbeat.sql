ALTER TABLE evechain_codespaces_node_jobs
ADD COLUMN execution_last_seen_at INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_execution_heartbeat
ON evechain_codespaces_node_jobs(status, execution_last_seen_at);
