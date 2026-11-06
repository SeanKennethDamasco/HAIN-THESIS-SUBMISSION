import test from "node:test";
import assert from "node:assert/strict";
import { parseUserTierDistribution } from "./userTierDistribution.ts";

test("counts and percentages use only free, basic, and pro tiers", () => {
  const distribution = parseUserTierDistribution({ free: "63", basic: 15, pro: 25, premium: 99, total: 999 });
  assert.deepEqual(distribution.counts, { free: 63, basic: 15, pro: 25 });
  assert.equal(distribution.total, 103);
  assert.deepEqual(distribution.percentages, { free: 61, basic: 15, pro: 24 });
  assert.equal(Object.values(distribution.percentages).reduce((sum, value) => sum + value, 0), 100);
});

test("an empty distribution returns zero counts and percentages", () => {
  assert.deepEqual(parseUserTierDistribution({ free: 0, basic: 0, pro: 0 }), {
    counts: { free: 0, basic: 0, pro: 0 }, total: 0,
    percentages: { free: 0, basic: 0, pro: 0 },
  });
});

test("incomplete, negative, fractional, or malformed values are rejected", () => {
  for (const body of [null, { free: 1, basic: 1 }, { free: -1, basic: 0, pro: 0 }, { free: 1.5, basic: 0, pro: 0 }]) {
    assert.throws(() => parseUserTierDistribution(body));
  }
});
