-- Settings → Privacy → "Share Anonymous Analytics". Off = the user isn't
-- counted in daily-active-user stats (GDPR right to object).
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_analytics BOOLEAN NOT NULL DEFAULT TRUE;
