-- Bound automatic retries when Kaggle's single batch CPU slot is occupied.
ALTER TABLE temporary_runtime_node_jobs
ADD COLUMN quota_retry_count INTEGER NOT NULL DEFAULT 0 CHECK (quota_retry_count >= 0);
