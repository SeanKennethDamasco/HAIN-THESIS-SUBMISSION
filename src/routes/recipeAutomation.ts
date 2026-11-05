import { Request, Response, Router } from "express";
import pool from "../db/neon";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { requireRole } from "../middleware/requireRole";
import { verifyToken } from "../middleware/verifyToken";
import { runTheMealDbImport } from "../services/recipeImport";
import { getRecipeImportAutomation, setRecipeImportAutomation } from "../services/recipeAutomationSettings";
import { hasValidRecipeAutomationCronAuthorization } from "../services/recipeAutomationCronAuth";
import {
  getRecipeImportConfiguration,
  isRecipeImportTarget,
  setRecipeImportConfiguration,
  validateRecipeImportConfigurationUpdate,
} from "../services/recipeImportConfiguration";

const router = Router();
const recipeReaders = requireRole(["super_admin", "admin"]);
const superAdminOnly = requireRole(["super_admin"]);

const numberValue = (value: unknown) => Number(value || 0);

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
      res.status(202).json({ skipped: true, reason: result.reason, target: result.target ?? null });
      return;
    }

    res.status(201).json({ result });
  } catch (error) {
    console.error("Scheduled TheMealDB import failed:", error);
    res.status(502).json({ message: error instanceof Error ? error.message : "Scheduled recipe import failed." });
  }
});

router.get("/", verifyToken, recipeReaders, async (req: Request, res: Response) => {
  try {
    const [automation, configuration, totals, latestRun, events, sync] = await Promise.all([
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
    ]);

    const totalsRow = totals.rows[0] || {};
    const syncRow = sync.rows[0] || {};
    res.json({
      automation: { ...automation, canManage: (req as any).user?.role === "super_admin" },
      targetConfiguration: configuration,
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

router.patch("/configuration", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    const update = validateRecipeImportConfigurationUpdate(req.body);
    const adminId = Number((req as any).user?.id) || null;
    await client.query("BEGIN");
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
    const message = error instanceof Error ? error.message : "Unable to update recipe import configuration.";
    const status = /must |Unknown |Configuration payload|targets /.test(message) ? 400 : 503;
    if (status === 503) console.error("Recipe import configuration update failed:", error);
    res.status(status).json({ message });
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
    res.status(400).json({ message: "target must be breakfast, vegetarian, vegan, or filipino." });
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
      const message = result.reason === "no_active_policy"
        ? "No active desired recipe policy is configured; imports remain disabled."
        : "The requested import target is disabled or no targets are enabled.";
      res.status(409).json({ skipped: true, reason: result.reason, target: result.target || null, message });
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
    res.status(502).json({ message: error instanceof Error ? error.message : "Recipe import failed." });
  }
});

export default router;
