CREATE INDEX IF NOT EXISTS idx_posts_status_active_created
  ON posts (UPPER(status::text), is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_flagged_content_queue_health
  ON flagged_content (status, resolution, resolved_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_deletions_status_requested
  ON account_deletions (status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_moderation_status_updated
  ON user_moderation (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_desc
  ON audit_logs (created_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'flagged_content_resolution_consistency'
      AND conrelid = 'public.flagged_content'::regclass
  ) THEN
    ALTER TABLE flagged_content
    ADD CONSTRAINT flagged_content_resolution_consistency
    CHECK (
      (
        status IN ('pending', 'under_review')
        AND resolution IS NULL
        AND resolved_at IS NULL
      )
      OR
      (
        status = 'resolved'
        AND resolution IN ('cleared', 'action_taken')
        AND resolved_at IS NOT NULL
      )
    );
  END IF;
END $$;
