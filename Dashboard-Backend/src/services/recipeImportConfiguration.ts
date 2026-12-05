import { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import { RECIPE_IMPORT_TARGETS } from "./recipeImportTargets";
import {
  isSelectableTargetKey,
  parseTargetKey,
  toCanonicalTargetKey,
  validateTargetAgainstCatalog,
  type ProviderTarget,
} from "./recipeProvider";

const PROVIDER = "themealdb";
const PRIORITIES = [10, 20, 30, 40];
/** Configured targets are kept (disabled, not deleted) so cursors and history survive. */
export const MAX_CONFIGURED_TARGETS = 40;
/** Rotation fairness and TheMealDB load both stay bounded. */
export const MAX_ENABLED_TARGETS = 20;

type Queryable = Pool | PoolClient;

export const configuredImportBatchSize = () => {
  const parsed = Number.parseInt(process.env.RECIPE_IMPORT_BATCH_SIZE || "5", 10);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(parsed, 25)) : 5;
};

export type RecipeImportTargetConfiguration = {
  /** Stored key: one of the four legacy aliases or a namespaced key (migration 024). */
  target: string;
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

/** A validation problem the admin can fix; routes answer 400. */
export class ImportConfigurationError extends Error {}
/** The provider catalog could not be read to validate new targets; routes answer 502. */
export class CatalogUnavailableError extends Error {}

const defaultTargets = (): RecipeImportTargetConfiguration[] =>
  RECIPE_IMPORT_TARGETS.map((target, index) => ({
    target,
    enabled: true,
    priority: PRIORITIES[index],
    batchSize: null,
  }));

/** True for a legacy alias or a well-formed category/area key. Ingredient keys are not selectable yet. */
export const isRecipeImportTarget = (value: unknown): value is string => isSelectableTargetKey(value);

const isBatchSize = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 25;

const fail = (message: string): never => {
  throw new ImportConfigurationError(message);
};

/** Shape checks that need no database or provider access. */
export const validateRecipeImportConfigurationUpdate = (value: unknown): RecipeImportConfigurationUpdate => {
  if (!value || typeof value !== "object") fail("Configuration payload must be an object.");
  const payload = value as Record<string, unknown>;
  if (!isBatchSize(payload.defaultBatchSize)) fail("defaultBatchSize must be an integer between 1 and 25.");
  if (!Array.isArray(payload.targets) || payload.targets.length === 0) fail("targets must be a non-empty list.");
  const entries = payload.targets as unknown[];
  if (entries.length > MAX_CONFIGURED_TARGETS) fail(`targets must not exceed ${MAX_CONFIGURED_TARGETS} entries.`);

  const targets = entries.map((entry): RecipeImportTargetConfiguration => {
    if (!entry || typeof entry !== "object") fail("Each target configuration must be an object.");
    const target = entry as Record<string, unknown>;
    const parsed = parseTargetKey(target.target);
    if (!parsed) fail(`Unknown import target: ${JSON.stringify(target.target)} is not a valid target key.`);
    if (!isSelectableTargetKey(target.target)) fail(`${String(target.target)} must be a category or area target.`);
    if (typeof target.enabled !== "boolean") fail(`${target.target}.enabled must be a boolean.`);
    if (!Number.isInteger(target.priority) || (target.priority as number) < 1 || (target.priority as number) > 100) {
      fail(`${target.target}.priority must be an integer between 1 and 100.`);
    }
    if (target.batchSize !== null && !isBatchSize(target.batchSize)) {
      fail(`${target.target}.batchSize must be null or an integer between 1 and 25.`);
    }
    return { target: target.target as string, enabled: target.enabled as boolean, priority: target.priority as number, batchSize: target.batchSize as number | null };
  });

  // "breakfast" and "category:Breakfast" are the same target.
  if (new Set(targets.map((target) => toCanonicalTargetKey(target.target))).size !== targets.length) {
    fail("Each import target may appear only once.");
  }
  if (new Set(targets.map((target) => target.priority)).size !== targets.length) {
    fail("Each import target must have a unique priority.");
  }
  if (targets.filter((target) => target.enabled).length > MAX_ENABLED_TARGETS) {
    fail(`targets must not have more than ${MAX_ENABLED_TARGETS} enabled at once.`);
  }
  return { defaultBatchSize: payload.defaultBatchSize as number, targets };
};

/**
 * Checks that need current state: existing targets cannot be dropped (disable them
 * instead), and every newly added target must exist in the provider catalog with
 * candidates. Existing targets are not re-validated against the catalog.
 */
export const validateConfigurationAgainstState = async (
  update: RecipeImportConfigurationUpdate,
  existingTargets: Pick<RecipeImportTargetConfiguration, "target">[],
  loadCatalog: () => Promise<ProviderTarget[]>,
) => {
  const submitted = new Set(update.targets.map((target) => toCanonicalTargetKey(target.target)));
  const existingCanonical = new Map(existingTargets.map((target) => [toCanonicalTargetKey(target.target), target.target]));
  const removed = [...existingCanonical.entries()].filter(([canonical]) => !submitted.has(canonical)).map(([, stored]) => stored);
  if (removed.length) fail(`Configured targets cannot be removed; disable them instead: ${removed.join(", ")}.`);

  // Keep the stored spelling of existing targets so their cursor state still matches.
  for (const target of update.targets) {
    const stored = existingCanonical.get(toCanonicalTargetKey(target.target));
    if (stored) target.target = stored;
  }

  const added = update.targets.filter((target) => !existingCanonical.has(toCanonicalTargetKey(target.target)));
  if (!added.length) return update;
  let catalog: ProviderTarget[];
  try {
    catalog = await loadCatalog();
  } catch {
    throw new CatalogUnavailableError("The recipe provider catalog is unavailable, so new targets cannot be validated. Try again later.");
  }
  for (const target of added) {
    const result = validateTargetAgainstCatalog(target.target, catalog);
    if (!result.ok) {
      const reason = {
        malformed: "is not a valid target key",
        kind_not_selectable: "is not a selectable target type",
        unknown_target: "is not offered by the provider",
        empty_target: "has no recipes at the provider",
      }[result.reason];
      fail(`${target.target} ${reason}.`);
    } else {
      target.target = result.target.key; // store the canonical namespaced key
    }
  }
  return update;
};

export const enabledTargetsByPriority = (targets: RecipeImportTargetConfiguration[]) =>
  targets.filter((target) => target.enabled).sort((a, b) => a.priority - b.priority || a.target.localeCompare(b.target));

export const batchSizeForTarget = (target: RecipeImportTargetConfiguration, defaultBatchSize: number) =>
  target.batchSize ?? defaultBatchSize;

export const selectConfiguredTarget = (
  targets: RecipeImportTargetConfiguration[],
  nextTargetIndex: number,
  requestedTarget?: string,
) => {
  const enabled = enabledTargetsByPriority(targets);
  if (requestedTarget) {
    const requested = toCanonicalTargetKey(requestedTarget);
    return { target: enabled.find((entry) => toCanonicalTargetKey(entry.target) === requested) || null, index: null, enabled };
  }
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
      executor.query<{ target: string; enabled: boolean; priority: number; batch_size: number | null }>(
        `SELECT target, enabled, priority, batch_size
           FROM recipe_import_target_configuration
          WHERE provider = $1
          ORDER BY priority, target`, [PROVIDER],
      ),
    ]);
    const override = settings.rows[0]?.default_import_batch_size ?? null;
    const targets = targetRows.rows.length > 0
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
