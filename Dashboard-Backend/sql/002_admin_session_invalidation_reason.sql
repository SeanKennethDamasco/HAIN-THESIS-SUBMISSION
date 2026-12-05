ALTER TABLE admin_sessions
ADD COLUMN IF NOT EXISTS invalidation_reason VARCHAR(64);
