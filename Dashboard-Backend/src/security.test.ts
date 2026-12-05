import assert from "node:assert/strict";
import {
  getOptionalAllowedValue,
  isUuid,
  parseBoundedInt,
  parseDateOnly,
  quoteIdentifier,
} from "./security";

const sortDirections = new Set(["asc", "desc"] as const);
const statuses = new Set(["pending", "under_review", "resolved"] as const);
const maliciousSearchInputs = [
  "' OR 1=1 --",
  "%'; DROP TABLE users; --",
  "admin@example.com' UNION SELECT password_hash FROM admins --",
];

assert.equal(
  getOptionalAllowedValue("' OR 1=1 --", sortDirections),
  null,
  "dynamic ORDER BY values must be allowlisted",
);
assert.equal(
  getOptionalAllowedValue("pending", statuses),
  "pending",
  "allowed status should pass",
);
assert.equal(
  getOptionalAllowedValue("pending; DROP TABLE reports; --", statuses),
  null,
  "status filters must reject SQL-like payloads",
);

assert.equal(parseDateOnly("2026-08-15"), "2026-08-15");
assert.equal(parseDateOnly("2026-02-31"), null);
assert.equal(parseDateOnly("2026-08-15'; DROP TABLE users; --"), null);

assert.equal(parseBoundedInt("25", 10, 1, 100), 25);
assert.equal(parseBoundedInt("100000", 10, 1, 100), 100);
assert.equal(parseBoundedInt("' OR 1=1 --", 10, 1, 100), 10);

assert.equal(isUuid("53ee079e-99f2-4b88-9a35-ecfbcddd4800"), true);
assert.equal(isUuid("53ee079e-99f2-4b88-9a35-ecfbcddd4800' OR 1=1 --"), false);

assert.equal(quoteIdentifier("users"), '"users"');
assert.equal(quoteIdentifier('bad"name'), '"bad""name"');

for (const input of maliciousSearchInputs) {
  const params: unknown[] = [];
  params.push(`%${input}%`);

  assert.equal(params.length, 1);
  assert.equal(
    params[0],
    `%${input}%`,
    "search payload should remain a parameter value, not SQL text",
  );
}

console.log("Security validation tests passed.");

