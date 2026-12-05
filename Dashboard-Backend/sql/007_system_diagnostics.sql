CREATE TABLE IF NOT EXISTS system_diagnostics (
  diagnostic_id SERIAL PRIMARY KEY,
  error_message TEXT         NOT NULL,
  diagnostics   TEXT,
  status        VARCHAR(20)  NOT NULL DEFAULT 'INFO',
  source_module VARCHAR(100),
  logged_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_diagnostics_logged_at
  ON system_diagnostics(logged_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_diagnostics_status
  ON system_diagnostics(status);
