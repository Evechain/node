ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN supervisor_last_seen_at INTEGER NOT NULL DEFAULT 0;

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN supervisor_state TEXT NOT NULL DEFAULT 'unknown';

ALTER TABLE evechain_codespaces_node_jobs
  ADD COLUMN supervisor_message TEXT NOT NULL DEFAULT '';
