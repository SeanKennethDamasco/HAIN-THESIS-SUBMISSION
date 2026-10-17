import { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import { RECIPE_IMPORT_TARGETS, type RecipeImportTarget } from "./recipeImportTargets";

const PROVIDER = "themealdb";
const PRIORITIES = [10, 20, 30, 40];

type Queryable = Pool | PoolClient;

export const configuredImportBatchSize = () => {
  const parsed = Number.parseInt(process.env.RECIPE_IMPORT_BATCH_SIZE || "5", 10);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(parsed, 25)) : 5;
};

export type RecipeImportTargetConfiguration = {
  target: RecipeImportTarget;
  enabled: boolean;
  priority: number;
  batchSize: number | null;
};

export type RecipeImportConfiguration = {
  defaultBatchSize: number;
  defaultBatchSizeOverride: number | null;
  targets: RecipeImportTargetConfiguration[];
};

export type RecipeImportConfigurationUpdate = {
  defaultBatchSize: number;
  targets: RecipeImportTargetConfiguration[];
};

const defaultTargets = (): RecipeImportTargetConfiguration[] =>
  RECIPE_IMPORT_TARGETS.map((target, index) => ({
    target,
    enabled: true,
    priority: PRIORITIES[index],
    batchSize: null,
  }));

export const isRecipeImportTarget = (value: unknown): value is RecipeImportTarget =>
  typeof value === "string" && (RECIPE_IMPORT_TARGETS as readonly string[]).includes(value);

const isBatchSize = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 25;

export const validateRecipeImportConfigurationUpdate = (value: unknown): RecipeImportConfigurationUpdate => {
  if (!value || typeof value !== "object") throw new Error("Configuration payload must be an object.");
  const payload = value as Record<string, unknown>;
  if (!isBatchSize(payload.defaultBatchSize)) throw new Error("defaultBatchSize must be an integer between 1 and 25.");
  if (!Array.isArray(payload.targets) || payload.targets.length !== RECIPE_IMPORT_TARGETS.length) {
    throw new Error("targets must include each supported import category exactly once.");
  }

  const targets = payload.targets.map((entry): RecipeImportTargetConfiguration => {
    if (!entry || typeof entry !== "object") throw new Error("Each target configuration must be an object.");
    const target = entry as Record<string, unknown>;
    if (!isRecipeImportTarget(target.target)) throw new Error("Unknown import target.");
    if (typeof target.enabled !== "boolean") throw new Error(`${target.target}.enabled must be a boolean.`);
    if (!Number.isInteger(target.priority) || (target.priority as number) < 1 || (target.priority as number) > 100) {
      throw new Error(`${target.target}.priority must be an integer between 1 and 100.`);
    }
    if (target.batchSize !== null && !isBatchSize(target.batchSize)) {
      throw new Error(`${target.target}.batchSize must be null or an integer between 1 and 25.`);
    }
    return { target: target.target, enabled: target.enabled, priority: target.priority as number, batchSize: target.batchSize as number | null };
  });

  if (new Set(targets.map((target) => target.target)).size !== RECIPE_IMPORT_TARGETS.length) {
    throw new Error("Each supported import target may appear only once.");
  }
  if (new Set(targets.map((target) => target.priority)).size !== targets.length) {
    throw new Error("Each import target must have a unique priority.");
  }
  return { defaultBatchSize: payload.defaultBatchSize, targets };
};

export const enabledTargetsByPriority = (targets: RecipeImportTargetConfiguration[]) =>
  targets.filter((target) => target.enabled).sort((a, b) => a.priority - b.priority || a.target.localeCompare(b.target));

export const batchSizeForTarget = (target: RecipeImportTargetConfiguration, defaultBatchSize: number) =>
  target.batchSize ?? defaultBatchSize;

export const selectConfiguredTarget = (
  targets: RecipeImportTargetConfiguration[],
  nextTargetIndex: number,
  requestedTarget?: RecipeImportTarget,
) => {
  const enabled = enabledTargetsByPriority(targets);
  if (requestedTarget) return { target: enabled.find((entry) => entry.target === requestedTarget) || null, index: null, enabled };
  if (enabled.length === 0) return { target: null, index: null, enabled };
  const index = Math.abs(nextTargetIndex) % enabled.length;
  return { target: enabled[index], index, enabled };
};

const isMigrationUnavailable = (error: unknown) =>
  typeof error === "object" && error !== null && ["42P01", "42703"].includes(String((error as { code?: unknown }).code));

export const getRecipeImportConfiguration = async (executor: Queryable = pool): Promise<RecipeImportConfiguration> => {
  try {
    const [settings, targetRows] = await Promise.all([
      executor.query<{ default_import_batch_size: number | null }>(
        `SELECT default_import_batch_size FROM recipe_automation_settings WHERE provider = $1`, [PROVIDER],
      ),
      executor.query<{ target: RecipeImportTarget; enabled: boolean; priority: number; batch_size: number | null }>(
        `SELECT target, enabled, priority, batch_size
           FROM recipe_import_target_configuration
          WHERE provider = $1
          ORDER BY priority, target`, [PROVIDER],
      ),
    ]);
    const override = settings.rows[0]?.default_import_batch_size ?? null;
    const targets = targetRows.rows.length === RECIPE_IMPORT_TARGETS.length
      ? targetRows.rows.map((row) => ({ target: row.target, enabled: row.enabled, priority: Number(row.priority), batchSize: row.batch_size === null ? null : Number(row.batch_size) }))
      : defaultTargets();
    return { defaultBatchSize: override ?? configuredImportBatchSize(), defaultBatchSizeOverride: override, targets };
  } catch (error) {
    // A code deployment before migration 018 must retain the existing import behavior.
    if (!isMigrationUnavailable(error)) throw error;
    return { defaultBatchSize: configuredImportBatchSize(), defaultBatchSizeOverride: null, targets: defaultTargets() };
  }
};

export const setRecipeImportConfiguration = async (
  update: RecipeImportConfigurationUpdate,
  adminId: number | null,
  executor: Queryable = pool,
): Promise<RecipeImportConfiguration> => {
  await executor.query(
    `INSERT INTO recipe_automation_settings (provider, default_import_batch_size, updated_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (provider) DO UPDATE SET
       default_import_batch_size = EXCLUDED.default_import_batch_size,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [PROVIDER, update.defaultBatchSize, adminId],
  );
  for (const target of update.targets) {
    await executor.query(
      `INSERT INTO recipe_import_target_configuration (provider, target, enabled, priority, batch_size, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (provider, target) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         priority = EXCLUDED.priority,
         batch_size = EXCLUDED.batch_size,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [PROVIDER, target.target, target.enabled, target.priority, target.batchSize, adminId],
    );
  }
  return getRecipeImportConfiguration(executor);
};
