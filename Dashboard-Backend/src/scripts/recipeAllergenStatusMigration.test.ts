import assert from "node:assert/strict";
import fs from "fs";
import path from "path";

const sql = fs.readFileSync(path.resolve(__dirname, "../../sql/017_recipe_allergen_status.sql"), "utf8");

assert.match(sql, /ADD COLUMN IF NOT EXISTS allergen_status/i);
assert.match(sql, /SET allergen_status = 'unknown'\s+WHERE allergen_status IS NULL/i);
assert.match(sql, /ALTER COLUMN allergen_status SET DEFAULT 'unknown'/i);
assert.match(sql, /ALTER COLUMN allergen_status SET NOT NULL/i);
assert.match(sql, /recipes_allergen_status_check/i);
assert.match(sql, /allergen_status IN \('unknown', 'reviewed'\)/i);

console.log("Recipe allergen-status migration safety tests passed.");
