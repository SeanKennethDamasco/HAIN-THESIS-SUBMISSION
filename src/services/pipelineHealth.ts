// Read-only signals for the System Health page: server process, recipe import,
// vector sync queue, and moderation backlog. Every query is a SELECT and each
// signal is null when its table is missing, so older databases still render.
import pool from "../db/neon";
import { getAutomationSetting } from "../moderation/automationConfig";

/** Vector jobs with this many failed attempts are reported as failing. */
export const VECTOR_FAILING_ATTEMPTS = 3;

export interface PipelineHealth {
  server: { uptimeSeconds: number; moderationPollerEnabled: boolean };
  recipeImport: {
    lastRun: { status: string; target: string | null; startedAt: string | null; completedAt: string | null; imported: number } | null;
  } | null;
  vectorSync: { pending: number; failing: number; oldestPendingAt: string | null } | null;
  moderation: { pendingPosts: number; oldestPendingAt: string | null } | null;
}

type QueryRow = Record<string, unknown>;
type Query = (sql: string, params?: unknown[]) => Promise<{ rows: QueryRow[] }>;

const exists = async (query: Query, table: string) => {
  const result = await query(`SELECT to_regclass($1) IS NOT NULL AS present`, [`public.${table}`]);
  return result.rows[0]?.present === true;
};

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : typeof value === "string" ? value : null);

export const loadPipelineHealth = async (
  query: Query = (sql, params) => pool.query<QueryRow>(sql, params ? Array.from(params) : []),
  uptimeSeconds = Math.round(process.uptime()),
): Promise<PipelineHealth> => {
  const safe = async <T>(load: () => Promise<T>): Promise<T | null> => {
    try {
      return await load();
    } catch (error) {
      console.error("Pipeline health signal failed:", error instanceof Error ? error.message : error);
      return null;
    }
  };

  const [recipeImport, vectorSync, moderation] = await Promise.all([
    safe(async () => {
      if (!(await exists(query, "recipe_import_runs"))) return null;
      const row = (await query(
        `SELECT status, import_target, started_at, completed_at, imported_count
           FROM recipe_import_runs ORDER BY started_at DESC LIMIT 1`,
      )).rows[0];
      return {
        lastRun: row
          ? { status: String(row.status), target: typeof row.import_target === "string" ? row.import_target : null, startedAt: iso(row.started_at), completedAt: iso(row.completed_at), imported: Number(row.imported_count ?? 0) }
          : null,
      };
    }),
    safe(async () => {
      if (!(await exists(query, "recipe_vector_sync_jobs"))) return null;
      const row = (await query(
        `SELECT COUNT(*)::int AS pending,
                COUNT(*) FILTER (WHERE attempts >= $1 AND last_error IS NOT NULL)::int AS failing,
                MIN(created_at) AS oldest
           FROM recipe_vector_sync_jobs
          WHERE completed_generation < generation`,
        [VECTOR_FAILING_ATTEMPTS],
      )).rows[0] ?? {};
      return { pending: Number(row.pending ?? 0), failing: Number(row.failing ?? 0), oldestPendingAt: iso(row.oldest) };
    }),
    safe(async () => {
      if (!(await exists(query, "posts"))) return null;
      const row = (await query(
        `SELECT COUNT(*)::int AS pending, MIN(created_at) AS oldest
           FROM posts WHERE UPPER(status::text) = 'PENDING'`,
      )).rows[0] ?? {};
      return { pendingPosts: Number(row.pending ?? 0), oldestPendingAt: iso(row.oldest) };
    }),
  ]);

  return {
    server: { uptimeSeconds, moderationPollerEnabled: getAutomationSetting(process.env.AUTO_MODERATION_ENABLED) === "enabled" },
    recipeImport,
    vectorSync,
    moderation,
  };
};
