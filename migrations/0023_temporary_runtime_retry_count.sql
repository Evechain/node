-- Keep automatic temporary-runtime recovery bounded across notebook callbacks and session restarts.
ALTER TABLE temporary_runtime_node_jobs
ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0);
