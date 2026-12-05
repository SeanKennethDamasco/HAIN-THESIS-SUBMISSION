CREATE TABLE IF NOT EXISTS report_user_notifications (
  id BIGSERIAL PRIMARY KEY,
  report_id UUID REFERENCES reports(report_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  report_type VARCHAR(20) NOT NULL,
  resolution VARCHAR(64) NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_user_notifications_user_created
  ON report_user_notifications(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_user_notifications_report
  ON report_user_notifications(report_id);
