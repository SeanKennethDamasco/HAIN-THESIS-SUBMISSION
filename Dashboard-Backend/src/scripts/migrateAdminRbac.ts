import dotenv from "dotenv";
import pool from "../db/neon";
import { invalidateActiveSessions } from "../auth/session";

dotenv.config();

const run = async () => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      ALTER TABLE admins
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE
    `);

    await client.query(`
      ALTER TABLE admins
      ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ
    `);

    await client.query(`
      ALTER TABLE admins
      ADD COLUMN IF NOT EXISTS deactivated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL
    `);

    await client.query(`
      UPDATE admins
      SET role = 'super_admin'
      WHERE role IS NULL
         OR role = 'System Administrator'
         OR role NOT IN ('super_admin', 'admin', 'moderator')
    `);

    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'admins_role_check'
            AND conrelid = 'public.admins'::regclass
        ) THEN
          ALTER TABLE admins
          ADD CONSTRAINT admins_role_check
          CHECK (role IN ('super_admin', 'admin', 'moderator'));
        END IF;
      END $$
    `);

    const admins = await client.query<{ id: number }>("SELECT id FROM admins");

    for (const admin of admins.rows) {
      await invalidateActiveSessions(client, admin.id, "expired");
    }

    await client.query("COMMIT");
    console.log(`Admin RBAC migration complete. Invalidated ${admins.rowCount ?? 0} admin session group(s).`);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Admin RBAC migration failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
};

run();
