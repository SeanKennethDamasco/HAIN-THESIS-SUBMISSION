import assert from "node:assert/strict";
import { assertRecipeTestDatabaseIdentity, getRecipeTestDatabaseUrl, RecipeTestDatabaseGuardError } from "./gateC2Database";

const main = async () => {
  const approved = "postgresql://hain_c3_test_runner:synthetic-password@127.0.0.1:5432/hain_admin_c3_test";
  assert.equal(getRecipeTestDatabaseUrl({ TEST_DATABASE_URL: approved }), approved);

  const rejected = [
  [{}, /TEST_DATABASE_URL is required/],
  [{ TEST_DATABASE_URL: "not a url" }, /valid PostgreSQL URL/],
  [{ TEST_DATABASE_URL: "postgres://user:pass@db.example/hain_admin_c3_test" }, /approved local/],
  [{ TEST_DATABASE_URL: "postgres://user:pass@ep-example.neon.tech/hain_admin_c3_test" }, /approved local/],
  [{ TEST_DATABASE_URL: approved.replace("127.0.0.1", "localhost") }, /approved local/],
  [{ TEST_DATABASE_URL: approved.replace(":5432/", ":5433/") }, /approved local/],
  [{ TEST_DATABASE_URL: approved.replace("hain_admin_c3_test", "neondb") }, /approved local/],
  [{ TEST_DATABASE_URL: approved.replace("hain_c3_test_runner", "neondb_owner") }, /approved local/],
  [{ TEST_DATABASE_URL: approved.replace(":synthetic-password", "") }, /approved local/],
  [{ TEST_DATABASE_URL: `${approved}?sslmode=require` }, /query parameters/],
  [{ TEST_DATABASE_URL: approved, DATABASE_URL: approved }, /must not equal DATABASE_URL/],
  [{ TEST_DATABASE_URL: approved, DATABASE_URL: approved.replace("hain_c3_test_runner:synthetic-password@", "other:other@") }, /same host and database/],
  [{ TEST_DATABASE_URL: approved, NODE_ENV: "production" }, /disabled in production/],
  ] as const;
  for (const [env, expected] of rejected) {
    assert.throws(() => getRecipeTestDatabaseUrl(env), (error) => error instanceof RecipeTestDatabaseGuardError && expected.test(error.message));
  }

  let identityQueries = 0;
  const validIdentity = { database: "hain_admin_c3_test", role: "hain_c3_test_runner", host: "127.0.0.1", port: 5432 };
  await assertRecipeTestDatabaseIdentity({ query: async (sql) => { identityQueries++; assert.match(sql, /^SELECT current_database\(\)/); return { rows: [validIdentity] }; } });
  await assert.rejects(assertRecipeTestDatabaseIdentity({ query: async () => ({ rows: [{ ...validIdentity, host: "10.0.0.5" }] }) }), /does not match/);
  assert.equal(identityQueries, 1);
  console.log("Recipe integration database guard tests passed.");
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
