import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const files = [
  "022_recipe_content_normalizations.sql",
  "023_recipe_content_normalization_allergens.sql",
  "024_recipe_import_target_keys.sql",
  "024_recipe_import_target_keys_rollback.sql",
  "025_recipe_desired_policies.sql",
  "026_recipe_import_candidates.sql",
];
const sql = Object.fromEntries(files.map((name) => [name, fs.readFileSync(path.resolve(__dirname, "../../sql", name), "utf8")]));
const combined = Object.values(sql).join("\n");

assert.equal(files.some((name) => name.includes("feed_ads_video")), false);
assert.equal(fs.existsSync(path.resolve(__dirname, "../../sql/022_feed_ads_video.sql")), false, "the cancelled Video Ads migration is excluded from this release branch");
assert.doesNotMatch(combined, /\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|TRUNCATE|DROP\s+(?:TABLE|COLUMN|SCHEMA))\b/i);
assert.match(sql["022_recipe_content_normalizations.sql"], /REFERENCES\s+recipes\(recipe_id\)\s+ON\s+DELETE\s+CASCADE/i);
assert.match(sql["023_recipe_content_normalization_allergens.sql"], /ALTER\s+TABLE\s+recipe_content_normalizations\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS/i);
assert.match(sql["024_recipe_import_target_keys.sql"], /ALTER\s+TABLE\s+recipe_import_target_configuration/i);
assert.match(sql["024_recipe_import_target_keys_rollback.sql"], /CHECK\s*\(target\s+IN\s*\('breakfast',\s*'vegetarian',\s*'vegan',\s*'filipino'\)\)/i);
assert.match(sql["025_recipe_desired_policies.sql"], /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+recipe_desired_policies/i);
assert.match(sql["026_recipe_import_candidates.sql"], /policy_id\s+UUID\s+NOT\s+NULL\s+REFERENCES\s+recipe_desired_policies\(policy_id\)\s+ON\s+DELETE\s+RESTRICT/i);
console.log("Recipe migration static checks passed.");
