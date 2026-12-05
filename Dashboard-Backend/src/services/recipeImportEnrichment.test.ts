import assert from "node:assert/strict";
import { createRecipeMissingMetadataSuggestion } from "./recipeMetadataSuggestions";
import { importOneDetailed, withRecipeImportTransaction } from "./recipeImport";

type QueryCall = { sql: string; values: unknown[] };

class ImportClientFake {
  calls: QueryCall[] = [];
  importedExternalId = false;
  suggestion: Record<string, unknown> | null = null;
  failSuggestionInsert = false;
  currentMetadata: Record<string, unknown> = {};
  recipeId = "00000000-0000-4000-8000-000000000001";

  async query(sql: string, values: unknown[] = []) {
    this.calls.push({ sql, values });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SAVEPOINT") || sql.startsWith("RELEASE SAVEPOINT") || sql.startsWith("ROLLBACK TO SAVEPOINT")) return { rows: [] };
    if (sql.includes("SELECT recipe_id FROM recipe_import_sources")) return { rows: this.importedExternalId ? [{ recipe_id: this.recipeId }] : [] };
    if (sql.includes("SELECT recipe_id, title, ingredients")) return { rows: [] };
    if (sql.includes("INSERT INTO recipes")) {
      this.currentMetadata = {
        cuisine: values[1], region: values[2], allergens: JSON.parse(String(values[5])),
        dietary_tags: JSON.parse(String(values[7])), meal_type: JSON.parse(String(values[8])),
        food_category: JSON.parse(String(values[10])),
      };
      return { rows: [{ recipe_id: this.recipeId }] };
    }
    if (sql.includes("INSERT INTO recipe_import_sources")) {
      this.importedExternalId = true;
      return { rows: [] };
    }
    if (sql.includes("FROM recipe_metadata_suggestions")) return { rows: [] };
    if (/^SELECT .* FROM recipes WHERE recipe_id = \$1 FOR UPDATE/.test(sql)) {
      const fields = [...sql.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
      return { rows: [Object.fromEntries(fields.map((field) => [field, this.currentMetadata[field] ?? null]))] };
    }
    if (sql.includes("INSERT INTO recipe_metadata_suggestions")) {
      if (this.failSuggestionInsert) throw new Error("database error containing password=do-not-log");
      this.suggestion = {
        suggestion_id: "00000000-0000-4000-8000-000000000002",
        suggestions: JSON.parse(String(values[2])),
      };
      return { rows: [this.suggestion] };
    }
    if (sql.includes("INSERT INTO recipe_vector_sync_jobs")) return { rows: [] };
    if (sql.includes("INSERT INTO recipe_import_events")) return { rows: [] };
    return { rows: [] };
  }
}

const meal = (overrides: Record<string, unknown> = {}) => ({
  idMeal: "test-import-enrichment",
  strMeal: "Filipino Ilocano pinakbet dinner",
  strArea: "",
  strCategory: "Miscellaneous",
  strTags: "",
  strInstructions: "1. Prepare the ingredients.\n2. Cook and serve for dinner.",
  strIngredient1: "kalabasa",
  strMeasure1: "1 cup",
  strIngredient2: "patis",
  strMeasure2: "1 tablespoon",
  strIngredient3: "hipon",
  strMeasure3: "1/2 cup",
  ...overrides,
});

const run = async () => {
  const successfulClient = new ImportClientFake();
  const successful = await withRecipeImportTransaction(successfulClient as any, () => importOneDetailed(successfulClient as any, "run-1", meal()));
  assert.equal(successful.outcome, "imported");
  assert.deepEqual(successfulClient.calls.filter(({ sql }) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)).map(({ sql }) => sql), ["BEGIN", "COMMIT"]);
  assert.ok(successfulClient.suggestion, "supported metadata is stored for review");
  const suggestionInsert = successfulClient.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_metadata_suggestions"));
  assert.ok(suggestionInsert);
  assert.equal(suggestionInsert.values[1], null, "automatic suggestions have no fabricated admin actor");
  assert.equal(suggestionInsert.values[5], "rule_based");
  const suggestions = JSON.parse(String(suggestionInsert.values[2]));
  const evidence = JSON.parse(String(suggestionInsert.values[4]));
  assert.deepEqual(suggestions.allergens, ["fish", "shellfish"]);
  assert.deepEqual(suggestions.meal_type, ["Dinner"]);
  assert.equal(suggestions.cuisine, "Filipino");
  assert.equal(suggestions.region, "Ilocos Region");
  assert.match(evidence.allergens.reasoning, /unverified suggestion/i);
  assert.ok(evidence.allergens.evidence.some((item: string) => item.includes("patis")));
  const historyInsert = successfulClient.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_metadata_suggestion_history"));
  if (!historyInsert) throw new Error("Expected a suggestion history row.");
  assert.equal(historyInsert.values[1], null, "system suggestion history has no fabricated admin actor");
  assert.deepEqual(JSON.parse(String(historyInsert.values[2])), {
    fields: Object.keys(suggestions), source: "rule_based", evidence,
  });
  assert.deepEqual(successfulClient.currentMetadata.allergens, [], "suggestions do not modify imported classifications");
  const recipeInsert = successfulClient.calls.find(({ sql }) => sql.includes("INSERT INTO recipes"));
  if (!recipeInsert) throw new Error("Expected the recipe insert query.");
  assert.equal(recipeInsert.values[6], "unknown", "allergen status remains unknown");
  assert.equal(successfulClient.calls.some(({ sql: statement }) => statement.startsWith("UPDATE recipes")), false, "automatic enrichment does not alter the recipe record");
  const sourceInsert = successfulClient.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_import_sources"));
  if (!sourceInsert) throw new Error("Expected the source metadata insert query.");
  assert.deepEqual(JSON.parse(String(sourceInsert.values[4])), { area: null, category: "Miscellaneous", tags: [], youtube_url: null, source_url: null });
  const eventInsert = successfulClient.calls.find(({ sql }) => sql.includes("INSERT INTO recipe_import_events"));
  if (!eventInsert) throw new Error("Expected the import event insert query.");
  assert.equal(JSON.parse(String(eventInsert.values[6])).metadata_enrichment.status, "created");
  const sql = successfulClient.calls.map(({ sql: statement }) => statement);
  const recipeInsertIndex = sql.findIndex((statement) => statement.includes("INSERT INTO recipes ("));
  const sourceInsertIndex = sql.findIndex((statement) => statement.includes("INSERT INTO recipe_import_sources"));
  assert.ok(recipeInsertIndex < sourceInsertIndex);
  assert.ok(sourceInsertIndex < sql.indexOf("SAVEPOINT recipe_metadata_enrichment"));
  assert.ok(sql.indexOf("SAVEPOINT recipe_metadata_enrichment") < sql.findIndex((statement) => statement.includes("INSERT INTO recipe_metadata_suggestions")));
  assert.ok(sql.findIndex((statement) => statement.includes("recipe_vector_sync_jobs")) < sql.findIndex((statement) => statement.includes("INSERT INTO recipe_import_events")));

