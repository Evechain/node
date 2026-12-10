CREATE TABLE IF NOT EXISTS evechain_background_task_runs (
  task_name TEXT PRIMARY KEY,
  last_started_at INTEGER NOT NULL,
  last_completed_at INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'running',
  last_message TEXT NOT NULL DEFAULT ''
);
