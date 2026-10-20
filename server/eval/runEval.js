/**
 * HAIN AI evaluation — confusion matrix, precision, recall, F1, accuracy.
 *
 * Runs hand-labelled test cases through HAIN's REAL decision code and compares
 * the result with the correct answer you wrote down.
 *
 *   cd server
 *   node eval/runEval.js            # all three
 *   node eval/runEval.js pantry     # just one: pantry | allergens | suggestions
 *
 * Test cases (edit / extend these — the labels are YOUR ground truth):
 *   eval/data/pantry_matching.csv   ingredient, pantry (items split by |), expected (have|missing)
 *   eval/data/allergens.csv         recipe (exact title), allergen, expected (contains|safe)
 *   eval/data/meal_suggestions.csv  case, recipe, suggested (yes|no), relevant (yes|no)
 *
 * Results are printed and saved to eval/results.md (paste-ready for the manuscript)
 * and eval/results.json (every case with its expected and predicted answer,
 * for the evaluation dashboard).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import "dotenv/config";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, "data");

// ── CSV (quoted fields allowed) ────────────────────────────────────────────
function readCsv(file) {
  const text = fs.readFileSync(path.join(dataDir, file), "utf8").replace(/\r/g, "");
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const cells = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === "," && !quoted) { cells.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  const [header, ...body] = rows;
  return body.map((cells) => Object.fromEntries(header.map((h, i) => [h.trim().toLowerCase(), cells[i] ?? ""])));
}

// ── Metrics ────────────────────────────────────────────────────────────────
function metrics(pairs) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const { actual, predicted } of pairs) {
    if (actual && predicted) tp++;
    else if (!actual && predicted) fp++;
    else if (actual && !predicted) fn++;
    else tn++;
  }
  const div = (a, b) => (b === 0 ? 0 : a / b);
  const precision = div(tp, tp + fp);
  const recall = div(tp, tp + fn);
  const f1 = div(2 * precision * recall, precision + recall);
  const accuracy = div(tp + tn, tp + fp + fn + tn);
  return { tp, fp, fn, tn, n: pairs.length, precision, recall, f1, accuracy };
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;

// Per-evaluation detail for results.json: metrics + every case.
const jsonOut = {};

function report(title, positiveLabel, negativeLabel, m, mistakes) {
  const lines = [];
  lines.push(`## ${title}`, "");
  lines.push(`Test cases: ${m.n}  ·  Positive class: **${positiveLabel}**`, "");
  lines.push(`| | Predicted ${positiveLabel} | Predicted ${negativeLabel} |`);
  lines.push(`|---|---|---|`);
  lines.push(`| **Actual ${positiveLabel}** | TP = ${m.tp} | FN = ${m.fn} |`);
  lines.push(`| **Actual ${negativeLabel}** | FP = ${m.fp} | TN = ${m.tn} |`, "");
  lines.push(`| Precision | Recall | F1 score | Accuracy |`);
  lines.push(`|---|---|---|---|`);
  lines.push(`| ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.f1)} | ${pct(m.accuracy)} |`, "");
  if (mistakes.length) {
    lines.push(`Misclassified (${mistakes.length}):`, "");
    for (const x of mistakes) lines.push(`- ${x}`);
    lines.push("");
  }
  return lines.join("\n");
}

// ── 1. Pantry ingredient matching ──────────────────────────────────────────
async function evalPantry() {
  const { ingredientInPantry } = await import("../src/routes/mealPlan.js");
  const rows = readCsv("pantry_matching.csv");
  const pairs = [], mistakes = [], cases = [];
  for (const r of rows) {
    const pantry = r.pantry.split("|").map((s) => s.trim()).filter(Boolean);
    const actual = r.expected.toLowerCase() === "have";
    const predicted = ingredientInPantry(r.ingredient, pantry);
    pairs.push({ actual, predicted });
    cases.push({ ingredient: r.ingredient, pantry, expected: actual ? "have" : "missing", predicted: predicted ? "have" : "missing" });
    if (actual !== predicted)
      mistakes.push(`"${r.ingredient}" with pantry [${pantry.join(", ")}] — expected ${r.expected}, HAIN said ${predicted ? "have" : "missing"}`);
  }
  jsonOut.pantry = { title: "Pantry ingredient matching", positive: "Have", negative: "Missing", metrics: metrics(pairs), cases };
  return report("Pantry ingredient matching", "Have", "Missing", metrics(pairs), mistakes);
}

// ── 2. Allergen detection ──────────────────────────────────────────────────
async function evalAllergens() {
  const { query } = await import("../db.js");
  const { hasWordOverlap } = await import("../src/utils/ingredientMatch.js");
  const { normalizeIngredients } = await import("../src/utils/recipeIngredients.js");
  const { recipeAllergenConflicts, wordMatchedAllergens } = await import("../src/utils/allergens.js");
  const rows = readCsv("allergens.csv");
  const pairs = [], mistakes = [], notFound = [], cases = [];
  for (const r of rows) {
    const found = await query(
      `SELECT title, allergens, ingredients FROM recipes WHERE LOWER(TRIM(title)) = LOWER(TRIM($1)) LIMIT 1`,
      [r.recipe],
    );
    const recipe = found.rows[0];
    if (!recipe) { notFound.push(r.recipe); continue; }
    // Same decision as meal suggestions: tagged allergens + ingredient names,
    // matched by allergen meaning (utils/allergens.js) or whole-word overlap.
    const terms = [
      ...(Array.isArray(recipe.allergens) ? recipe.allergens : []).map((a) => String(a).toLowerCase()),
      ...normalizeIngredients(recipe.ingredients).map((i) => String(i.name || "").toLowerCase()),
    ];
    const allergen = r.allergen.toLowerCase();
    const predicted =
      recipeAllergenConflicts([allergen], terms).length > 0 ||
      wordMatchedAllergens([allergen]).some((a) => terms.some((t) => hasWordOverlap(t, a)));
    const actual = r.expected.toLowerCase() === "contains";
    pairs.push({ actual, predicted });
    cases.push({ recipe: recipe.title, allergen: r.allergen, expected: actual ? "contains" : "safe", predicted: predicted ? "contains" : "safe" });
    if (actual !== predicted)
      mistakes.push(`"${recipe.title}" / ${r.allergen} — expected ${r.expected}, HAIN said ${predicted ? "contains" : "safe"}`);
  }
  jsonOut.allergens = { title: "Allergen detection", positive: "Contains", negative: "Safe", metrics: metrics(pairs), cases, notFound };
  let out = report("Allergen detection", "Contains", "Safe", metrics(pairs), mistakes);
  if (notFound.length) out += `\nRecipes not found in the database (skipped): ${notFound.join("; ")}\n`;
  return out;
}

// ── 3. Meal suggestion relevance ───────────────────────────────────────────
async function evalSuggestions() {
  const rows = readCsv("meal_suggestions.csv");
  const pairs = [], mistakes = [], caseRows = [];
  const perCase = {};
  for (const r of rows) {
    const predicted = r.suggested.toLowerCase() === "yes";
    const actual = r.relevant.toLowerCase() === "yes";
    pairs.push({ actual, predicted });
    caseRows.push({ case: r.case, recipe: r.recipe, suggested: predicted, relevant: actual });
    if (predicted) {
      perCase[r.case] ??= { shown: 0, relevant: 0 };
      perCase[r.case].shown++;
      if (actual) perCase[r.case].relevant++;
    }
    if (actual !== predicted)
      mistakes.push(`Case ${r.case}: "${r.recipe}" — ${predicted ? "suggested but not relevant" : "relevant but not suggested"}`);
  }
  jsonOut.suggestions = { title: "Meal suggestion relevance", positive: "Relevant / suggested", negative: "Not relevant / not suggested", metrics: metrics(pairs), cases: caseRows };
  let out = report("Meal suggestion relevance", "Relevant / suggested", "Not relevant / not suggested", metrics(pairs), mistakes);
  const cases = Object.entries(perCase);
  if (cases.length) {
    out += `\nPrecision@k per test case (share of shown suggestions that were relevant):\n\n| Case | Shown (k) | Relevant | Precision@k |\n|---|---|---|---|\n`;
    for (const [c, v] of cases) out += `| ${c} | ${v.shown} | ${v.relevant} | ${pct(v.relevant / v.shown)} |\n`;
    const mean = cases.reduce((s, [, v]) => s + v.relevant / v.shown, 0) / cases.length;
    out += `\nMean Precision@k: **${pct(mean)}**\n`;
  }
  return out;
}

// ── Run ────────────────────────────────────────────────────────────────────
const which = process.argv[2];
const jobs = { pantry: evalPantry, allergens: evalAllergens, suggestions: evalSuggestions };
const selected = which ? { [which]: jobs[which] } : jobs;
if (which && !jobs[which]) {
  console.error(`Unknown evaluation "${which}". Use: ${Object.keys(jobs).join(" | ")}`);
  process.exit(1);
}

const sections = [`# HAIN AI evaluation results`, ``, `Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, ``];
for (const [name, fn] of Object.entries(selected)) {
  try {
    sections.push(await fn());
  } catch (err) {
    sections.push(`## ${name}\n\nCould not run: ${err.message}\n`);
  }
}
const output = sections.join("\n");
console.log(output);
fs.writeFileSync(path.join(here, "results.md"), output);
fs.writeFileSync(
  path.join(here, "results.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), ...jsonOut }, null, 2),
);
console.log(`\nSaved to eval/results.md and eval/results.json`);
process.exit(0);
