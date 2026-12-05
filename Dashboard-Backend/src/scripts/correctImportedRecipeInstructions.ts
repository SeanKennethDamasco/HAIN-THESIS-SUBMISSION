import crypto from "crypto";
import dotenv from "dotenv";
import { PoolClient } from "pg";
import { logAdminAction } from "../audit/logAdminAction";
import pool from "../db/neon";
import { normalizeInstructions } from "../services/theMealDbNormalizer";

dotenv.config();

const PROVIDER = "themealdb";
const BASE_URL = (process.env.THEMEALDB_BASE_URL || "https://www.themealdb.com/api/json/v1/1").replace(/\/+$/, "");
const APPLY = process.argv.includes("--apply-confirmed");

type Target = {
  recipeId: string;
  externalId: string;
  beforeHash: string;
};

// Confirmed standalone STEP-label cases from the read-only 2026-10-13 audit.
// The 14 line-wrap candidates are deliberately excluded pending separate review.
const CONFIRMED_TARGETS: Target[] = [
  { recipeId: "86eeb871-d156-4543-9cfd-81a6aeb72b22", externalId: "53107", beforeHash: "6ad23756041e33e82e4337d71f1618736e394cc1940add81bf7be40fbe1bd6ad" },
  { recipeId: "6d9cf501-6143-4b06-b43a-5a3a6218cdfa", externalId: "53150", beforeHash: "d05c52990cf2ef3a828e87cbae7fd849f368a99af67f7318e92653cc4e290e27" },
  { recipeId: "4ddf0ad7-c9de-457a-9d09-4fd8aee0c9fd", externalId: "53158", beforeHash: "badcf39fd42379f850c66a424b0033670f6b54570b856e432978f93a4619ca41" },
  { recipeId: "004ea339-8641-4d5c-898c-3b6ea09ad566", externalId: "53169", beforeHash: "7da04dda9dad0e6cfaf5da9563702562c24b5f412ec4a2bffd70b6c95023adb0" },
  { recipeId: "90f785cf-94f7-41d4-a312-a9819ed90f28", externalId: "53250", beforeHash: "b99318fe4cc47571d31ab4bc76ce27c3775872d56018ec5dce51f77bb46372e0" },
  { recipeId: "a7cf2b65-de28-442e-9654-2a87e1577621", externalId: "53262", beforeHash: "6547157ca04eb916f1bca2ba91af27812512a70b537a8a60b9b200992d4129f6" },
  { recipeId: "b15f4754-9854-40ca-8884-d48b394dbda3", externalId: "53267", beforeHash: "4c15f8e272e1796066786329b45409c4a6b45f39e059b7cbeed6492aebfdad80" },
  { recipeId: "db56ef32-6daa-44f4-893c-ee3616e186e5", externalId: "53278", beforeHash: "3c24d3ef188255afc2cd0b4fec5abaf5ba2611972704d107cefac0981d74f77f" },
  { recipeId: "f8c2b5a4-9b69-44fd-a037-f8f93812ad10", externalId: "53305", beforeHash: "f5a28ea95baf767629de482d1ee003f916811dfae31a6fe560e810e4170e87f3" },
  { recipeId: "3cca986f-6923-4415-ad69-6e60b5190ca4", externalId: "53307", beforeHash: "eaf8fafbf1fefa3c7ec4cee65e430815933166026a717f7bd63049eeba7ebc35" },
  { recipeId: "54c86f7a-1463-4667-823d-07bd94474b77", externalId: "53313", beforeHash: "add65de43c706176e0f81045cff1f304bbccd59978a08aa9a4d157bc348e3d31" },
  { recipeId: "1f9c5ebd-9180-4c8e-97d8-924e884fd2b3", externalId: "53483", beforeHash: "375d946f4966675f5a37f3d04b21ced6cb78586375006b3a8f004643ea92825a" },
];

const hashInstructions = (instructions: string[]) =>
  crypto.createHash("sha256").update(JSON.stringify(instructions)).digest("hex");

