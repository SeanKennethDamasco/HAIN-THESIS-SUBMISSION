import { Request, Response, Router } from "express";
import pool from "../db/neon";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { requireRole } from "../middleware/requireRole";
import { verifyToken } from "../middleware/verifyToken";
import { runTheMealDbImport } from "../services/recipeImport";
import { getRecipeImportAutomation, setRecipeImportAutomation } from "../services/recipeAutomationSettings";
import { hasValidRecipeAutomationCronAuthorization } from "../services/recipeAutomationCronAuth";
import {
  CatalogUnavailableError,
  ImportConfigurationError,
  getRecipeImportConfiguration,
  isRecipeImportTarget,
  setRecipeImportConfiguration,
  validateConfigurationAgainstState,
  validateRecipeImportConfigurationUpdate,
} from "../services/recipeImportConfiguration";
import { buildDiscoveryPreview, DiscoveryPreviewError } from "../services/recipeDiscoveryPreview";
import { buildTargetCatalogResponse } from "../services/recipeTargetCatalog";
import { getTheMealDbProvider } from "../services/theMealDbProvider";

const router = Router();
const recipeReaders = requireRole(["super_admin", "admin"]);
const superAdminOnly = requireRole(["super_admin"]);

const numberValue = (value: unknown) => Number(value || 0);

/** Provider failures keep their message. Database errors carry a code and are never shown to clients. */
export const describeImportFailure = (error: unknown) => {
  const code = (error as { code?: unknown })?.code;
  if (code === "42P01" || code === "42703") return { status: 503, message: "Candidate staging is unavailable until the recipe candidate migration is applied. Nothing was imported." };
  if (typeof code === "string") return { status: 503, message: "The import could not reach the database. Check the import history before retrying." };
  return { status: 502, message: error instanceof Error ? error.message : "Recipe import failed." };
};

/**
 * External scheduler entrypoint. This deliberately does not use admin JWT
 * authentication: GitHub Actions has a dedicated secret with no dashboard
 * privileges. The importer retains its PostgreSQL advisory lock, so a manual
 * run and a scheduler invocation cannot run two imports concurrently.
 */
router.post("/scheduled-import", async (req: Request, res: Response) => {
  if (!hasValidRecipeAutomationCronAuthorization(req.header("authorization"))) {
    res.status(401).json({ message: "Invalid recipe automation scheduler credential." });
    return;
  }

  try {
    const automation = await getRecipeImportAutomation();
    if (!automation.enabled) {
      res.status(202).json({ skipped: true, reason: "Automatic recipe ingestion is disabled." });
      return;
    }

    const result = await runTheMealDbImport("scheduled");
    if (!result) {
      res.status(409).json({ message: "A recipe import is already running." });
      return;
    }
    if ("exhausted" in result) {
      res.status(202).json({
        skipped: true,
        reason: result.reason,
        message: result.message,
        result,
      });
      return;
    }
    if ("reason" in result) {
      res.status(202).json({ skipped: true, reason: result.reason === "no_active_policy" ? "No desired recipe policy is active." : "No import categories are enabled." });
      return;
    }

    res.status(201).json({ result });
  } catch (error) {
    console.error("Scheduled TheMealDB import failed:", error);
    const failure = describeImportFailure(error);
    res.status(failure.status).json({ message: failure.message });
  }
});

