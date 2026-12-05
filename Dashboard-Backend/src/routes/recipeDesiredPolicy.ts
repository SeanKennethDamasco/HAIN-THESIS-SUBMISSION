import { Request, Response, Router } from "express";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getTheMealDbProvider } from "../services/theMealDbProvider";
import { PolicyValidationError, previewProviderDiscovery, validateDesiredRecipePolicy } from "../services/recipeDesiredPolicy";
import { PolicyConflictError, activateDesiredPolicy, readDesiredPolicies, saveDesiredPolicyDraft } from "../services/recipeDesiredPolicyStore";

const router = Router();
const readers = requireRole(["admin", "super_admin"]);
const managers = requireRole(["super_admin"]);
const adminId = (req: Request) => Number((req as any).user?.id);
const handleError = (error: unknown, res: Response) => {
  if (error instanceof PolicyValidationError) return res.status(400).json({ message: error.message });
  if (error instanceof PolicyConflictError) return res.status(409).json({ message: error.message });
  if ((error as { code?: string })?.code === "42P01") return res.status(503).json({ message: "Desired policy storage is unavailable until migration 025 is applied." });
  console.error("Desired recipe policy request failed:", error);
  return res.status(503).json({ message: "Desired recipe policy is unavailable." });
};

router.get("/", verifyToken, readers, async (_req, res) => {
  try { res.json(await readDesiredPolicies()); } catch (error) { handleError(error, res); }
});

router.put("/draft", verifyToken, managers, async (req, res) => {
  try {
    const criteria = validateDesiredRecipePolicy(req.body?.criteria);
    const expected = req.body?.expectedDraftVersion;
    if (expected !== null && (!Number.isSafeInteger(expected) || expected < 1)) throw new PolicyValidationError("expectedDraftVersion must be null or a positive integer.");
    if (expected === undefined) throw new PolicyValidationError("expectedDraftVersion is required.");
    res.json({ draft: await saveDesiredPolicyDraft(criteria, adminId(req), req, expected) });
  } catch (error) { handleError(error, res); }
});

router.post("/activate", verifyToken, managers, async (req, res) => {
  try {
    const { policyId, version } = req.body ?? {};
    if (typeof policyId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(policyId) || !Number.isSafeInteger(version) || version < 1) {
      throw new PolicyValidationError("A draft policyId and version are required.");
    }
    res.json({ active: await activateDesiredPolicy(policyId, version, adminId(req), req) });
  } catch (error) { handleError(error, res); }
});

// Does not require migration 025 and never starts an import. The catalog is authoritative.
router.post("/preview", verifyToken, readers, async (req, res) => {
  try {
    const criteria = validateDesiredRecipePolicy(req.body?.criteria);
    const provider = getTheMealDbProvider();
    res.json({ preview: previewProviderDiscovery(criteria, await provider.listTargets()), catalogGeneratedAt: provider.catalogGeneratedAt?.() ?? null });
  } catch (error) {
    if (error instanceof PolicyValidationError) return handleError(error, res);
    console.error("Desired policy discovery preview failed:", error instanceof Error ? error.message : error);
    res.status(502).json({ message: "TheMealDB target catalog is unavailable. Retry the preview later." });
  }
});

export default router;
