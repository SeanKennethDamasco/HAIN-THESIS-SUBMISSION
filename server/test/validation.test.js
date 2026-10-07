// Account input validation and the shared in-memory cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getEmailDomain,
  isValidEmail,
  normalizeEmail,
  sanitizeText,
} from "../src/utils/validation.js";
import { containsBlockedWord } from "../src/utils/blockedWords.js";
import { createTtlCache } from "../src/utils/ttlCache.js";

test("emails are normalized and validated", () => {
  assert.equal(normalizeEmail("  Juan@Gmail.COM "), "juan@gmail.com");
  assert.equal(isValidEmail("juan@gmail.com"), true);
  assert.equal(isValidEmail("juan@gmail"), false);
  assert.equal(isValidEmail("not an email"), false);
  assert.equal(getEmailDomain("Juan@Gmail.com"), "gmail.com");
  assert.equal(getEmailDomain("bad"), null);
});

test("control characters are stripped from text", () => {
  assert.equal(sanitizeText("  hello\u0000 "), "hello");
  assert.equal(sanitizeText(null), "");
});

test("blocked-word check passes normal food names", () => {
  assert.equal(containsBlockedWord("Chicken Adobo"), false);
});

test("ttl cache returns values until they expire and caps its size", () => {
  const cache = createTtlCache({ ttlMs: 60_000, maxEntries: 2 });
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.get("a"), 1);
  cache.set("c", 3); // evicts the least recently used ("b")
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("c"), 3);

  const expired = createTtlCache({ ttlMs: -1 });
  expired.set("x", 1);
  assert.equal(expired.get("x"), undefined);
});
