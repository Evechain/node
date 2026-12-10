-- Preserve redacted Codespaces setup/build output so Eve can diagnose failures
-- without requiring users to open the Codespaces terminal.
ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN diagnostic_output TEXT NOT NULL DEFAULT '';

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN diagnostic_source TEXT NOT NULL DEFAULT '';

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN diagnostic_updated_at INTEGER NOT NULL DEFAULT 0;
