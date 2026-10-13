import { configuredImportBatchSize, runTheMealDbImport } from "./recipeImport";
import { getRecipeImportAutomation } from "./recipeAutomationSettings";

const parseIntervalMinutes = () => {
  const parsed = Number.parseInt(process.env.RECIPE_IMPORT_INTERVAL_MINUTES || "360", 10);
  return Number.isFinite(parsed) ? Math.max(5, Math.min(parsed, 7 * 24 * 60)) : 360;
};

export const startRecipeImportScheduler = () => {
  const intervalMinutes = parseIntervalMinutes();
  const execute = async () => {
    const automation = await getRecipeImportAutomation();
    if (!automation.enabled) return;
    const result = await runTheMealDbImport("scheduled");
      if (result) console.log("TheMealDB recipe import completed:", result);
  };

  console.log(`Recipe import scheduler ready: every ${intervalMinutes} minutes, batch size ${configuredImportBatchSize()}.`);
  if (process.env.RECIPE_IMPORT_RUN_ON_START?.trim().toLowerCase() === "true") {
    execute().catch((error) => console.error("TheMealDB recipe import failed:", error.message));
  }
  const timer = setInterval(() => execute().catch((error) => console.error("TheMealDB recipe import failed:", error.message)), intervalMinutes * 60 * 1000);
  timer.unref();
};
