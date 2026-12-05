import assert from "node:assert/strict";
import test from "node:test";
import { serializeActiveUserTierCounts } from "./userTierDistribution";

test("serializes only Free, Basic, and Pro counts and derives their total", () => {
  assert.deepEqual(serializeActiveUserTierCounts([
    { subscription_tier: "free", count: "63" },
    { subscription_tier: "basic", count: 15 },
    { subscription_tier: "pro", count: "25" },
    { subscription_tier: "premium", count: 100 },
    { subscription_tier: "unknown", count: 5 },
  ]), { free: 63, basic: 15, pro: 25, total: 103 });
});

test("fills missing tiers with zero", () => {
  assert.deepEqual(serializeActiveUserTierCounts([{ subscription_tier: "pro", count: 2 }]), {
    free: 0, basic: 0, pro: 2, total: 2,
  });
});

test("rejects invalid database counts", () => {
  assert.throws(() => serializeActiveUserTierCounts([{ subscription_tier: "basic", count: -1 }]));
  assert.throws(() => serializeActiveUserTierCounts([{ subscription_tier: "pro", count: 1.25 }]));
});
