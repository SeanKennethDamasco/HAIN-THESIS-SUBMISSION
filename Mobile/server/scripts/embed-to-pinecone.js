/**
 * Re-embed the official recipes → Pinecone
 *
 * Reads every approved official recipe from the Postgres `recipes` table
 * (the same rows the app shows — originally imported from HainDataset.xlsx),
 * embeds each with Mistral, and upserts it into the hain-recipes index.
 *
 * Each record's ID is `recipe-<recipe_id>` and its metadata carries the
 * recipe_id, so the app joins Pinecone results to the database by ID — two
 * recipes with the same title (e.g. "Cassava Cake" from Visayan and from
 * Philippines) stay separate. Allergens are stored as canonical keys
 * ("milk", "soybean"…, see src/utils/allergens.js) plus the original tags,
 * so the app's allergen filter matches what users pick.
 *
 * After every recipe is upserted, records whose IDs are no longer produced
 * (older uploads with other ID styles) are deleted, so each recipe is in the
 * index exactly once. Nothing is deleted if any recipe failed to upload.
 *
 * Usage:
 *   node scripts/embed-to-pinecone.js            # upsert, then prune old records
 *   node scripts/embed-to-pinecone.js --dry-run  # only report what would change
 *
 * Requires env vars: DATABASE_URL, PINECONE_API_KEY, PINECONE_INDEX, MISTRAL_API_KEY
 */

import { Pinecone } from "@pinecone-database/pinecone";
import { fileURLToPath } from "url";
import path from "path";
import dotenv from "dotenv";

// Load .env from the server root
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });

const { query } = await import("../db.js");
const { normalizeIngredients } = await import("../src/utils/recipeIngredients.js");
const { recipeAllergenTags } = await import("../src/utils/allergens.js");

const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY;
const PINECONE_API_KEY = process.env.PINECONE_API_KEY;
const PINECONE_INDEX = process.env.PINECONE_INDEX || "hain-recipes";
const DRY_RUN = process.argv.includes("--dry-run");

if (!MISTRAL_API_KEY || !PINECONE_API_KEY) {
  console.error("Missing MISTRAL_API_KEY or PINECONE_API_KEY in .env");
  process.exit(1);
}

// ─── Pinecone client ─────────────────────────────────────────────────────────

const pinecone = new Pinecone({ apiKey: PINECONE_API_KEY });
const index = pinecone.index(PINECONE_INDEX);

// ─── Helpers ─────────────────────────────────────────────────────────────────

