import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import pool from "../db/neon";

dotenv.config();

const run = async () => {
  const sqlPath = path.resolve(__dirname, "../../sql/018_recipe_import_target_configuration.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
    console.log("Recipe import target-configuration migration complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Recipe import target-configuration migration failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
};

run();
