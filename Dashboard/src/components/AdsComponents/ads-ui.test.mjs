import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  UNAVAILABLE_CAPABILITIES,
  actionCopy,
  activationBlock,
  adsEmptyMessage,
  buildAdsQuery,
  normalizeCapabilities,
} from "./adsModel.ts";

test("archive capabilities default to unavailable unless the server confirms them", () => {
  assert.deepEqual(normalizeCapabilities(null), UNAVAILABLE_CAPABILITIES);
  assert.deepEqual(normalizeCapabilities({}), UNAVAILABLE_CAPABILITIES);
  assert.equal(normalizeCapabilities({ archive: { available: "true" } }).archive.available, false);
  assert.deepEqual(normalizeCapabilities({ archive: { available: true } }), { archive: { available: true } });
});

test("archived ads cannot be activated until restored", () => {
  assert.equal(activationBlock({ status: "inactive" }), null);
  assert.match(activationBlock({ status: "archived" }) ?? "", /Restore this ad/);
});

test("list requests carry status, search, sorting, and pagination", () => {
  assert.deepEqual(Object.fromEntries(new URLSearchParams(buildAdsQuery({ status: "live", search: " promo ", sort: "priority", page: 3 }))), {
    status: "live", sort: "priority", page: "3", limit: "10", search: "promo",
  });
  assert.equal(new URLSearchParams(buildAdsQuery({ status: "all", search: "  ", sort: "newest", page: 1 })).has("search"), false);
});

test("messages describe ad actions and empty states", () => {
  assert.match(adsEmptyMessage({ status: "all", search: "" }), /New ad/);
  assert.equal(adsEmptyMessage({ status: "live", search: "" }), "No live ads right now.");
  assert.equal(adsEmptyMessage({ status: "live", search: "x" }), "No ads match your search.");
  assert.equal(actionCopy("delete", "Promo").danger, true);
  assert.match(actionCopy("unarchive", "Promo").message, /inactive/);
});

test("image upload remains routed through the authenticated Admin Server", async () => {
  const api = await readFile(new URL("./adsApi.ts", import.meta.url), "utf8");
  assert.doesNotMatch(api, /api_secret|CLOUDINARY_/);
  assert.match(api, /\$\{ADS_API_URL\}\/image/);
});
