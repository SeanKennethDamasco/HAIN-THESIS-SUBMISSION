import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import pool from "../db/neon";

dotenv.config();
const run = async () => {
  const sql = fs.readFileSync(path.resolve(__dirname, "../../sql/020_recipe_metadata_suggestion_evidence.sql"), "utf8");
  const client = await pool.connect();
  try {
    await client.query("BEGIN"); await client.query(sql); await client.query("COMMIT");
    console.log("Recipe metadata suggestion evidence migration complete.");
  } catch (error) {
    await client.query("ROLLBACK"); console.error("Recipe metadata suggestion evidence migration failed:", error); process.exitCode = 1;
  } finally { client.release(); await pool.end(); }
};
run();
