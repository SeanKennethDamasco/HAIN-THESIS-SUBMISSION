import dotenv from "dotenv";
import pool from "../db/neon";

dotenv.config();

const run = async () => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      CREATE TABLE IF NOT EXISTS password_change_requests (
        id BIGSERIAL PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ,
        resolved_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        CONSTRAINT password_change_requests_status_check
          CHECK (status IN ('pending', 'approved', 'denied'))
      )
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_password_change_requests_one_pending
        ON password_change_requests(admin_id)
        WHERE status = 'pending'
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_password_change_requests_status_created
        ON password_change_requests(status, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(120) PRIMARY KEY,
        value BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL
      )
    `);

    await client.query(`
      INSERT INTO system_settings (key, value)
      VALUES
        ('auto_approve_recipe_submissions', FALSE),
        ('auto_approve_reject_flagged_content', FALSE),
        ('new_admin_accounts_require_approval', FALSE),
        ('maintenance_mode', FALSE)
      ON CONFLICT (key) DO NOTHING
    `);

    await client.query("COMMIT");
    console.log("Admin request/settings migration complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Admin request/settings migration failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
};

run();
