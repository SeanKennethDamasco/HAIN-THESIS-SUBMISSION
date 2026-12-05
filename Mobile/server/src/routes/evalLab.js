import { Router } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { generateMealSuggestions } from "./meals.js";

/**
 * Meal Test Lab — a small web app for the meal suggestion evaluation.
 * Testers create test cases (a pantry, allergens, disliked foods, diet),
 * run them through the real suggestion engine (generateMealSuggestions, the
 * same code as POST /meals/suggest) and mark each suggested dish relevant
 * or not. "Export" writes eval/data/meal_suggestions.csv for
 * `node eval/runEval.js suggestions`.
 *
 * Off unless EVAL_LAB_ENABLED=true, so it is never public by accident.
 * Open http://localhost:<PORT>/eval-lab while the server runs.
 */

const router = Router();
const here = path.dirname(fileURLToPath(import.meta.url));
const EVAL_DIR = path.resolve(here, "../../eval");
const CASES_FILE = path.join(EVAL_DIR, "data", "meal_lab_cases.json");
const CSV_FILE = path.join(EVAL_DIR, "data", "meal_suggestions.csv");
const PAGE_FILE = path.join(EVAL_DIR, "lab", "index.html");

const enabled = () => process.env.EVAL_LAB_ENABLED?.trim().toLowerCase() === "true";
router.use((req, res, next) => (enabled() ? next() : res.status(404).end()));

const MEAL_TYPES = ["Breakfast", "Lunch", "Dinner", "Snack"];

// ── Storage (a JSON file, so test cases live in the repo with the CSVs) ──

function readCases() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CASES_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCases(cases) {
  fs.mkdirSync(path.dirname(CASES_FILE), { recursive: true });
  fs.writeFileSync(CASES_FILE, `${JSON.stringify(cases, null, 2)}\n`);
}

