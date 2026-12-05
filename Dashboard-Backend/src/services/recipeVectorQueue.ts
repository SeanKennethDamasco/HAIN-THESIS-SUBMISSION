import { Pool, PoolClient } from "pg";

type Queryable = Pool | PoolClient;

/**
 * Coalesces any number of changes to a recipe into its latest vector-sync
 * generation. The worker always re-reads the recipe, so no stale payload is
 * stored in the queue.
 */
export const enqueueRecipeVectorSync = async (executor: Queryable, recipeId: string) => {
  await executor.query(
    `INSERT INTO recipe_vector_sync_jobs (recipe_id)
     VALUES ($1)
     ON CONFLICT (recipe_id) DO UPDATE
       SET generation = recipe_vector_sync_jobs.generation + 1,
           next_attempt_at = NOW(),
           updated_at = NOW()`,
    [recipeId],
  );
};
