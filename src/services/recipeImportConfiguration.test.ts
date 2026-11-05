import assert from "node:assert/strict";
import {
  CatalogUnavailableError,
  ImportConfigurationError,
  MAX_CONFIGURED_TARGETS,
  MAX_ENABLED_TARGETS,
  batchSizeForTarget,
  enabledTargetsByPriority,
  selectConfiguredTarget,
  validateConfigurationAgainstState,
  validateRecipeImportConfigurationUpdate,
} from "./recipeImportConfiguration";
import type { ProviderTarget } from "./recipeProvider";

const valid = {
  defaultBatchSize: 5,
  targets: [
    { target: "breakfast", enabled: true, priority: 30, batchSize: null },
    { target: "vegetarian", enabled: false, priority: 40, batchSize: 2 },
    { target: "vegan", enabled: true, priority: 10, batchSize: 7 },
    { target: "filipino", enabled: true, priority: 20, batchSize: null },
  ],
};

const main = async () => {
  // Legacy four-target behavior is unchanged.
  const configuration = validateRecipeImportConfigurationUpdate(valid);
  assert.deepEqual(enabledTargetsByPriority(configuration.targets).map((target) => target.target), ["vegan", "filipino", "breakfast"]);
  assert.equal(selectConfiguredTarget(configuration.targets, 1).target?.target, "filipino");
  assert.equal(selectConfiguredTarget(configuration.targets, 5).target?.target, "breakfast");
  assert.equal(selectConfiguredTarget(configuration.targets, 0, "vegetarian").target, null);
  assert.equal(batchSizeForTarget(configuration.targets[2], configuration.defaultBatchSize), 7);
  assert.equal(batchSizeForTarget(configuration.targets[0], configuration.defaultBatchSize), 5);
  assert.equal(selectConfiguredTarget(configuration.targets.map((target) => ({ ...target, enabled: false })), 0).target, null);
  // A requested legacy target also matches its canonical key, and vice versa.
  assert.equal(selectConfiguredTarget(configuration.targets, 0, "area:Filipino").target?.target, "filipino");

  assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, defaultBatchSize: 26 }), /defaultBatchSize/);
  assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: valid.targets.map((target) => ({ ...target, priority: 1 })) }), /unique priority/);
  assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: [...valid.targets.slice(0, 3), { ...valid.targets[3], target: "unknown" }] }), /Unknown import target/);
  assert.throws(() => validateRecipeImportConfigurationUpdate({ ...valid, targets: [] }), /non-empty/);

  // Category and area keys are accepted next to the legacy targets.
  const withNew = validateRecipeImportConfigurationUpdate({
    ...valid,
    targets: [...valid.targets, { target: "category:Seafood", enabled: true, priority: 50, batchSize: 3 }, { target: "area:France", enabled: false, priority: 60, batchSize: null }],
  });
  assert.equal(withNew.targets.length, 6);

  // Rejections: ingredient (not selectable yet), malformed keys, batch > 25, alias duplicates, limits.
  const extra = (target: Record<string, unknown>) => ({ ...valid, targets: [...valid.targets, { enabled: true, priority: 70, batchSize: null, ...target }] });
  assert.throws(() => validateRecipeImportConfigurationUpdate(extra({ target: "ingredient:chicken" })), /must be a category or area target/);
  for (const bad of ["Seafood", "category:", "category:Sea:food", "CATEGORY:Beef", "dish:Adobo", " vegan", 42, null]) {
    assert.throws(() => validateRecipeImportConfigurationUpdate(extra({ target: bad })), ImportConfigurationError, `malformed ${JSON.stringify(bad)}`);
  }
  assert.throws(() => validateRecipeImportConfigurationUpdate(extra({ target: "category:Beef", batchSize: 26 })), /batchSize/);
  assert.throws(() => validateRecipeImportConfigurationUpdate(extra({ target: "category:Breakfast" })), /only once/, "alias and canonical key are the same target");
  const manyEnabled = Array.from({ length: MAX_ENABLED_TARGETS + 1 }, (_, i) => ({ target: `category:C${i}`, enabled: true, priority: i + 1, batchSize: null }));
  assert.throws(() => validateRecipeImportConfigurationUpdate({ defaultBatchSize: 5, targets: manyEnabled }), new RegExp(`more than ${MAX_ENABLED_TARGETS} enabled`));
  const tooMany = Array.from({ length: MAX_CONFIGURED_TARGETS + 1 }, (_, i) => ({ target: `area:A${i}`, enabled: false, priority: i + 1, batchSize: null }));
  assert.throws(() => validateRecipeImportConfigurationUpdate({ defaultBatchSize: 5, targets: tooMany }), new RegExp(`exceed ${MAX_CONFIGURED_TARGETS}`));

  // State checks: existing targets cannot be removed (disable instead).
  const existing = valid.targets.map(({ target }) => ({ target }));
  const noCatalog = async (): Promise<ProviderTarget[]> => { throw new Error("catalog must not be loaded"); };
  await assert.rejects(
    validateConfigurationAgainstState(validateRecipeImportConfigurationUpdate({ ...valid, targets: valid.targets.slice(0, 3) }), existing, noCatalog),
    /cannot be removed; disable them instead: filipino/,
  );
  // Re-saving existing targets never loads the catalog, even if it is down.
  await validateConfigurationAgainstState(validateRecipeImportConfigurationUpdate(valid), existing, noCatalog);
  // Existing legacy targets keep their stored spelling so cursors still match.
  const respelled = await validateConfigurationAgainstState(
    validateRecipeImportConfigurationUpdate({ ...valid, targets: valid.targets.map((t) => (t.target === "filipino" ? { ...t, target: "area:Filipino" } : t)) }),
    existing, noCatalog,
  );
  assert.ok(respelled.targets.some((t) => t.target === "filipino"));

  // New targets are checked against the provider catalog.
  const catalog: ProviderTarget[] = [
    { key: "category:Seafood", kind: "category", value: "Seafood", label: "Seafood", candidateCount: 84 },
    { key: "area:France", kind: "area", value: "France", label: "France", candidateCount: 28 },
    { key: "area:Atlantis", kind: "area", value: "Atlantis", label: "Atlantis", candidateCount: 0 },
  ];
  const accepted = await validateConfigurationAgainstState(withNew, existing, async () => catalog);
  assert.deepEqual(accepted.targets.slice(4).map((t) => t.target), ["category:Seafood", "area:France"]);
  await assert.rejects(validateConfigurationAgainstState(validateRecipeImportConfigurationUpdate(extra({ target: "category:Pizza" })), existing, async () => catalog), /not offered by the provider/);
  await assert.rejects(validateConfigurationAgainstState(validateRecipeImportConfigurationUpdate(extra({ target: "area:Atlantis" })), existing, async () => catalog), /has no recipes/);
  await assert.rejects(
    validateConfigurationAgainstState(validateRecipeImportConfigurationUpdate(extra({ target: "category:Seafood" })), existing, async () => { throw new Error("down"); }),
    CatalogUnavailableError,
  );

  console.log("Recipe import configuration tests passed.");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