const fetchCorrectedInstructions = async (externalId: string) => {
  const response = await fetch(`${BASE_URL}/lookup.php?i=${encodeURIComponent(externalId)}`);
  if (!response.ok) throw new Error(`TheMealDB lookup for ${externalId} returned HTTP ${response.status}.`);
  const body = await response.json() as { meals?: Array<{ idMeal?: unknown; strInstructions?: unknown }> | null };
  const meal = body.meals?.[0];
  if (!meal || String(meal.idMeal || "") !== externalId) throw new Error(`TheMealDB returned an unexpected recipe for ${externalId}.`);
  const instructions = normalizeInstructions(meal.strInstructions);
  if (instructions.length < 2) throw new Error(`TheMealDB ${externalId} no longer has at least two valid instruction steps.`);
  return instructions;
};

const loadTarget = async (executor: PoolClient, target: Target, lock = false) => {
  const result = await executor.query<{ title: string; instructions: string[] }>(
    `SELECT r.title, r.instructions
       FROM recipes r
       JOIN recipe_import_sources s ON s.recipe_id = r.recipe_id
      WHERE r.recipe_id = $1
        AND s.provider = $2
        AND s.external_recipe_id = $3
        AND r.source = 'official'
        AND LOWER(COALESCE(r.status, 'approved')) = 'approved'
        AND (to_jsonb(r) ->> 'archived_at') IS NULL
      ${lock ? "FOR UPDATE OF r" : ""}`,
    [target.recipeId, PROVIDER, target.externalId],
  );
  if (result.rowCount !== 1) throw new Error(`Target ${target.externalId} is no longer the expected eligible imported official recipe.`);
  const current = Array.isArray(result.rows[0].instructions) ? result.rows[0].instructions : [];
  if (hashInstructions(current) !== target.beforeHash) {
    throw new Error(`Target ${target.externalId} instructions changed since the reviewed report; refusing to overwrite.`);
  }
  return { title: result.rows[0].title, current };
};

const dryRun = async () => {
  const client = await pool.connect();
  try {
    const report = [];
    for (const target of CONFIRMED_TARGETS) {
      const [stored, corrected] = await Promise.all([
        loadTarget(client, target),
        fetchCorrectedInstructions(target.externalId),
      ]);
      report.push({ recipeId: target.recipeId, externalId: target.externalId, title: stored.title, before: stored.current, after: corrected });
    }
    console.log(JSON.stringify({ mode: "dry-run", scope: "12 confirmed step-label cases", report }, null, 2));
  } finally {
    client.release();
  }
};

const applyConfirmed = async () => {
  const adminId = Number(process.env.RECIPE_INSTRUCTION_CORRECTION_ADMIN_ID);
  if (!Number.isInteger(adminId) || adminId <= 0) {
    throw new Error("Set RECIPE_INSTRUCTION_CORRECTION_ADMIN_ID to the authorized super-admin ID before applying corrections.");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const target of CONFIRMED_TARGETS) {
      const stored = await loadTarget(client, target, true);
      const corrected = await fetchCorrectedInstructions(target.externalId);
      if (JSON.stringify(stored.current) === JSON.stringify(corrected)) continue;

      await client.query("UPDATE recipes SET instructions = $1::text[] WHERE recipe_id = $2", [corrected, target.recipeId]);
      // The audit metadata is the per-recipe rollback backup and is committed atomically with the update.
      await logAdminAction({
        adminId,
        module: "recipes",
        action: "correct_imported_recipe_instructions",
        description: `Corrected TheMealDB instruction formatting for ${stored.title}.`,
        entityType: "recipe",
        entityId: target.recipeId,
        metadata: {
          provider: PROVIDER,
          external_recipe_id: target.externalId,
          before_instructions: stored.current,
          after_instructions: corrected,
          before_hash: target.beforeHash,
          after_hash: hashInstructions(corrected),
          correction_scope: "confirmed_step_labels",
        },
        method: "SCRIPT",
        route: "recipe-instruction-correction",
      }, client);
    }
    await client.query("COMMIT");
    console.log(`Corrected ${CONFIRMED_TARGETS.length} confirmed imported recipe instruction arrays.`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

(APPLY ? applyConfirmed() : dryRun())
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await pool.end(); });
