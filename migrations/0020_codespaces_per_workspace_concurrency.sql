-- Ensure the per-workspace Codespaces job ledger exists in every D1 binding,
-- including preview databases that did not receive the earlier Codespaces migrations.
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
  expires_at INTEGER NOT NULL,
  agent_last_seen_at INTEGER NOT NULL DEFAULT 0,
  wake_attempts INTEGER NOT NULL DEFAULT 0,
  last_wake_at INTEGER NOT NULL DEFAULT 0,
  stage_started_at INTEGER NOT NULL DEFAULT 0,
  deploy_attempts INTEGER NOT NULL DEFAULT 0,
  supervisor_last_seen_at INTEGER NOT NULL DEFAULT 0,
  supervisor_state TEXT NOT NULL DEFAULT 'unknown',
  supervisor_message TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS evechain_background_task_runs (
  task_name TEXT PRIMARY KEY,
  last_started_at INTEGER NOT NULL,
  last_completed_at INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'running',
  last_message TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_account
  ON evechain_codespaces_node_jobs(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_agent
  ON evechain_codespaces_node_jobs(codespace_name, status, expires_at);
CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_agent_heartbeat
  ON evechain_codespaces_node_jobs(codespace_name, status, agent_last_seen_at);
CREATE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_running_heartbeat
  ON evechain_codespaces_node_jobs(status, agent_last_seen_at, updated_at);

DROP INDEX IF EXISTS evechain_codespaces_node_jobs_one_per_account;
DROP INDEX IF EXISTS evechain_codespaces_node_jobs_one_per_codespace;
CREATE UNIQUE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_one_per_account_codespace
  ON evechain_codespaces_node_jobs(account_id, codespace_name)
  WHERE status IN ('queued','running','ready');

-- The full schema above includes the earlier Codespaces recovery/supervisor
-- migrations. Record them so a later preview migration run does not re-add
-- columns that are already present.
INSERT INTO d1_migrations(name)
SELECT '0011_codespaces_node_jobs.sql'
WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0011_codespaces_node_jobs.sql');
INSERT INTO d1_migrations(name)
SELECT '0012_codespaces_agent_recovery.sql'
WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0012_codespaces_agent_recovery.sql');
INSERT INTO d1_migrations(name)
SELECT '0013_codespaces_recovery_heartbeat.sql'
WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0013_codespaces_recovery_heartbeat.sql');
INSERT INTO d1_migrations(name)
SELECT '0014_codespaces_retry_timeouts.sql'
WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0014_codespaces_retry_timeouts.sql');
INSERT INTO d1_migrations(name)
SELECT '0016_codespaces_supervisor_heartbeat.sql'
WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='0016_codespaces_supervisor_heartbeat.sql');
