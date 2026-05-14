/**
 * Re-embed HainDataset.xlsx → Pinecone
 *
 * Reads every sheet, builds a rich metadata object for each recipe
 * (including food_image, substitutions, food_category, course_type,
 * recipe_no, and all existing fields), embeds with Mistral, and upserts
 * into the hain-recipes Pinecone index.
 *
 * Usage:
 *   node scripts/embed-to-pinecone.js
 *
 * Requires env vars: PINECONE_API_KEY, PINECONE_INDEX, MISTRAL_API_KEY
 */

import XLSX from "xlsx";
import { Pinecone } from "@pinecone-database/pinecone";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { createRequire } from "module";
import dotenv from "dotenv";

// Load .env from the server root
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });

const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY;
const PINECONE_API_KEY = process.env.PINECONE_API_KEY;
const PINECONE_INDEX = process.env.PINECONE_INDEX || "hain-recipes";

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
  if (Array.isArray(parsed)) return parsed.map(String);
  if (typeof parsed === "string") return [parsed];
  return [];
}

function toStringOrNull(value) {
  if (value == null || value === "") return null;
  return String(value);
}

function toIntOrNull(value) {
  if (value == null || value === "") return null;
  const n = parseInt(String(value), 10);
  return isNaN(n) ? null : n;
}

/**
 * Extract plain English ingredient names from the NER JSON blob or from
 * the raw Ingredients JSON array.
 */
function extractIngredientNames(nerValue, ingredientsValue) {
  // Try NER first
  const ner = safeParseJSON(nerValue);
  if (ner?.ingredients && Array.isArray(ner.ingredients)) {
    return ner.ingredients.map(String);
  }

  // Fall back to parsing Ingredients array
  const ings = safeParseJSON(ingredientsValue);
  if (Array.isArray(ings)) {
    return ings
      .map((item) => (typeof item === "object" ? item.name : String(item)))
      .filter(Boolean)
      .map(String);
  }

  return [];
}

/**
 * Build the text that gets embedded. Richer text → better similarity search.
 */
function buildEmbedText(row) {
  const parts = [
    row.title,
    `Cuisine: ${row.cuisine}`,
    `Region: ${row.region}`,
    `Meal type: ${row.meal_type?.join(", ")}`,
    `Course: ${row.course_type?.join(", ")}`,
    `Category: ${row.food_category?.join(", ")}`,
    `Ingredients: ${row.ingredient_names?.join(", ")}`,
    `Dietary: ${row.dietary_tags?.join(", ")}`,
  ];
  return parts.filter(Boolean).join(". ");
}

/**
 * Call Mistral embeddings API with a single string.
 * Retries once on rate-limit (429).
 */
async function getEmbedding(text, retries = 15) {
  for (let attempt = 0; attempt < retries; attempt++) {
    const res = await fetch("https://api.mistral.ai/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({ model: "mistral-embed", input: [text] }),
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
    return data.data[0].embedding;
  }
  throw new Error("Failed to get embedding after retries");
}

// ─── Parse XLSX ───────────────────────────────────────────────────────────────

const DATASET_PATH = path.join(__dirname, "../HainDataset.xlsx");
const wb = XLSX.readFile(DATASET_PATH);

const allRows = [];

for (const sheetName of wb.SheetNames) {
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });

  for (const raw of rows) {
    // Normalise column names (case-insensitive, spaces → underscore)
    const r = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, "_"), v])
    );

    const ingredientNames = extractIngredientNames(r.ner, r.ingredients);
    const instructionsParsed = toStringArray(r.instructions);
    const allergensParsed = toStringArray(r.allergens);
    const dietaryTagsParsed = toStringArray(r.dietary_tags);
    const mealTypeParsed = toStringArray(r.meal_type);
    const foodCategoryParsed = toStringArray(r.food_category);
    const courseTypeParsed = toStringArray(r.course_type);
    const substitutionsParsed = safeParseJSON(r.substitution);

    const row = {
      // Identity
      recipe_no: toIntOrNull(r.recipe_no),
      title: toStringOrNull(r.title),
      cuisine: toStringOrNull(r.cuisine),
      region: toStringOrNull(r.region),
      source: toStringOrNull(sheetName), // sheet name as source/region group

      // Core recipe data
      ingredient_names: ingredientNames,
      instructions: instructionsParsed,
      cooking_time: toStringOrNull(r.cooking_time),
      servings: toIntOrNull(r.servings),

      // Taxonomy
      meal_type: mealTypeParsed,
      food_category: foodCategoryParsed,
      course_type: courseTypeParsed,
      dietary_tags: dietaryTagsParsed,
      allergens: allergensParsed,

      // Extras
      substitutions: substitutionsParsed ? JSON.stringify(substitutionsParsed) : null,
      food_image: toStringOrNull(r.food_image),
    };

    allRows.push(row);
  }
}

