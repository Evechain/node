-- Allow several nodes to deploy concurrently from the same connected account.
-- Temporary runtimes are unique per selected sandbox/notebook, not per provider.
-- Codespaces are unique per selected workspace, not per Evechain account.
-- Request keys make retries of one UI submission idempotent without blocking new nodes.

ALTER TABLE temporary_runtime_node_jobs ADD COLUMN request_key TEXT;

DROP INDEX IF EXISTS temporary_runtime_node_jobs_one_active_per_provider;
CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_one_active_per_resource
  ON temporary_runtime_node_jobs(account_id, provider, resource_id)
  WHERE status IN ('queued','running','ready');

CREATE UNIQUE INDEX IF NOT EXISTS temporary_runtime_node_jobs_request_key
  ON temporary_runtime_node_jobs(account_id, provider, request_key)
  WHERE request_key IS NOT NULL;

DROP INDEX IF EXISTS evechain_codespaces_node_jobs_one_per_account;
DROP INDEX IF EXISTS evechain_codespaces_node_jobs_one_per_codespace;
CREATE UNIQUE INDEX IF NOT EXISTS evechain_codespaces_node_jobs_one_per_account_codespace
  ON evechain_codespaces_node_jobs(account_id, codespace_name)
  WHERE status IN ('queued','running','ready');
