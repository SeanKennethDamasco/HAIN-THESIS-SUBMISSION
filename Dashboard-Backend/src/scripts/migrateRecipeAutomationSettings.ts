import fs from "fs";
import path from "path";
import pool from "../db/neon";

const main = async () => {
  const sql = fs.readFileSync(path.resolve(__dirname, "../../sql/015_recipe_automation_settings.sql"), "utf8");
  await pool.query(sql);
  console.log("Recipe automation settings migration complete.");
  await pool.end();
};

main().catch(async (error) => { console.error(error); await pool.end(); process.exit(1); });
