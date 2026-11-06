// Recipe AI Normalization UI tests use a built local app and fully mocked APIs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";

if (!process.env.HAIN_TEST_BUILD || !process.env.HAIN_TEST_CHROMIUM) throw Error("Set HAIN_TEST_BUILD and HAIN_TEST_CHROMIUM");
const root = resolve(process.env.HAIN_TEST_BUILD);
let browser, server, base;
before(async () => {
  server = createServer(async (req, res) => {
    const path = resolve(root, "." + (new URL(req.url, "http://127.0.0.1").pathname === "/" ? "/index.html" : new URL(req.url, "http://127.0.0.1").pathname));
    if (!path.startsWith(root + sep)) return res.writeHead(403).end();
    const file = extname(path) ? path : resolve(root, "index.html");
    try { res.writeHead(200, { "content-type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" })[extname(file)] || "application/octet-stream" }); res.end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.HAIN_TEST_CHROMIUM, headless: true, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); if (server) await new Promise(done => server.close(done)); });

const recipeId = "22222222-2222-4222-8222-222222222222";
const normalizationId = "11111111-1111-4111-8111-111111111111";
const recipe = {
  recipe_id: recipeId, title: "Synthetic Official Recipe", cuisine: "Filipino", region: null, source: "official", food_image: null,
  cooking_time: null, servings: null, created_at: "2026-01-01T00:00:00Z", updated_at: null, archived_at: null, status: "approved",
  ingredients: [{ name: "Flour", quantity: 1, unit: "cup", preparation: null }], instructions: ["Mix flour."], allergens: [], dietary_tags: [],
  meal_type: [], course_type: [], food_category: [], reviewed_at: null, rejection_reason: null, recipe_no: null, ner: null, user_post_id: null,
  substitution: null, substitutions: [],
};
const pendingNormalization = {
  normalization_id: normalizationId, recipe_id: recipeId,
  original_values: { ingredients: recipe.ingredients, instructions: recipe.instructions, cooking_time: null, servings: null, substitutions: [] },
  proposed_values: { ingredients: recipe.ingredients, instructions: ["Sift the flour.", "Mix with water."], cooking_time: "20", servings: "2", substitutions: [] },
  changes: ["Clarified the cooking steps."], warnings: ["Check the proposed instructions."], status: "pending", created_at: "2026-11-01T00:00:00Z",
  metadata_suggestion_id: null,
};

test("recipe detail prioritizes readable content and collapses technical metadata", async () => {
  const { context, page, unexpected } = await openRecipe();
  try {
    await page.locator("tbody tr").first().click();
    const dialog = page.getByRole("dialog", { name: "Recipe Record Detail" });
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "Synthetic Official Recipe" }).waitFor();
    await dialog.getByRole("region", { name: "Ingredients" }).getByText("Flour", { exact: false }).waitFor();
    await dialog.getByRole("region", { name: "Instructions" }).getByText("Mix flour.").waitFor();
    const technical = dialog.locator("details").first();
    assert.equal(await technical.getAttribute("open"), null, "technical metadata starts collapsed");
    assert.equal(await technical.getByText("Recipe ID", { exact: true }).isVisible().catch(() => false), false);
    await technical.locator(":scope > summary").click();
    await technical.getByText("Recipe ID", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Edit Metadata" }).waitFor();
    await dialog.getByRole("button", { name: "Archive Recipe" }).waitFor();
    assert.deepEqual(unexpected, []);
  } finally { await context.close(); }
});

async function openRecipe({ source = "official", mode = "success" } = {}) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const calls = [], unexpected = [];
  const state = { source, mode, decision: null, generated: false };
  const token = "e30." + Buffer.from(JSON.stringify({ id: 7, role: "admin", first_name: "Synthetic", exp: 4102444800 })).toString("base64url") + ".fixture";
  await context.addInitScript(({ token }) => {
    localStorage.setItem("token", token); localStorage.setItem("token_expiry", String(Date.now() + 3600000)); localStorage.setItem("hain-admin-active-view", "recipes");
  }, { token });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === base && !url.pathname.startsWith("/api/") && !["fetch", "xhr"].includes(request.resourceType())) return route.continue();
    if (request.resourceType() !== "fetch" && request.resourceType() !== "xhr") return route.abort("blockedbyclient");
    const respond = (body, status = 200) => route.fulfill({ status, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "content-type": "application/json" }, body: JSON.stringify(body) });
    const path = url.pathname;
    calls.push({ method: request.method(), path, body: request.postDataJSON?.(), authorization: request.headers().authorization });
    if (request.method() === "OPTIONS") return respond({});
    if (path.endsWith("/session-status")) return respond({ active: true });
    if (path === "/api/reports") return respond({ reports: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } });
    if (path === "/api/recipes" || path === "/api/recipes/") return respond({ recipes: [{ ...recipe, source: state.source }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 }, summary: { total: 1, active: 1, archived: 0 } });
    if (path === `/api/recipes/${recipeId}/normalizations/generate` && request.method() === "POST") {
      if (state.mode === "failure") return respond({ message: "Synthetic normalizer unavailable." }, 503);
      state.generated = true;
      return respond({ normalization: pendingNormalization, warnings: pendingNormalization.warnings }, 201);
    }
    if (path === `/api/recipes/${recipeId}/normalizations`) return respond({ normalizations: state.decision ? [{ ...pendingNormalization, status: state.decision }] : state.generated ? [pendingNormalization] : [], enabled: true });
    if (path === `/api/recipes/normalizations/${normalizationId}/approve` && request.method() === "POST") { state.decision = "approved"; return respond({ success: true, status: "approved", fields: ["ingredients", "instructions"], metadataFields: [], skippedMetadata: [], allergensPending: false }); }
    if (path === `/api/recipes/normalizations/${normalizationId}/reject` && request.method() === "POST") { state.decision = "rejected"; return respond({ success: true, status: "rejected", fields: [], metadataFields: [], skippedMetadata: [], allergensPending: false }); }
    if (path === `/api/recipes/${recipeId}`) return respond({ recipe: { ...recipe, source: state.source } });
    if (path.startsWith("/api/recipes/metadata-suggestions")) return respond({ suggestions: [] });
    unexpected.push(`${request.method()} ${path}`);
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage(); page.setDefaultTimeout(6000); await page.goto(base);
  return { context, page, calls, state, unexpected };
}

