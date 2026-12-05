import pool from "../db/neon";

const PROVIDER = "themealdb";

const envEnabled = () => process.env.RECIPE_IMPORT_ENABLED?.trim().toLowerCase() === "true";

export const getRecipeImportAutomation = async () => {
  const result = await pool.query<{ scheduled_imports_enabled: boolean | null }>(
    `SELECT scheduled_imports_enabled FROM recipe_automation_settings WHERE provider = $1`,
    [PROVIDER],
  );
  const override = result.rows[0]?.scheduled_imports_enabled;
  return { enabled: override ?? envEnabled(), override: override ?? null };
};

export const setRecipeImportAutomation = async (enabled: boolean, adminId: number | null) => {
  await pool.query(
    `INSERT INTO recipe_automation_settings (provider, scheduled_imports_enabled, updated_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (provider) DO UPDATE SET
       scheduled_imports_enabled = EXCLUDED.scheduled_imports_enabled,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [PROVIDER, enabled, adminId],
  );
  return { enabled, override: enabled };
};
