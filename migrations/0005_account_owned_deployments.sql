ALTER TABLE deployments ADD COLUMN account_id TEXT;

CREATE INDEX IF NOT EXISTS deployments_account_created
  ON deployments(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS deployments_account_status
  ON deployments(account_id, status, updated_at DESC);