test("official recipe normalization reviews a staged proposal and calls matching APIs", async () => {
  const { context, page, calls, state, unexpected } = await openRecipe();
  try {
    await page.locator("tbody tr").first().click();
    const panel = page.getByRole("region", { name: "AI recipe normalization" });
    try { await panel.getByText("AI Recipe Normalization").waitFor(); }
    catch (error) { console.error("RECIPE NORMALIZATION DEBUG", JSON.stringify({ url: page.url(), text: (await page.locator("body").innerText()).slice(0, 1800), calls, unexpected })); throw error; }
    await panel.getByRole("button", { name: "Normalize with AI Agent" }).click();
    await panel.getByText("Sift the flour.").waitFor();
    await panel.getByText("Check the proposed instructions.").waitFor();
    await page.getByText("Metadata Suggestions").waitFor();
    await page.getByRole("button", { name: "Candidate Review", exact: true }).waitFor();
    await panel.getByRole("button", { name: "Approve & apply" }).click();
    try { await panel.getByRole("status").filter({ hasText: "Normalized recipe applied" }).waitFor(); }
    catch (error) { console.error("RECIPE NORMALIZATION APPROVAL DEBUG", JSON.stringify({ text: await panel.innerText(), calls, state, unexpected })); throw error; }
    assert.ok(calls.some(call => call.method === "GET" && call.path === `/api/recipes/${recipeId}/normalizations`));
    assert.ok(calls.some(call => call.method === "POST" && call.path === `/api/recipes/${recipeId}/normalizations/generate`));
    const approval = calls.find(call => call.method === "POST" && call.path === `/api/recipes/normalizations/${normalizationId}/approve`);
    assert.deepEqual(approval.body, {});
    assert.match(approval.authorization, /^Bearer /);
    assert.ok(calls.some(call => call.method === "GET" && call.path === `/api/recipes/${recipeId}`), "approval refreshes the selected recipe details");
    assert.equal(state.decision, "approved");
    assert.deepEqual(unexpected, []);
  } finally { await context.close(); }
});

test("review rejection preserves the recipe and reports the decision", async () => {
  const { context, page, calls, state, unexpected } = await openRecipe();
  try {
    await page.locator("tbody tr").first().click();
    const panel = page.getByRole("region", { name: "AI recipe normalization" });
    await panel.getByRole("button", { name: "Normalize with AI Agent" }).click();
    await panel.getByText("Sift the flour.").waitFor();
    await panel.getByRole("button", { name: "Reject" }).click();
    await panel.getByRole("status").filter({ hasText: "Normalization rejected. The recipe was not changed." }).waitFor();
    assert.ok(calls.some(call => call.method === "POST" && call.path === `/api/recipes/normalizations/${normalizationId}/reject` && /^Bearer /.test(call.authorization)));
    assert.equal(state.decision, "rejected");
    assert.deepEqual(unexpected, []);
  } finally { await context.close(); }
});

test("AI normalization errors are visible and user-authored recipes cannot be normalized", async () => {
  const failed = await openRecipe({ mode: "failure" });
  try {
    await failed.page.locator("tbody tr").first().click();
    const panel = failed.page.getByRole("region", { name: "AI recipe normalization" });
    try { await panel.getByRole("button", { name: "Normalize with AI Agent" }).click(); }
    catch (error) { console.error("RECIPE NORMALIZATION FAILURE DEBUG", JSON.stringify({ url: failed.page.url(), text: (await failed.page.locator("body").innerText()).slice(0, 1800), calls: failed.calls, unexpected: failed.unexpected })); throw error; }
    await panel.getByText("Synthetic normalizer unavailable.").waitFor();
    assert.equal(failed.calls.some(call => call.method === "POST" && call.path.endsWith("/normalizations/generate")), true);
    assert.deepEqual(failed.unexpected, []);
  } finally { await failed.context.close(); }

  const community = await openRecipe({ source: "community" });
  try {
    await community.page.locator("tbody tr").first().click();
    const panel = community.page.getByRole("region", { name: "AI recipe normalization" });
    const button = panel.getByRole("button", { name: "Normalize with AI Agent" });
    await button.waitFor();
    assert.equal(await button.isDisabled(), true);
    await panel.getByText("Only official recipes can be normalized.").waitFor();
    assert.equal(community.calls.some(call => call.method === "POST" && call.path.endsWith("/normalizations/generate")), false);
    assert.deepEqual(community.unexpected, []);
  } finally { await community.context.close(); }
});
