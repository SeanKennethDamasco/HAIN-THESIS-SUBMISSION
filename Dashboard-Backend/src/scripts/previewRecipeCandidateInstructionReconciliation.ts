import dotenv from "dotenv";
import { Pool, type PoolClient, type QueryResult } from "pg";
import { buildCandidateInstructionPreview, type CandidatePreviewRow } from "../services/recipeCandidateInstructionReconciliationPreview";

dotenv.config();

const READ_ONLY_DATABASE_ENV = "RECIPE_CANDIDATE_PREVIEW_DATABASE_URL";
const PAGE_SIZE = 250;
const WRITE_TABLES = ["recipe_import_candidates", "recipes", "recipe_import_runs", "recipe_import_sources", "audit_logs"] as const;

export const resolvePreviewConnectionUrl = (env: NodeJS.ProcessEnv = process.env) => {
  const value = env[READ_ONLY_DATABASE_ENV];
  if (!value) throw new Error(`Missing ${READ_ONLY_DATABASE_ENV}; no DATABASE_URL fallback is allowed.`);
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`${READ_ONLY_DATABASE_ENV} must be a valid PostgreSQL URL.`); }
  if (!/^postgres(?:ql)?:$/.test(parsed.protocol) || !parsed.hostname || !parsed.username || !parsed.password || parsed.pathname.length < 2) {
    throw new Error(`${READ_ONLY_DATABASE_ENV} must identify a PostgreSQL account explicitly.`);
  }
  const regular = env.DATABASE_URL;
  if (regular) {
    try {
      const normal = new URL(regular);
      if (parsed.hostname === normal.hostname && parsed.port === normal.port && parsed.pathname === normal.pathname && parsed.username === normal.username) {
        throw new Error(`${READ_ONLY_DATABASE_ENV} must use a separate read-only database role.`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("separate read-only")) throw error;
      // A malformed regular DATABASE_URL is irrelevant: this utility never uses it.
    }
  }
  return value;
};

export const verifyReadOnlyRole = async (client: Pick<PoolClient, "query">) => {
  const identity = await client.query(
    `SELECT current_setting('transaction_read_only') AS transaction_read_only,
            r.rolsuper, r.rolcreatedb, r.rolcreaterole,
            has_table_privilege(current_user, 'public.recipe_import_candidates', 'SELECT') AS can_select_candidates,
            ${WRITE_TABLES.map((table) => `has_table_privilege(current_user, 'public.${table}', 'INSERT') AS can_insert_${table},
            has_table_privilege(current_user, 'public.${table}', 'UPDATE') AS can_update_${table},
            has_table_privilege(current_user, 'public.${table}', 'DELETE') AS can_delete_${table},
            has_table_privilege(current_user, 'public.${table}', 'TRUNCATE') AS can_truncate_${table}`).join(",\n            ")}
       FROM pg_roles r WHERE r.rolname = current_user`,
  );
  const role = identity.rows[0];
  if (!role || role.transaction_read_only !== "on" || role.rolsuper || role.rolcreatedb || role.rolcreaterole || !role.can_select_candidates) {
    throw new Error("The connection is not an approved read-only candidate-preview role.");
  }
  for (const table of WRITE_TABLES) {
    if (role[`can_insert_${table}`] || role[`can_update_${table}`] || role[`can_delete_${table}`] || role[`can_truncate_${table}`]) {
      throw new Error("The connection has write privileges on a protected recipe table.");
    }
  }
};

const loadCandidateRows = async (client: PoolClient) => {
  const rows: CandidatePreviewRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: QueryResult<CandidatePreviewRow> = await client.query<CandidatePreviewRow>(
      `SELECT c.candidate_id::text AS candidate_id, c.external_recipe_id, c.provider, c.status, c.reason,
              c.evaluation_result, c.reviewed_by, c.review_action, c.reviewed_at,
              c.promoted_recipe_id::text AS promoted_recipe_id, c.raw_candidate, c.normalized_candidate,
              (EXTRACT(EPOCH FROM c.updated_at) * 1000000)::bigint::text AS revision
         FROM public.recipe_import_candidates c
        WHERE c.provider = 'themealdb'
          AND (c.candidate_id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
          AND (c.reason = 'Recipe needs at least two instruction steps.'
               OR jsonb_array_length(CASE WHEN jsonb_typeof(c.normalized_candidate->'instructions') = 'array'
                                          THEN c.normalized_candidate->'instructions' ELSE '[]'::jsonb END) < 2
               OR c.raw_candidate->>'strInstructions' ~ E'\\r?\\n')
        ORDER BY c.candidate_id ASC LIMIT $2`,
      [cursor, PAGE_SIZE],
    );
    rows.push(...page.rows);
    if (page.rows.length < PAGE_SIZE) break;
    cursor = String(page.rows[page.rows.length - 1].candidate_id);
  }
  return rows;
};

export const runCandidateInstructionPreview = async (url = resolvePreviewConnectionUrl()) => {
  const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 8000 });
  let client: PoolClient | null = null;
  let transactionStarted = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionStarted = true;
    await verifyReadOnlyRole(client);
    const rows = await loadCandidateRows(client);
    const report = buildCandidateInstructionPreview(rows);
    await client.query("ROLLBACK");
    transactionStarted = false;
    return report;
  } catch (error) {
    if (client && transactionStarted) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
};

if (require.main === module) {
  runCandidateInstructionPreview(resolvePreviewConnectionUrl())
    .then((report) => process.stdout.write(`${JSON.stringify(report, null, 2)}\n`))
    .catch(() => {
      process.stderr.write("Preview aborted. Verify the dedicated read-only database role and candidate schema; no changes were made.\n");
      process.exitCode = 1;
    });
}
