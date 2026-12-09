ALTER TABLE deployments ADD COLUMN idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS deployments_account_idempotency
  ON deployments(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
