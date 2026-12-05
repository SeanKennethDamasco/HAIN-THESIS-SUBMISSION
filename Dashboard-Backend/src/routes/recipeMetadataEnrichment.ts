import { Request, Response, Router } from "express";
import { requireRole } from "../middleware/requireRole";
import { verifyToken } from "../middleware/verifyToken";
import {
  ActiveMetadataEnrichmentRunError,
  createRecipeMetadataEnrichmentRun,
  getRecipeMetadataEnrichmentRun,
  listRecipeMetadataEnrichmentRuns,
  parseMetadataEnrichmentBatchSize,
  parseMetadataEnrichmentMaxRecipes,
  startRecipeMetadataEnrichmentWorker,
} from "../services/recipeMetadataEnrichmentBatch";

const router = Router();
const recipeManagementAccess = requireRole(["super_admin", "admin"]);
const superAdminOnly = requireRole(["super_admin"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const parsePageValue = (value: unknown, fallback: number, maximum: number) => {
  if (value === undefined) return fallback;
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maximum) return null;
  return parsed;
};

router.post("/runs", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const body = req.body ?? {};
  if (typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some((key) => !["batchSize", "maxRecipes"].includes(key))) {
    return res.status(400).json({ message: "Only maxRecipes and optional batchSize fields are supported." });
  }
  let batchSize: number;
  let maxRecipes: number;
  try {
    maxRecipes = parseMetadataEnrichmentMaxRecipes(body.maxRecipes);
    batchSize = parseMetadataEnrichmentBatchSize(body.batchSize);
  }
  catch (error) { return res.status(400).json({ message: (error as Error).message }); }

  try {
    const run = await createRecipeMetadataEnrichmentRun(Number((req as any).user.id), batchSize, maxRecipes);
    let responseStatus = run.status;
    if (run.status === "queued") {
      const worker = await startRecipeMetadataEnrichmentWorker(run.run_id);
      if (worker.kind === "busy") {
        return res.status(202).json({ runId: run.run_id, status: "queued", maxRecipes: Number(run.max_recipes), batchSize, totalCount: run.total_count, message: "The batch is queued and can be resumed when the worker is available." });
      }
      responseStatus = "running";
    }
    return res.status(202).json({ runId: run.run_id, status: responseStatus, maxRecipes: Number(run.max_recipes), batchSize, totalCount: run.total_count });
  } catch (error) {
    if (error instanceof ActiveMetadataEnrichmentRunError || (error as { code?: string })?.code === "23505") {
      return res.status(409).json({ message: "A metadata enrichment run is already active." });
    }
    console.error("Unable to start recipe metadata enrichment batch.", error);
    return res.status(500).json({ message: "Unable to start the metadata enrichment batch." });
  }
});

router.get("/runs", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const limit = parsePageValue(req.query.limit, 20, 50);
  const offset = parsePageValue(req.query.offset, 0, 1_000_000);
  if (limit === null || limit < 1 || offset === null) return res.status(400).json({ message: "Invalid pagination values." });
  try {
    return res.json(await listRecipeMetadataEnrichmentRuns(limit, offset));
  } catch (error) {
    console.error("Unable to list recipe metadata enrichment runs.", error);
    return res.status(503).json({ message: "Metadata enrichment run history is unavailable." });
  }
});

router.get("/runs/:runId", verifyToken, recipeManagementAccess, async (req: Request, res: Response) => {
  const runId = req.params.runId as string;
  if (!uuidPattern.test(runId)) return res.status(400).json({ message: "Invalid runId." });
  const limit = parsePageValue(req.query.limit, 50, 100);
  const offset = parsePageValue(req.query.offset, 0, 1_000_000);
  if (limit === null || limit < 1 || offset === null) return res.status(400).json({ message: "Invalid pagination values." });
  try {
    const run = await getRecipeMetadataEnrichmentRun(runId, limit, offset);
    if (!run) return res.status(404).json({ message: "Metadata enrichment run not found." });
    return res.json({ run });
  } catch (error) {
    console.error("Unable to load recipe metadata enrichment progress.", error);
    return res.status(503).json({ message: "Metadata enrichment progress is unavailable." });
  }
});

router.post("/runs/:runId/resume", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const runId = req.params.runId as string;
  if (!uuidPattern.test(runId)) return res.status(400).json({ message: "Invalid runId." });
  if (req.body && Object.keys(req.body).length) return res.status(400).json({ message: "Resume does not accept a request body." });
  try {
    const result = await startRecipeMetadataEnrichmentWorker(runId, true);
    if (result.kind === "busy") return res.status(409).json({ message: "Another metadata enrichment worker is active." });
    if (result.kind === "not_found") return res.status(404).json({ message: "Metadata enrichment run not found." });
    if (result.kind === "conflict") return res.status(409).json({ message: `Run cannot be resumed while it is ${result.status}.` });
    return res.status(202).json({ runId, status: "running", message: "Metadata enrichment resumed." });
  } catch (error) {
    console.error("Unable to resume recipe metadata enrichment batch.", error);
    return res.status(500).json({ message: "Unable to resume the metadata enrichment batch." });
  }
});

export default router;