  const repeated = await withRecipeImportTransaction(successfulClient as any, () => importOneDetailed(successfulClient as any, "run-1", meal()));
  assert.equal(repeated.outcome, "duplicate");
  assert.equal(successfulClient.calls.filter(({ sql: statement }) => statement.includes("INSERT INTO recipe_metadata_suggestions")).length, 1, "repeated external IDs do not duplicate pending suggestions");
  assert.equal(successfulClient.calls.filter(({ sql: statement }) => statement.includes("recipe_vector_sync_jobs")).length, 1, "duplicates do not enqueue another vector sync");

  const noSuggestionClient = new ImportClientFake();
  const noSuggestion = await withRecipeImportTransaction(noSuggestionClient as any, () => importOneDetailed(noSuggestionClient as any, "run-2", meal({
    idMeal: "test-import-no-suggestions", strMeal: "Plain recipe", strArea: "Unknown", strIngredient1: "water", strMeasure1: "1 cup",
    strIngredient2: "neutral oil", strMeasure2: "1 teaspoon", strIngredient3: "", strMeasure3: "",
    strInstructions: "1. Mix gently.\n2. Cook until ready.",
  })));
  assert.equal(noSuggestion.outcome, "imported");
  assert.equal(noSuggestionClient.calls.some(({ sql: statement }) => statement.includes("INSERT INTO recipe_metadata_suggestions")), false);
  const noSuggestionEvent = noSuggestionClient.calls.find(({ sql: statement }) => statement.includes("INSERT INTO recipe_import_events"));
  if (!noSuggestionEvent) throw new Error("Expected an import event for a recipe with no suggestions.");
  assert.equal(JSON.parse(String(noSuggestionEvent.values[6])).metadata_enrichment.status, "no_suggestions");
  assert.ok(noSuggestionClient.calls.some(({ sql: statement }) => statement.includes("recipe_vector_sync_jobs")));

