import fs from "fs";
import path from "path";
import pool from "../db/neon";

const main = async () => {
  const sql = fs.readFileSync(path.resolve(__dirname, "../../sql/016_targeted_recipe_imports.sql"), "utf8");
  await pool.query(sql);
  console.log("Targeted recipe-import migration complete.");
  await pool.end();
};

main().catch(async (error) => { console.error(error); await pool.end(); process.exit(1); });
