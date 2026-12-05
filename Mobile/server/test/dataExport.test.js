// Data export — only categories the app knows about are exported, and the
// email address shown back to the user is masked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportFileName, maskEmail, pickModuleKeys } from "../src/utils/dataExportHelpers.js";

const ALLOWED = ["profile", "posts", "pantry"];

test("only known categories are exported, once each, in app order", () => {
  assert.deepEqual(pickModuleKeys(["pantry", "profile", "pantry"], ALLOWED), ["profile", "pantry"]);
  assert.deepEqual(pickModuleKeys(["users", "password_hash", "posts"], ALLOWED), ["posts"]);
  assert.deepEqual(pickModuleKeys([1, null, { key: "posts" }], ALLOWED), []);
});

test("a missing or malformed selection exports nothing", () => {
  assert.deepEqual(pickModuleKeys(undefined, ALLOWED), []);
  assert.deepEqual(pickModuleKeys("posts", ALLOWED), []);
  assert.deepEqual(pickModuleKeys([], ALLOWED), []);
});

test("export file is named after the day it was made", () => {
  assert.equal(exportFileName(new Date("2026-10-10T08:00:00Z")), "hain-data-2026-10-10.json");
});

test("email addresses are masked", () => {
  assert.equal(maskEmail("ryan@gmail.com"), "r***@gmail.com");
  assert.equal(maskEmail("not-an-email"), "");
  assert.equal(maskEmail(null), "");
});
