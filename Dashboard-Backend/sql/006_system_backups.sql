CREATE TABLE IF NOT EXISTS system_backups (
  backup_id    SERIAL PRIMARY KEY,
  backup_type  VARCHAR(50)  NOT NULL DEFAULT 'manual',
  status       VARCHAR(50)  NOT NULL DEFAULT 'success',
  integrity_status VARCHAR(50) NOT NULL DEFAULT 'passed',
  started_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  file_path    TEXT,
  notes        TEXT,
  triggered_by VARCHAR(100),
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_backups_created_at
  ON system_backups(created_at DESC);