router.get("/", verifyToken, recipeReaders, async (req: Request, res: Response) => {
  try {
    const [automation, configuration, totals, latestRun, events, sync, targetStatus] = await Promise.all([
      getRecipeImportAutomation(),
      getRecipeImportConfiguration(),
      pool.query(`SELECT COUNT(*)::int AS total_recipes,
                         COUNT(s.recipe_id)::int AS imported_recipes
                    FROM recipes r LEFT JOIN recipe_import_sources s ON s.recipe_id = r.recipe_id`),
      pool.query(`SELECT import_run_id, provider, trigger_type, import_target, requested_batch_size, fetched_count,
                         imported_count, skipped_count, duplicate_count, failed_count, status,
                         error_message, started_at, completed_at
                    FROM recipe_import_runs
                   ORDER BY started_at DESC LIMIT 1`),
      pool.query(`SELECT e.import_event_id, e.outcome, e.reason, e.created_at, e.external_recipe_id,
                         r.title
                    FROM recipe_import_events e
                    LEFT JOIN recipes r ON r.recipe_id = e.recipe_id
                   ORDER BY e.created_at DESC LIMIT 12`),
      pool.query(`SELECT
                    COUNT(*) FILTER (WHERE completed_generation = generation)::int AS synced,
                    COUNT(*) FILTER (WHERE completed_generation < generation AND last_error IS NULL)::int AS pending,
                    COUNT(*) FILTER (WHERE completed_generation < generation AND last_error IS NOT NULL)::int AS failed,
                    (SELECT COALESCE(json_agg(failed_job), '[]'::json)
                       FROM (
                         SELECT j.recipe_id, j.attempts, j.last_error, j.last_error_at, j.next_attempt_at, r.title,
                                j.generation, j.completed_generation
                           FROM recipe_vector_sync_jobs j
                           LEFT JOIN recipes r ON r.recipe_id = j.recipe_id
                          WHERE j.completed_generation < j.generation AND j.last_error IS NOT NULL
                          ORDER BY j.last_error_at DESC NULLS LAST LIMIT 10
                       ) failed_job) AS failed_jobs
                    FROM recipe_vector_sync_jobs`),
      // Per-target progress for the Import view: cursor, latest run, and lifetime imports.
      pool.query(`SELECT c.target, s.cursor_offset, s.updated_at AS cursor_updated_at,
                         r.status AS last_status, r.started_at AS last_started_at, r.imported_count AS last_imported,
                         (SELECT COUNT(*) FROM recipe_import_events e
                            JOIN recipe_import_runs rr ON rr.import_run_id = e.import_run_id
                           WHERE rr.provider = c.provider AND rr.import_target = c.target AND e.outcome = 'imported')::int AS imported_total
                    FROM recipe_import_target_configuration c
                    LEFT JOIN recipe_import_target_state s ON s.provider = c.provider AND s.target = c.target
                    LEFT JOIN LATERAL (
                      SELECT status, started_at, imported_count FROM recipe_import_runs
                       WHERE provider = c.provider AND import_target = c.target
                       ORDER BY started_at DESC LIMIT 1
                    ) r ON TRUE
                   WHERE c.provider = 'themealdb'
                   ORDER BY c.priority, c.target`),
    ]);

    const totalsRow = totals.rows[0] || {};
    const syncRow = sync.rows[0] || {};
    res.json({
      automation: { ...automation, canManage: (req as any).user?.role === "super_admin" },
      targetConfiguration: configuration,
      targetStatus: targetStatus.rows.map((row) => ({
        target: row.target,
        cursorOffset: row.cursor_offset === null ? null : numberValue(row.cursor_offset),
        cursorUpdatedAt: row.cursor_updated_at,
        lastStatus: row.last_status ?? null,
        lastStartedAt: row.last_started_at ?? null,
        lastImported: row.last_imported === null ? null : numberValue(row.last_imported),
        importedTotal: numberValue(row.imported_total),
      })),
      totals: {
        recipes: numberValue(totalsRow.total_recipes),
        imported: numberValue(totalsRow.imported_recipes),
      },
      lastRun: latestRun.rows[0] || null,
      recentEvents: events.rows,
      vectorSync: {
        synced: numberValue(syncRow.synced),
        pending: numberValue(syncRow.pending),
        failed: numberValue(syncRow.failed),
        failedJobs: syncRow.failed_jobs || [],
      },
    });
  } catch (error) {
    console.error("Recipe automation status failed:", error);
    res.status(503).json({ message: "Recipe automation data is unavailable. Apply the recipe automation migrations first." });
  }
});

router.get("/configuration", verifyToken, recipeReaders, async (_req: Request, res: Response) => {
  try {
    res.json({ configuration: await getRecipeImportConfiguration() });
  } catch (error) {
    console.error("Recipe import configuration read failed:", error);
    res.status(503).json({ message: "Recipe import configuration is unavailable. Apply migration 018 first." });
  }
});

// Read-only list of provider targets for the dashboard target picker. The
// provider builds the catalog with one 36-request scan, caches it for 24 hours,
// and serves the stale copy while it refreshes, so this rarely calls TheMealDB.
router.get("/targets/catalog", verifyToken, recipeReaders, async (_req: Request, res: Response) => {
  const provider = getTheMealDbProvider();
  try {
    const [catalog, configuration] = await Promise.all([provider.listTargets(), getRecipeImportConfiguration()]);
    res.json(buildTargetCatalogResponse(provider, catalog, configuration.targets, provider.catalogGeneratedAt?.() ?? null));
  } catch (error) {
    console.error("Recipe target catalog read failed:", error instanceof Error ? error.message : error);
    res.status(502).json({ message: "The recipe provider catalog is unavailable right now. Try again later." });
  }
});

// Read-only: titles and source links for one catalog target. Nothing is copied or staged.
router.get("/targets/discovery", verifyToken, recipeReaders, async (req: Request, res: Response) => {
  try {
    res.json(await buildDiscoveryPreview(getTheMealDbProvider(), (sql, values) => pool.query(sql, values), req.query.target, req.query.limit));
  } catch (error) {
    if (error instanceof DiscoveryPreviewError) {
      res.status(400).json({ message: error.message });
      return;
    }
    console.error("Recipe discovery preview failed:", error instanceof Error ? error.message : error);
    res.status(502).json({ message: "The recipe provider preview is unavailable right now. Try again later." });
  }
});

