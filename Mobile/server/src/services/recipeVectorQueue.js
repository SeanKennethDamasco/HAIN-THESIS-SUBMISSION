export async function enqueueRecipeVectorSync(recipeId, executor) {
  const database = executor || await import("../../db.js");
  await database.query(
    `INSERT INTO recipe_vector_sync_jobs (recipe_id)
     VALUES ($1)
     ON CONFLICT (recipe_id) DO UPDATE
       SET generation = recipe_vector_sync_jobs.generation + 1,
           next_attempt_at = NOW(),
           updated_at = NOW()`,
    [recipeId],
  );
}
