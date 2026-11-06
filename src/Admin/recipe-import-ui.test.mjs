import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  configurationErrors,
  postManualImport,
  selectableCatalogTargets,
  targetLabel,
  targetStatusLabel,
  withSingleFlight,
} from "./recipeImportUiModel.ts";
import { parseDesiredPolicyResponse, parseSavedDraft } from "./recipeDesiredPolicyUiModel.ts";

const catalog = [
  { provider: "themealdb", key: "category:Seafood", kind: "category", label: "Seafood", candidateCount: 12, legacyKey: null, configured: false, enabled: false },
  { provider: "themealdb", key: "area:France", kind: "area", label: "France", candidateCount: 8, legacyKey: null, configured: false, enabled: false },
  { provider: "themealdb", key: "ingredient:salmon", kind: "ingredient", label: "Salmon", candidateCount: 4, legacyKey: null, configured: false, enabled: false },
  { provider: "themealdb", key: "category:Empty", kind: "category", label: "Empty", candidateCount: 0, legacyKey: null, configured: false, enabled: false },
];

const makeConfiguration = ({ count = 4, enabled = 4, batchSize = null } = {}) => ({
  defaultBatchSize: 5,
  defaultBatchSizeOverride: 5,
  targets: Array.from({ length: count }, (_, index) => ({
    target: index === 0 ? "breakfast" : `category:Target${index}`,
    enabled: index < enabled,
    priority: index + 1,
    batchSize,
  })),
});

test("null desired-policy response fails closed without dereferencing draft", () => {
  assert.equal(parseDesiredPolicyResponse(null), null);
  assert.equal(parseDesiredPolicyResponse(undefined), null);
  assert.deepEqual(parseDesiredPolicyResponse({ draft: null, active: null }), { draft: null, active: null });
});

test("null or malformed saved draft response is rejected safely", () => {
  assert.equal(parseSavedDraft(null), null);
  assert.equal(parseSavedDraft({ draft: null }), null);
  assert.deepEqual(parseSavedDraft({ draft: { version: 2 } }), { version: 2 });
});

test("picker only offers non-empty category and area catalog targets", () => {
  assert.deepEqual(selectableCatalogTargets(catalog).map(({ key }) => key), ["category:Seafood", "area:France"]);
  assert.deepEqual(selectableCatalogTargets([]), [], "an empty catalog produces an empty picker");
  assert.equal(targetLabel("breakfast"), "Breakfast");
  assert.equal(targetLabel("filipino"), "Filipino");
  assert.equal(targetLabel("category:Seafood", catalog), "Seafood");
  assert.equal(targetLabel("area:France", catalog), "France");
});

test("legacy and namespaced targets validate without changing configured keys", () => {
  assert.deepEqual(configurationErrors(makeConfiguration()), []);
  assert.equal(configurationErrors({ ...makeConfiguration(), targets: [{ target: "ingredient:salmon", enabled: true, priority: 1, batchSize: null }] }).length > 0, true);
  assert.equal(selectableCatalogTargets(catalog).some((target) => target.kind === "ingredient"), false);
});

test("configuration guards batch size and configured/enabled target limits", () => {
  assert.deepEqual(configurationErrors(makeConfiguration({ count: 40, enabled: 20 })), []);
  assert.match(configurationErrors(makeConfiguration({ count: 41, enabled: 20 })).join(" "), /40 targets/);
  assert.match(configurationErrors(makeConfiguration({ count: 21, enabled: 21 })).join(" "), /20 targets/);
  assert.match(configurationErrors(makeConfiguration({ batchSize: 26 })).join(" "), /batch size/);
  assert.match(configurationErrors({ ...makeConfiguration(), defaultBatchSize: 26 }).join(" "), /Global default/);
  const duplicate = makeConfiguration();
  duplicate.targets[1].target = "category:Breakfast";
  assert.match(configurationErrors(duplicate).join(" "), /only once/);
});

