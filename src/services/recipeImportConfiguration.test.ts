import assert from "node:assert/strict";
import {
  batchSizeForTarget,
  enabledTargetsByPriority,
  selectConfiguredTarget,
  validateRecipeImportConfigurationUpdate,
} from "./recipeImportConfiguration";

const valid = {
  defaultBatchSize: 5,
  targets: [
    { target: "breakfast", enabled: true, priority: 30, batchSize: null },
    { target: "vegetarian", enabled: false, priority: 40, batchSize: 2 },
    { target: "vegan", enabled: true, priority: 10, batchSize: 7 },
    { target: "filipino", enabled: true, priority: 20, batchSize: null },
  ],
};

const configuration = validateRecipeImportConfigurationUpdate(valid);
assert.deepEqual(enabledTargetsByPriority(configuration.targets).map((target) => target.target), ["vegan", "filipino", "breakfast"]);
assert.equal(selectConfiguredTarget(configuration.targets, 1).target?.target, "filipino");
assert.equal(selectConfiguredTarget(configuration.targets, 5).target?.target, "breakfast");
assert.equal(selectConfiguredTarget(configuration.targets, 0, "vegetarian").target, null);
assert.equal(batchSizeForTarget(configuration.targets[2], configuration.defaultBatchSize), 7);
assert.equal(batchSizeForTarget(configuration.targets[0], configuration.defaultBatchSize), 5);
assert.equal(selectConfiguredTarget(configuration.targets.map((target) => ({ ...target, enabled: false })), 0).target, null);

assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, defaultBatchSize: 26 }), /defaultBatchSize/);
assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: valid.targets.slice(0, 3) }), /exactly once/);
assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: valid.targets.map((target) => ({ ...target, priority: 1 })) }), /unique priority/);
assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: [...valid.targets.slice(0, 3), { ...valid.targets[3], target: "unknown" }] }), /Unknown import target/);
console.log("Recipe import configuration tests passed.");
