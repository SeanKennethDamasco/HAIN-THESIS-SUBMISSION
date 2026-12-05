import dotenv from "dotenv";
import pool from "../db/neon";
import { runTheMealDbImport } from "../services/recipeImport";

dotenv.config();

runTheMealDbImport("manual")
  .then((result) => {
    if (!result) {
      console.log("A TheMealDB import is already running; no batch was started.");
      return;
    }
    console.log("TheMealDB import completed:", result);
  })
  .catch((error) => {
    console.error("TheMealDB import failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