test("disabled, exhausted, and never-run states remain distinct", () => {
  assert.equal(targetStatusLabel(false, null, null), "Disabled");
  assert.equal(targetStatusLabel(true, "exhausted", "2026-01-01"), "Exhausted");
  assert.equal(targetStatusLabel(true, null, null), "Never run");
  assert.equal(targetStatusLabel(true, "success", "2026-01-01"), "Last run: success");
});

test("manual import sends the selected target only after caller confirmation and handles mocked results", async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 201, json: async () => ({ result: { imported: 2, duplicates: 1 } }) };
  };
  const result = await postManualImport("http://localhost:3001", "fake-test-token", "area:France", fakeFetch);
  assert.equal(result.exhausted, false);
  assert.deepEqual(JSON.parse(calls[0].options.body), { target: "area:France" });
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer fake-test-token");

  const exhausted = await postManualImport("http://localhost:3001", "fake-test-token", "breakfast", async () => ({
    ok: false, status: 409, json: async () => ({ reason: "no_new_candidates", result: { status: "exhausted" } }),
  }));
  assert.equal(exhausted.exhausted, true);
  await assert.rejects(postManualImport("http://localhost:3001", "fake-test-token", "vegan", async () => ({
    ok: false, status: 409, json: async () => ({ message: "A recipe import is already running." }),
  })), /already running/);
  await assert.rejects(postManualImport("http://localhost:3001", "fake-test-token", "", fakeFetch), /Choose a configured/);
  assert.equal(calls.length, 1, "a missing target must not send a request");
});

test("single-flight guard prevents repeated import submissions", async () => {
  const lock = { current: false };
  let release;
  let called = 0;
  const operation = () => { called += 1; return new Promise((resolve) => { release = resolve; }); };
  const first = withSingleFlight(lock, operation);
  const duplicate = await withSingleFlight(lock, operation);
  assert.equal(duplicate, undefined);
  assert.equal(called, 1);
  release("done");
  assert.equal(await first, "done");
  assert.equal(lock.current, false);
});

test("import UI requires a confirmation dialog and keeps layout responsive", async () => {
  const source = await readFile(new URL("./RecipeImportPanel.tsx", import.meta.url), "utf8");
  const recipes = await readFile(new URL("./Recipes.tsx", import.meta.url), "utf8");
  assert.match(source, /setConfirmOpen\(true\)/);
  assert.match(source, /role="dialog" aria-modal="true"/);
  assert.match(source, /Stage Candidates/);
  assert.doesNotMatch(source, /id="manual-import-target"/, "manual import must not duplicate the configured target picker");
  assert.match(source, /name="manual-import-target"/, "one configured target is selected through a single radio group");
  assert.match(source, /postManualImport\(API_URL, token, selectedImportTarget\)/, "the selected configured target is the one sent to the import API");
  assert.match(source, /!importTarget\?\.enabled \|\| !selectedImportTarget \|\| configurationDirty/, "manual import stays blocked for disabled targets and unsaved settings");
  assert.match(source, /activePolicyState !== "active"/, "manual import stays blocked until an active policy is confirmed");
  assert.match(source, /api\/recipe-desired-policy\//, "policy verification uses the JSON policy endpoint");
  assert.match(source, /Choose a new target to add once/, "provider targets are added once through configuration");
  assert.match(source, /importError \? <p role="alert"/);
  assert.match(source, /Ingredient targets are not supported yet/);
  assert.match(source, /Promise\.allSettled/);
  assert.match(source, /sm:grid-cols/);
  assert.doesNotMatch(source, /min-w-\[/);
  for (const tab of ['["recipes", "Recipes"]', '["import", "Import"]', '["taxonomy", "Taxonomy"]', '["candidate-review", "Candidate Review"]', '["review", "Metadata Review"]']) {
    assert.ok(recipes.includes(tab), `Recipes navigation includes ${tab}`);
  }
  assert.match(recipes, /activeRecipePanel === "recipes" \? \(/, "existing recipe list and detail remain under the Recipes section");
  assert.match(recipes, /RecipeMetadataReview token=\{token\}/, "metadata review stays available");
  assert.match(recipes, /RecipeImportCandidateReview token=\{token\}/, "candidate review is a first-class recipe section");
});
