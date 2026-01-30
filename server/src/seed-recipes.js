import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const JSONL_PATH = path.resolve(
  __dirname,
  "../All_Regions_Combined_finetune.jsonl",
);

async function getEmbedding(text) {
  const res = await fetch("https://api.mistral.ai/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      model: "mistral-embed",
      input: [text],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral embeddings API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.data[0].embedding;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const raw = fs.readFileSync(JSONL_PATH, "utf-8").trim().split("\n");
  console.log(`Found ${raw.length} recipes in JSONL file`);

  let inserted = 0;
  let skipped = 0;

  for (let i = 0; i < raw.length; i++) {
    const line = JSON.parse(raw[i]);
    const assistantMsg = line.messages.find((m) => m.role === "assistant");
    if (!assistantMsg) {
      console.log(`Line ${i + 1}: no assistant message, skipping`);
      skipped++;
      continue;
    }

    const recipe = JSON.parse(assistantMsg.content);
    const ingredientNames = recipe.ingredients.map((ing) => ing.name);
    const embeddingText = `title: ${recipe.title} | ingredients: ${ingredientNames.join(", ")}`;

    console.log(`[${i + 1}/${raw.length}] Embedding: ${recipe.title}`);
    const embedding = await getEmbedding(embeddingText);

    const embeddingStr = `[${embedding.join(",")}]`;

    await pool.query(
      `INSERT INTO recipes (
        title, cuisine, region, ingredients, instructions,
        cooking_time, servings, allergens, dietary_tags,
        difficulty, meal_type, substitution, recipe_json, embedding
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13, $14::vector
      )
      ON CONFLICT (title) DO UPDATE SET
        cuisine      = EXCLUDED.cuisine,
        region       = EXCLUDED.region,
        ingredients  = EXCLUDED.ingredients,
        instructions = EXCLUDED.instructions,
        cooking_time = EXCLUDED.cooking_time,
        servings     = EXCLUDED.servings,
        allergens    = EXCLUDED.allergens,
        dietary_tags = EXCLUDED.dietary_tags,
        difficulty   = EXCLUDED.difficulty,
        meal_type    = EXCLUDED.meal_type,
        substitution = EXCLUDED.substitution,
        recipe_json  = EXCLUDED.recipe_json,
        embedding    = EXCLUDED.embedding`,
      [
        recipe.title,
        recipe.cuisine || null,
        recipe.region || null,
        JSON.stringify(recipe.ingredients),
        JSON.stringify(recipe.instructions),
        recipe.cooking_time || null,
        recipe.servings || null,
        JSON.stringify(recipe.allergens || []),
        JSON.stringify(recipe.dietary_tags || []),
        recipe.difficulty || null,
        JSON.stringify(recipe.meal_type || []),
        JSON.stringify(recipe.substitution || {}),
        JSON.stringify(recipe),
        embeddingStr,
      ],
    );

    inserted++;

    // Rate-limit: 200ms between API calls
    if (i < raw.length - 1) {
      await sleep(200);
    }
  }

  console.log(`\nDone! Inserted/updated: ${inserted}, Skipped: ${skipped}`);
  await pool.end();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
