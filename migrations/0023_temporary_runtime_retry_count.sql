-- Keep automatic temporary-runtime recovery bounded across notebook callbacks and session restarts.
ALTER TABLE temporary_runtime_node_jobs
ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0);

-- This deployment's stored Kaggle output confirms EAI_AGAIN / temporary DNS
-- resolution failure. Mark only this exact job so the new Worker can perform
-- its one bounded recovery using the refreshed notebook source and callback.
UPDATE temporary_runtime_node_jobs
SET stage = 'network_unavailable',
    message = 'Kaggle ended this session after an EAI_AGAIN / temporary DNS resolution failure. Eve will re-submit this private notebook once with the updated recovery logic.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE job_id = 'bc100f2c-5069-4e44-bf2c-833f008a36aa'
  AND provider = 'kaggle'
  AND status = 'failed'
  AND stage = 'kaggle_session_ended';
