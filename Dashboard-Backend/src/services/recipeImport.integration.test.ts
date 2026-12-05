import assert from "node:assert/strict";
import crypto from "node:crypto";
import { assertRecipeTestDatabaseIdentity, createRecipeTestPool, getRecipeTestDatabaseUrl } from "../scripts/gateC2Database";

const unique = crypto.randomUUID();
const baseMeal = {
  idMeal: `qa-${unique}`,
  strMeal: `QA importer ${unique}`,
  strArea: "Test Area",
  strCategory: "Dessert",
  strInstructions: "1. Combine the ingredients.\n2. Serve the recipe.",
  strIngredient1: "Flour",
  strMeasure1: "1 1/2 cups",
  strIngredient2: "Sugar",
  strMeasure2: "to taste",
};

const main = async () => {
  // Validate the dedicated local-test target before loading modules that create
  // a database pool. This process-local assignment prevents DATABASE_URL from
  // redirecting this test to a shared database.
  const testDatabaseUrl = getRecipeTestDatabaseUrl(process.env);
  const pool = createRecipeTestPool(process.env);
  process.env.DATABASE_URL = testDatabaseUrl;
  const { importOneDetailed, parseIngredients } = await import("./recipeImport");
  assert.deepEqual(parseIngredients({ sauce: [{ name: "Soy sauce" }], filling: [{ name: "Tofu" }] }), [{ name: "Soy sauce" }, { name: "Tofu" }]);
  assert.deepEqual(parseIngredients('[{"name":"Flour","quantity":1/2}]'), [{ name: "Flour", quantity: "1/2" }]);
  const client = await pool.connect();
  try {
    await assertRecipeTestDatabaseIdentity(client);
    await client.query("BEGIN");
    const run = await client.query<{ import_run_id: string }>(
      `INSERT INTO recipe_import_runs (provider, trigger_type, requested_batch_size)
       VALUES ('themealdb', 'manual', 5) RETURNING import_run_id`,
    );
    const runId = run.rows[0].import_run_id;

    assert.equal((await importOneDetailed(client, runId, baseMeal)).outcome, "imported");
    const inserted = await client.query(
      `SELECT r.recipe_id, r.source, r.status, r.ingredients, r.instructions, r.food_category, r.course_type,
              j.generation, j.completed_generation
         FROM recipe_import_sources s
         JOIN recipes r ON r.recipe_id = s.recipe_id
         JOIN recipe_vector_sync_jobs j ON j.recipe_id = r.recipe_id
        WHERE s.provider = 'themealdb' AND s.external_recipe_id = $1`,
      [baseMeal.idMeal],
    );
    assert.equal(inserted.rowCount, 1);
    assert.equal(inserted.rows[0].source, "official");
    assert.equal(inserted.rows[0].status, "approved");
    assert.deepEqual(inserted.rows[0].ingredients, [
      { name: "Flour", amount: "1 1/2", unit: "cups", preparation: null },
      { name: "Sugar", amount: null, unit: "to taste", preparation: null },
    ]);
    assert.deepEqual(inserted.rows[0].instructions, ["Combine the ingredients.", "Serve the recipe."]);
    assert.deepEqual(inserted.rows[0].food_category, []);
    assert.deepEqual(inserted.rows[0].course_type, ["Dessert"]);
    assert.equal(String(inserted.rows[0].generation), "1");
    assert.equal(String(inserted.rows[0].completed_generation), "0");

    assert.equal((await importOneDetailed(client, runId, baseMeal)).outcome, "duplicate");
    assert.equal((await importOneDetailed(client, runId, {
      ...baseMeal,
      idMeal: `qa-similar-${unique}`,
      strMeal: `qa importer ${unique}!!!`,
    })).outcome, "duplicate");
    assert.equal((await importOneDetailed(client, runId, {
      idMeal: `qa-incomplete-${unique}`,
      strMeal: "Incomplete QA recipe",
      strInstructions: "Only one step.",
      strIngredient1: "Water",
      strMeasure1: "",
    })).outcome, "skipped");
    assert.equal((await importOneDetailed(client, runId, {
      idMeal: `qa-no-ingredients-${unique}`,
      strMeal: "No ingredients QA recipe",
      strInstructions: "1. Begin.\n2. Finish.",
    })).outcome, "skipped");

    const events = await client.query<{ outcome: string; reason: string | null }>(
      `SELECT outcome, reason FROM recipe_import_events WHERE import_run_id = $1 ORDER BY import_event_id`, [runId],
    );
    assert.deepEqual(events.rows.map((event) => event.outcome), ["imported", "duplicate", "duplicate", "skipped", "skipped"]);
    assert.match(events.rows[1].reason || "", /External ID already imported/);
    assert.match(events.rows[2].reason || "", /similarity match/);
    assert.match(events.rows[3].reason || "", /two instruction steps/);
    assert.match(events.rows[4].reason || "", /at least one ingredient/);

    const invalidRows = await client.query(
      `SELECT COUNT(*)::int AS count FROM recipes WHERE title IN ('Incomplete QA recipe', 'No ingredients QA recipe')`,
    );
    assert.equal(invalidRows.rows[0].count, 0);
    await client.query("ROLLBACK");
    console.log("Recipe import integration tests passed (transaction rolled back).");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
};

main().catch((error) => { console.error(error); process.exit(1); });
