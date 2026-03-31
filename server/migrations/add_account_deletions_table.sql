-- Migration: Add account_deletions archive table and deletion_requested_at to users
-- Run this on your database before deploying the server changes.

-- 1. Add deletion_requested_at column to users for fast lookup without a JOIN
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

-- 2. Create the account_deletions archive table
CREATE TABLE IF NOT EXISTS account_deletions (
  id             SERIAL       PRIMARY KEY,
  user_id        UUID         NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  reason         VARCHAR(255),
  feedback       TEXT,
  requested_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  scheduled_for  TIMESTAMPTZ  NOT NULL DEFAULT now() + INTERVAL '30 days',
  status         VARCHAR(20)  NOT NULL DEFAULT 'pending',
  completed_at   TIMESTAMPTZ,
  CONSTRAINT account_deletions_status_check
    CHECK (status IN ('pending', 'cancelled', 'completed'))
);

-- 3. Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_account_deletions_user_id
  ON account_deletions(user_id);

CREATE INDEX IF NOT EXISTS idx_account_deletions_pending
  ON account_deletions(status, scheduled_for)
  WHERE status = 'pending';