router.get("/runs", verifyToken, recipeReaders, async (req: Request, res: Response) => {
  const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 1_000_000) {
    res.status(400).json({ message: "Invalid pagination values." });
    return;
  }
  try {
    const [runs, count] = await Promise.all([
      pool.query(`SELECT import_run_id, provider, trigger_type, import_target, requested_batch_size, fetched_count,
                         imported_count, skipped_count, duplicate_count, failed_count, status,
                         error_message, started_at, completed_at
                    FROM recipe_import_runs
                   ORDER BY started_at DESC, import_run_id DESC LIMIT $1 OFFSET $2`, [limit, offset]),
      pool.query(`SELECT COUNT(*)::int AS total FROM recipe_import_runs`),
    ]);
    res.json({ runs: runs.rows, pagination: { limit, offset, total: count.rows[0]?.total ?? 0 } });
  } catch (error) {
    console.error("Recipe import history read failed:", error);
    res.status(503).json({ message: "Import history is unavailable right now." });
  }
});

router.patch("/configuration", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const update = validateRecipeImportConfigurationUpdate(req.body);
    const adminId = Number((req as any).user?.id) || null;
    await client.query("BEGIN");
    const existing = await getRecipeImportConfiguration(client);
    await validateConfigurationAgainstState(update, existing.targets, () => getTheMealDbProvider().listTargets());
    const configuration = await setRecipeImportConfiguration(update, adminId, client);
    await logAdminAction({
      adminId,
      module: "recipes",
      action: "update_recipe_import_target_configuration",
      description: "Updated TheMealDB import target configuration.",
      entityType: "recipe_automation",
      entityId: "themealdb",
      metadata: configuration,
      ...getAuditRequestDetails(req),
    }, client);
    await client.query("COMMIT");
    res.json({ configuration });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error instanceof ImportConfigurationError) {
      res.status(400).json({ message: error.message });
    } else if (error instanceof CatalogUnavailableError) {
      res.status(502).json({ message: error.message });
    } else {
      console.error("Recipe import configuration update failed:", error);
      res.status(503).json({ message: "Unable to update recipe import configuration." });
    }
  } finally {
    client.release();
  }
});

router.patch("/settings", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== "boolean") {
    res.status(400).json({ message: "enabled must be a boolean." });
    return;
  }
  try {
    const adminId = Number((req as any).user?.id) || null;
    const automation = await setRecipeImportAutomation(req.body.enabled, adminId);
    await logAdminAction({
      adminId,
      module: "recipes",
      action: "update_recipe_import_automation",
      description: `Scheduled TheMealDB imports ${automation.enabled ? "enabled" : "disabled"}.`,
      entityType: "recipe_automation",
      entityId: "themealdb",
      metadata: automation,
      ...getAuditRequestDetails(req),
    });
    res.json({ automation });
  } catch (error) {
    console.error("Recipe automation setting update failed:", error);
    res.status(503).json({ message: "Unable to update recipe automation settings." });
  }
});

router.post("/import", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const requestedTarget = req.body?.target;
  if (requestedTarget !== undefined && !isRecipeImportTarget(requestedTarget)) {
    res.status(400).json({ message: "target must be a configured category or area import target." });
    return;
  }
  try {
    const result = await runTheMealDbImport("manual", requestedTarget);
    if (!result) {
      res.status(409).json({ message: "A recipe import is already running." });
      return;
    }
    if ("exhausted" in result) {
      const adminId = Number((req as any).user?.id) || null;
      await logAdminAction({
        adminId,
        module: "recipes",
        action: "run_recipe_import",
        description: "Ran a manual TheMealDB import with no remaining candidates.",
        entityType: "recipe_import_run",
        entityId: result.runId,
        metadata: { ...result },
        ...getAuditRequestDetails(req),
      });
      res.status(409).json({
        skipped: true,
        reason: result.reason,
        message: result.message,
        result,
      });
      return;
    }
    if ("reason" in result) {
      res.status(409).json({ skipped: true, reason: result.reason, target: result.target || null,
        message: result.reason === "no_active_policy"
          ? "Activate a desired recipe policy before importing. New recipes must enter candidate review."
          : "The requested import category is disabled or no categories are enabled." });
      return;
    }
    const adminId = Number((req as any).user?.id) || null;
    await logAdminAction({
      adminId,
      module: "recipes",
      action: "run_recipe_import",
      description: "Ran a manual TheMealDB recipe import.",
      entityType: "recipe_import_run",
      entityId: result.runId,
      metadata: { ...result },
      ...getAuditRequestDetails(req),
    });
    res.status(201).json({ result });
  } catch (error) {
    console.error("Manual TheMealDB import failed:", error);
    const failure = describeImportFailure(error);
    res.status(failure.status).json({ message: failure.message });
  }
});

export default router;
