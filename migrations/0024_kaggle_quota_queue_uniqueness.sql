-- Keep only one waiting Kaggle CPU-quota deployment per account.
-- Older retries remain visible as superseded history but cannot race for the
-- single account-level batch CPU slot.
UPDATE temporary_runtime_node_jobs
SET stage = 'superseded_by_newer_quota_request',
    message = 'This repeated Kaggle request has been folded into the newest waiting deployment. Eve will start only one pending node when the batch CPU slot is free.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE provider = 'kaggle'
  AND status = 'blocked'
  AND stage = 'kaggle_compute_quota'
  AND job_id <> (
    SELECT job_id
    FROM temporary_runtime_node_jobs
    WHERE provider = 'kaggle'
      AND status = 'blocked'
      AND stage = 'kaggle_compute_quota'
    ORDER BY created_at DESC
    LIMIT 1
  );

CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_one_kaggle_quota_per_account
  ON temporary_runtime_node_jobs(account_id)
  WHERE provider = 'kaggle'
    AND status = 'blocked'
    AND stage = 'kaggle_compute_quota';
