import { Pool } from "pg";

/** Fail-closed connection guard for isolated recipe database integration fixtures. */
export const APPROVED_RECIPE_TEST_TARGET = Object.freeze({
  host: "127.0.0.1",
  port: "5432",
  database: "hain_admin_c3_test",
  username: "hain_c3_test_runner",
});

export class RecipeTestDatabaseGuardError extends Error {
  constructor(message: string) { super(message); this.name = "RecipeTestDatabaseGuardError"; }
}

const parseUrl = (value: string, fieldName: string): URL => {
  try { return new URL(value); }
  catch { throw new RecipeTestDatabaseGuardError(`${fieldName} must be a valid PostgreSQL URL.`); }
};
const identity = (url: URL) => `${url.hostname.toLowerCase()}:${url.port || "5432"}${url.pathname}`;

/** Validate before constructing a pool or importing code that can connect. */
export const getRecipeTestDatabaseUrl = (env: NodeJS.ProcessEnv = process.env): string => {
  const value = env.TEST_DATABASE_URL;
  if (!value) throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL is required; integration tests never fall back to DATABASE_URL.");
  if (env.NODE_ENV === "production") throw new RecipeTestDatabaseGuardError("Recipe database integration tests are disabled in production mode.");
  if (value === env.DATABASE_URL) throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL must not equal DATABASE_URL.");

  const url = parseUrl(value, "TEST_DATABASE_URL");
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL must use PostgreSQL.");
  let username = "";
  try { username = decodeURIComponent(url.username); }
  catch { throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL has an invalid username."); }
  if (url.hostname.toLowerCase() !== APPROVED_RECIPE_TEST_TARGET.host || url.port !== APPROVED_RECIPE_TEST_TARGET.port ||
      url.pathname !== `/${APPROVED_RECIPE_TEST_TARGET.database}` || username !== APPROVED_RECIPE_TEST_TARGET.username || !url.password) {
    throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL does not match the approved local recipe test database identity.");
  }
  if (url.search || url.hash) throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL query parameters and fragments are not allowed.");

  if (env.DATABASE_URL) {
    const normalUrl = parseUrl(env.DATABASE_URL, "DATABASE_URL");
    if (identity(normalUrl) === identity(url)) throw new RecipeTestDatabaseGuardError("TEST_DATABASE_URL resolves to the same host and database as DATABASE_URL.");
  }
  return value;
};
/** Construct a local-only pool after URL validation; local disposable PG uses no TLS. */
export const createRecipeTestPool = (env: NodeJS.ProcessEnv = process.env): Pool =>
  new Pool({ connectionString: getRecipeTestDatabaseUrl(env), ssl: false, max: 1 });

export interface DatabaseIdentityRow { database: string; role: string; host: string | null; port: number }
export interface DatabaseIdentityQuery { query(sql: string): Promise<{ rows: DatabaseIdentityRow[] }> }

/** Read-only server identity check; call before BEGIN or any fixture writes. */
export const assertRecipeTestDatabaseIdentity = async (client: DatabaseIdentityQuery): Promise<void> => {
  const result = await client.query(
    `SELECT current_database() AS database, current_user AS role,
            inet_server_addr()::text AS host, inet_server_port() AS port`,
  );
  const actual = result.rows[0];
  if (!actual || actual.database !== APPROVED_RECIPE_TEST_TARGET.database || actual.role !== APPROVED_RECIPE_TEST_TARGET.username ||
      actual.host !== APPROVED_RECIPE_TEST_TARGET.host || Number(actual.port) !== Number(APPROVED_RECIPE_TEST_TARGET.port)) {
    throw new RecipeTestDatabaseGuardError("Connected PostgreSQL identity does not match the approved local recipe test database.");
  }
};
