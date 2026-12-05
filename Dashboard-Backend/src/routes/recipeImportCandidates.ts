import { Request, Response, Router } from "express";
import { getAuditRequestDetails } from "../audit/logAdminAction";
import { requireRole } from "../middleware/requireRole";
import { verifyToken } from "../middleware/verifyToken";
import { desiredPolicyVocabulary } from "../services/recipeDesiredPolicy";
import { CandidatePromotionBlocked } from "../services/recipeImportCandidateGate";
import { promoteRecipeImportCandidateById } from "../services/recipeImportCandidatePromotion";
import { CandidateReviewError, correctRecipeImportCandidate, rejectRecipeImportCandidate, withCandidateTransaction } from "../services/recipeImportCandidateReview";
import { reconcileRecipeCandidateInstructionsById } from "../services/recipeCandidateInstructionReconciliation";
import { getRecipeImportCandidate, getRecipeImportCandidateHistory, isCandidateId, listRecipeImportCandidates } from "../services/recipeImportCandidateStore";

const router = Router();
const readers = requireRole(["super_admin", "admin"]);
const promoters = requireRole(["super_admin"]);
const statuses = new Set(["matched", "rejected", "review_required", "promoted", "duplicate", "dismissed"]);
const actor = (req: Request) => ({ id: Number((req as any).user?.id), role: String((req as any).user?.role ?? "") });
const unavailable = (error: unknown, res: Response) => {
  console.error("Import candidate review read failed:", error);
  res.status(503).json({ message: "Import candidate review is unavailable." });
};
const handleDecisionError = (error: unknown, res: Response) => {
  if (error instanceof CandidateReviewError) return res.status(error.status).json({ message: error.message });
  if (error instanceof CandidatePromotionBlocked) return res.status(422).json({ message: error.message });
  if ((error as { code?: string })?.code === "55P03") return res.status(409).json({ message: "Another import or review is in progress. Retry shortly." });
  console.error("Import candidate decision failed:", error);
  return res.status(500).json({ message: "The candidate decision could not be saved. No changes were applied." });
};
const candidateParam = (req: Request, res: Response) => {
  const id = req.params.candidateId;
  if (!isCandidateId(id)) { res.status(400).json({ message: "Invalid candidate ID." }); return null; }
  return id;
};

router.get("/", verifyToken, readers, async (req: Request, res: Response) => {
  const status = req.query.status === undefined ? null : req.query.status;
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (status !== null && (typeof status !== "string" || !statuses.has(status))) return res.status(400).json({ message: "Invalid candidate status." });
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 1_000_000) return res.status(400).json({ message: "Invalid pagination values." });
  try { return res.json(await listRecipeImportCandidates(status, limit, offset)); }
  catch (error) { return unavailable(error, res); }
});

router.get("/:candidateId", verifyToken, readers, async (req: Request, res: Response) => {
  const id = candidateParam(req, res);
  if (!id) return;
  try {
    const [candidate, history] = await Promise.all([getRecipeImportCandidate(id), getRecipeImportCandidateHistory(id)]);
    if (!candidate) return res.status(404).json({ message: "Candidate not found." });
    const promotable = candidate.status === "matched" && candidate.evaluation_result === "MATCH" && candidate.policy_current === true;
    return res.json({ candidate, history, promotable, vocabulary: desiredPolicyVocabulary() });
  } catch (error) { return unavailable(error, res); }
});

// Explicit, revision-scoped repair of stored provider normalization. It never
// inserts or promotes official recipes; only System Administrators may invoke it.
router.post("/reconcile-instructions", verifyToken, promoters, async (req: Request, res: Response) => {
  try {
    return res.json(await reconcileRecipeCandidateInstructionsById(
      req.body?.candidates, actor(req), getAuditRequestDetails(req),
    ));
  } catch (error) { handleDecisionError(error, res); }
});

router.post("/:candidateId/corrections", verifyToken, readers, async (req: Request, res: Response) => {
  const id = candidateParam(req, res);
  if (!id) return;
  try {
    res.json(await withCandidateTransaction((client) => correctRecipeImportCandidate(client, id,
      { revision: req.body?.revision, corrections: req.body?.corrections, note: req.body?.note }, actor(req), getAuditRequestDetails(req))));
  } catch (error) { handleDecisionError(error, res); }
});

router.post("/:candidateId/reject", verifyToken, readers, async (req: Request, res: Response) => {
  const id = candidateParam(req, res);
  if (!id) return;
  try {
    res.json(await withCandidateTransaction((client) => rejectRecipeImportCandidate(client, id,
      { revision: req.body?.revision, reason: req.body?.reason }, actor(req), getAuditRequestDetails(req))));
  } catch (error) { handleDecisionError(error, res); }
});

// Final approval: System Administrator only, through the official import path.
router.post("/:candidateId/promote", verifyToken, promoters, async (req: Request, res: Response) => {
  const id = candidateParam(req, res);
  if (!id) return;
  try { res.json(await promoteRecipeImportCandidateById(id, actor(req), req.body?.revision, getAuditRequestDetails(req))); }
  catch (error) { handleDecisionError(error, res); }
});

export default router;