function safeParseJSON(value) {
  if (value == null || value === "") return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function toStringArray(value) {
  const parsed = safeParseJSON(value);
  if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  if (typeof parsed === "string") return [parsed];
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function toIntOrNull(value) {
  if (value == null || value === "") return null;
  const n = parseInt(String(value), 10);
  return isNaN(n) ? null : n;
}

/**
 * Plain ingredient names from the NER blob, falling back to the recipe's
 * own ingredient list.
 */
function extractIngredientNames(ner, ingredients) {
  const parsed = safeParseJSON(ner);
  if (Array.isArray(parsed?.ingredients) && parsed.ingredients.length > 0) {
    return parsed.ingredients.map(String);
  }
  return normalizeIngredients(ingredients).map((i) => String(i.name || "")).filter(Boolean);
}

/**
 * Build the text that gets embedded. Richer text → better similarity search.
 */
function buildEmbedText(row) {
  const parts = [
    row.title,
    `Cuisine: ${row.cuisine}`,
    `Region: ${row.region}`,
    `Meal type: ${row.meal_type.join(", ")}`,
    `Course: ${row.course_type.join(", ")}`,
    `Category: ${row.food_category.join(", ")}`,
    `Ingredients: ${row.ingredient_names.join(", ")}`,
    `Dietary: ${row.dietary_tags.join(", ")}`,
  ];
  return parts.filter(Boolean).join(". ");
}

/**
 * Call the Mistral embeddings API for several texts at once.
 * Backs off and retries on rate limits (429).
 */
async function getEmbeddings(texts, retries = 15) {
  for (let attempt = 0; attempt < retries; attempt++) {
    const res = await fetch("https://api.mistral.ai/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({ model: "mistral-embed", input: texts }),
    });

    if (res.status === 429) {
      // Exponential backoff: 10s, 20s, 40s … capped at 120s
      const base = parseInt(res.headers.get("retry-after") || "10", 10);
      const wait = Math.min(base * Math.pow(2, attempt), 120);
      console.warn(`  Rate limited (attempt ${attempt + 1}/${retries}) — waiting ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Mistral error ${res.status}: ${err}`);
    }

    const data = await res.json();
    return [...data.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
  throw new Error("Failed to get embeddings after retries");
}

// ─── Load recipes from the database ──────────────────────────────────────────

const { rows: dbRows } = await query(
  `SELECT recipe_id, recipe_no, title, cuisine, region, source, cooking_time, servings,
          ingredients, ner, meal_type, food_category, course_type, dietary_tags, allergens
   FROM recipes
   WHERE source = 'official' AND status = 'approved'
   ORDER BY recipe_no NULLS LAST, title`,
);

const allRows = dbRows.map((r) => {
  const ingredient_names = extractIngredientNames(r.ner, r.ingredients);
  return {
    recipe_id: r.recipe_id,
    recipe_no: toIntOrNull(r.recipe_no),
    title: r.title,
    cuisine: r.cuisine || null,
    region: r.region || null,
    source: r.source || null,
    cooking_time: r.cooking_time != null ? String(r.cooking_time) : null,
    servings: toIntOrNull(r.servings),
    ingredient_names,
    meal_type: toStringArray(r.meal_type),
    food_category: toStringArray(r.food_category),
    course_type: toStringArray(r.course_type),
    dietary_tags: toStringArray(r.dietary_tags),
    allergens: recipeAllergenTags(toStringArray(r.allergens), ingredient_names),
  };
});

console.log(`Loaded ${allRows.length} official recipes from the database`);

function buildPineconeVector(row, embedding) {
  // Pinecone metadata values must be string | number | boolean | string[].
  // Only what the app's search uses is stored — full recipe details are read
  // from Postgres, which keeps every query response small.
  const metadata = {};
  const scalarFields = ["recipe_id", "title", "cuisine", "region", "source", "cooking_time", "recipe_no", "servings"];
  const arrayFields = ["ingredient_names", "meal_type", "food_category", "course_type", "dietary_tags", "allergens"];

  for (const f of scalarFields) {
    if (row[f] != null) metadata[f] = row[f];
  }
  for (const f of arrayFields) {
    if (row[f].length > 0) metadata[f] = row[f];
  }

  return { id: `recipe-${row.recipe_id}`, values: embedding, metadata };
}

// ─── Find records to remove ──────────────────────────────────────────────────

async function listAllIds() {
  const ids = [];
  let paginationToken;
  do {
    const page = await index.listPaginated({ limit: 100, paginationToken });
    ids.push(...(page.vectors || []).map((v) => v.id));
    paginationToken = page.pagination?.next;
  } while (paginationToken);
  return ids;
}

const keepIds = new Set(allRows.map((r) => `recipe-${r.recipe_id}`));
const existingIds = await listAllIds();
const staleIds = existingIds.filter((id) => !keepIds.has(id));

console.log(
  `Index has ${existingIds.length} records — ${keepIds.size} will be upserted, ${staleIds.length} old records will be removed`,
);

if (DRY_RUN) {
  console.log("\nDry run — nothing was changed.");
  process.exit(0);
}

// ─── Embed & Upsert in batches ────────────────────────────────────────────────

const BATCH_SIZE = 32; // recipes per Mistral request and Pinecone upsert

let totalUpserted = 0;
let failed = 0;

for (let batchStart = 0; batchStart < allRows.length; batchStart += BATCH_SIZE) {
  const batch = allRows.slice(batchStart, batchStart + BATCH_SIZE);
  const batchNum = Math.floor(batchStart / BATCH_SIZE) + 1;
  const totalBatches = Math.ceil(allRows.length / BATCH_SIZE);

  console.log(`\nBatch ${batchNum}/${totalBatches} — embedding ${batch.length} recipes...`);

  let embeddings;
  try {
    embeddings = await getEmbeddings(batch.map(buildEmbedText));
  } catch (err) {
    console.error(`  Failed to embed batch ${batchNum}:`, err.message);
    failed += batch.length;
    continue;
  }

  const vectors = batch.map((row, i) => buildPineconeVector(row, embeddings[i]));

  try {
    await index.upsert(vectors);
    totalUpserted += vectors.length;
    console.log(`  Upserted ${vectors.length} vectors (total: ${totalUpserted})`);
  } catch (err) {
    console.error(`  Pinecone upsert failed for batch ${batchNum}:`, err.message);
    failed += batch.length;
  }

  // Throttle between batches to stay under rate limits
  await new Promise((r) => setTimeout(r, 1500));
}

console.log(`\n✓ Upserted: ${totalUpserted}, Failed: ${failed}`);

// ─── Remove old records ──────────────────────────────────────────────────────

if (failed > 0) {
  console.log("Some recipes failed — old records were kept so no recipe goes missing. Re-run to retry.");
  process.exit(1);
}

for (let i = 0; i < staleIds.length; i += 1000) {
  await index.deleteMany(staleIds.slice(i, i + 1000));
}
console.log(`✓ Removed ${staleIds.length} old records. Index now holds ${keepIds.size} recipes.`);
process.exit(0);