const cleanText = (v, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const cleanList = (v, maxItems = 40) =>
  [...new Set((Array.isArray(v) ? v : []).map((x) => cleanText(x)).filter(Boolean))].slice(0, maxItems);

/** Only the fields a tester edits; runs and judgments are kept as they are. */
function cleanCaseInput(body, existing = {}) {
  return {
    ...existing,
    code: cleanText(body.code ?? existing.code, 12) || existing.code || "",
    name: cleanText(body.name ?? existing.name, 80),
    pantry: cleanList(body.pantry ?? existing.pantry),
    allergens: cleanList(body.allergens ?? existing.allergens),
    dislikes: cleanList(body.dislikes ?? existing.dislikes),
    dietary: cleanList(body.dietary ?? existing.dietary, 10),
    mealType: MEAL_TYPES.includes(body.mealType) ? body.mealType : body.mealType === null ? null : existing.mealType ?? null,
    notes: cleanText(body.notes ?? existing.notes, 500),
    updatedAt: new Date().toISOString(),
  };
}

function nextCode(cases) {
  const nums = cases.map((c) => Number(String(c.code).replace(/\D/g, ""))).filter(Number.isFinite);
  return `C${(nums.length ? Math.max(...nums) : 0) + 1}`;
}

// ── Page ─────────────────────────────────────────────────────────────────

router.get("/", (req, res) => res.sendFile(PAGE_FILE));

// ── Cases CRUD ───────────────────────────────────────────────────────────

router.get("/api/cases", (req, res) => res.json({ cases: readCases() }));

router.post("/api/cases", (req, res) => {
  const cases = readCases();
  const created = cleanCaseInput(req.body ?? {});
  created.id = crypto.randomUUID();
  created.code = created.code || nextCode(cases);
  created.createdAt = created.updatedAt;
  created.run = null;
  created.extraDishes = [];
  if (!created.name) created.name = `Test ${created.code}`;
  cases.push(created);
  writeCases(cases);
  res.status(201).json({ case: created });
});

router.put("/api/cases/:id", (req, res) => {
  const cases = readCases();
  const i = cases.findIndex((c) => c.id === req.params.id);
  if (i === -1) return res.status(404).json({ error: "Test case not found." });
  cases[i] = cleanCaseInput(req.body ?? {}, cases[i]);
  writeCases(cases);
  res.json({ case: cases[i] });
});

router.delete("/api/cases/:id", (req, res) => {
  const cases = readCases();
  const next = cases.filter((c) => c.id !== req.params.id);
  if (next.length === cases.length) return res.status(404).json({ error: "Test case not found." });
  writeCases(next);
  res.json({ deleted: true });
});

// ── Run a test through the real suggestion engine ────────────────────────

router.post("/api/cases/:id/run", async (req, res) => {
  const cases = readCases();
  const i = cases.findIndex((c) => c.id === req.params.id);
  if (i === -1) return res.status(404).json({ error: "Test case not found." });
  const tc = cases[i];
  if (tc.pantry.length === 0) return res.status(400).json({ error: "Add at least one pantry ingredient first." });

  const startedAt = Date.now();
  try {
    const { suggestions } = await generateMealSuggestions({
      ingredientNames: tc.pantry,
      dietaryRestrictions: tc.dietary,
      dislikedFoods: tc.dislikes,
      allergens: tc.allergens,
      mealType: tc.mealType,
      cacheKeyPrefix: "eval-lab",
    });
    // Keep earlier verdicts for dishes that come back in this run.
    const previous = new Map((tc.run?.dishes ?? []).map((d) => [d.name.toLowerCase(), d.verdict]));
    tc.run = {
      at: new Date().toISOString(),
      ms: Date.now() - startedAt,
      inputs: { pantry: tc.pantry, allergens: tc.allergens, dislikes: tc.dislikes, dietary: tc.dietary, mealType: tc.mealType },
      dishes: suggestions.map((s, rank) => ({
        rank: rank + 1,
        recipe_id: s.recipe_id,
        name: s.name,
        cuisine: s.cuisine,
        region: s.region,
        image: s.food_image,
        match_percent: s.match_percent,
        matched: s.matched_ingredients,
        missing: s.missing_ingredients,
        // Allergens / disliked foods found in the dish — should always be
        // empty; anything here is a safety failure.
        flagged: s.disliked_warning ?? [],
        description: s.description,
        verdict: previous.get(s.name.toLowerCase()) ?? null,
      })),
    };
    cases[i] = tc;
    writeCases(cases);
    res.json({ case: tc });
  } catch (err) {
    console.error("Eval lab run error:", err);
    res.status(500).json({ error: `The suggestion engine failed: ${err.message}` });
  }
});

// ── Judging ──────────────────────────────────────────────────────────────

const VERDICTS = new Set(["relevant", "not_relevant", null]);

router.put("/api/cases/:id/verdicts", (req, res) => {
  const cases = readCases();
  const tc = cases.find((c) => c.id === req.params.id);
  if (!tc) return res.status(404).json({ error: "Test case not found." });
  const verdicts = req.body?.verdicts ?? {};
  for (const dish of tc.run?.dishes ?? []) {
    if (Object.prototype.hasOwnProperty.call(verdicts, dish.name) && VERDICTS.has(verdicts[dish.name])) {
      dish.verdict = verdicts[dish.name];
    }
  }
  // Dishes HAIN did NOT suggest, judged too (for recall / the CSV's suggested=no rows).
  if (Array.isArray(req.body?.extraDishes)) {
    tc.extraDishes = req.body.extraDishes
      .map((d) => ({ name: cleanText(d?.name, 120), verdict: VERDICTS.has(d?.verdict) ? d.verdict : null }))
      .filter((d) => d.name)
      .slice(0, 30);
  }
  writeCases(cases);
  res.json({ case: tc });
});

// ── Export for eval/runEval.js ───────────────────────────────────────────

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

router.post("/api/export", (req, res) => {
  const cases = readCases();
  const rows = [];
  for (const tc of cases) {
    for (const d of tc.run?.dishes ?? []) {
      if (d.verdict) rows.push([tc.code, d.name, "yes", d.verdict === "relevant" ? "yes" : "no"]);
    }
    for (const d of tc.extraDishes ?? []) {
      if (d.verdict) rows.push([tc.code, d.name, "no", d.verdict === "relevant" ? "yes" : "no"]);
    }
  }
  // Keep the file's instructions (comment lines) and replace the data rows.
  let comments = [];
  try {
    comments = fs.readFileSync(CSV_FILE, "utf8").split("\n").filter((l) => l.startsWith("#"));
  } catch {}
  const text = [...comments, "case,recipe,suggested,relevant", ...rows.map((r) => r.map(csvCell).join(","))].join("\n") + "\n";
  fs.writeFileSync(CSV_FILE, text);
  res.json({ rows: rows.length, file: "server/eval/data/meal_suggestions.csv" });
});

export default router;