console.log(`Loaded ${allRows.length} recipes from ${wb.SheetNames.length} sheets`);

// ─── Embed & Upsert in batches ────────────────────────────────────────────────

const BATCH_SIZE = 50; // Pinecone upsert batch limit
const EMBED_CONCURRENCY = 2; // parallel embed calls (lower = fewer rate limits)

async function embedBatch(rows) {
  const results = [];
  for (let i = 0; i < rows.length; i += EMBED_CONCURRENCY) {
    const chunk = rows.slice(i, i + EMBED_CONCURRENCY);
    const embeddings = await Promise.all(
      chunk.map((row) => getEmbedding(buildEmbedText(row)))
    );
    results.push(...embeddings);
    // Delay between embed chunks to avoid rate limits
    if (i + EMBED_CONCURRENCY < rows.length) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return results;
}

function buildPineconeVector(row, embedding, globalIdx) {
  // Pinecone metadata values must be string | number | boolean | string[]
  // Filter out null/undefined fields
  const metadata = {};

  const stringFields = [
    "title", "cuisine", "region", "source",
    "cooking_time", "substitutions", "food_image",
  ];
  const numberFields = ["recipe_no", "servings"];
  const arrayFields = [
    "ingredient_names", "instructions", "meal_type",
    "food_category", "course_type", "dietary_tags", "allergens",
  ];

  for (const f of stringFields) {
    if (row[f] != null) metadata[f] = row[f];
  }
  for (const f of numberFields) {
    if (row[f] != null) metadata[f] = row[f];
  }
  for (const f of arrayFields) {
    if (Array.isArray(row[f]) && row[f].length > 0) metadata[f] = row[f];
  }

  // Use a stable ID so re-runs are idempotent
  const stableId = row.title
    ? `recipe-${row.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80)}`
    : `recipe-${globalIdx}`;

  return {
    id: stableId,
    values: embedding,
    metadata,
  };
}

let totalUpserted = 0;
let failed = 0;

for (let batchStart = 0; batchStart < allRows.length; batchStart += BATCH_SIZE) {
  const batch = allRows.slice(batchStart, batchStart + BATCH_SIZE);
  const batchNum = Math.floor(batchStart / BATCH_SIZE) + 1;
  const totalBatches = Math.ceil(allRows.length / BATCH_SIZE);

  console.log(`\nBatch ${batchNum}/${totalBatches} — embedding ${batch.length} recipes...`);

  let embeddings;
  try {
    embeddings = await embedBatch(batch);
  } catch (err) {
    console.error(`  Failed to embed batch ${batchNum}:`, err.message);
    failed += batch.length;
    continue;
  }

  const vectors = batch.map((row, i) =>
    buildPineconeVector(row, embeddings[i], batchStart + i)
  );

  try {
    await index.upsert(vectors);
    totalUpserted += vectors.length;
    console.log(`  Upserted ${vectors.length} vectors (total: ${totalUpserted})`);
  } catch (err) {
    console.error(`  Pinecone upsert failed for batch ${batchNum}:`, err.message);
    failed += batch.length;
  }

  // Throttle between Pinecone batches
  await new Promise((r) => setTimeout(r, 300));
}

console.log(`\n✓ Done. Upserted: ${totalUpserted}, Failed: ${failed}`);