  const failureClient = new ImportClientFake();
  failureClient.failSuggestionInsert = true;
  const importedAfterEnrichmentFailure = await withRecipeImportTransaction(failureClient as any, () => importOneDetailed(failureClient as any, "run-3", meal({ idMeal: "test-import-enrichment-failure" })));
  assert.equal(importedAfterEnrichmentFailure.outcome, "imported", "enrichment failure does not reject a valid recipe");
  const failedEnrichmentSql = failureClient.calls.map(({ sql: statement }) => statement);
  assert.ok(failedEnrichmentSql.includes("ROLLBACK TO SAVEPOINT recipe_metadata_enrichment"));
  assert.ok(failedEnrichmentSql.includes("RELEASE SAVEPOINT recipe_metadata_enrichment"));
  assert.ok(failedEnrichmentSql.includes("COMMIT"), "valid import still commits after savepoint rollback");
  assert.ok(failedEnrichmentSql.some((statement) => statement.includes("recipe_vector_sync_jobs")), "vector queue write remains in the import transaction");
  const failureEvent = failureClient.calls.find(({ sql: statement }) => statement.includes("INSERT INTO recipe_import_events"));
  if (!failureEvent) throw new Error("Expected an import event after an enrichment failure.");
  const failureDetails = JSON.parse(String(failureEvent.values[6]));
  assert.equal(failureDetails.metadata_enrichment.status, "failed");
  assert.equal(failureDetails.metadata_enrichment.message.includes("do-not-log"), false, "enrichment errors do not log secret-like database text");

  const transactionFailureClient = new ImportClientFake();
  await assert.rejects(() => withRecipeImportTransaction(transactionFailureClient as any, async () => { throw new Error("recipe write failed"); }), /recipe write failed/);
  assert.deepEqual(transactionFailureClient.calls.map(({ sql: statement }) => statement), ["BEGIN", "ROLLBACK"]);

  const pendingCheckCalls: string[] = [];
  const pendingSuggestionClient = { query: async (statement: string) => {
    pendingCheckCalls.push(statement);
    if (statement.includes("FROM recipe_metadata_suggestions")) return { rows: [{ suggestion_id: "existing", status: "pending", suggestions: { allergens: ["fish"] } }] };
    return { rows: [{ allergens: [] }] };
  } } as any;
  const existing = await createRecipeMissingMetadataSuggestion(pendingSuggestionClient, "recipe-1", 17, "rule_based", { allergens: ["fish"] }, {
    allergens: { reasoning: "Explicit ingredient match.", evidence: ["patis"] },
  });
  assert.equal(existing.kind, "already_pending");
  assert.match(pendingCheckCalls[0], /FOR UPDATE/);
  assert.ok(pendingCheckCalls.findIndex((statement) => statement.includes("FROM recipe_metadata_suggestions")) > 0, "pending check follows the recipe row lock");
  assert.equal(pendingCheckCalls.some((statement) => statement.includes("INSERT INTO recipe_metadata_suggestions")), false);

  console.log("Recipe import metadata enrichment tests passed.");
};

run().catch((error) => { console.error(error); process.exitCode = 1; });
