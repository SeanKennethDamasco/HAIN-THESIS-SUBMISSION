import assert from "node:assert/strict";
import test from "node:test";
import { deriveUserAccountCounts } from "./userManagementList";

test("counts only accounts whose status and active flag agree as active", () => {
  assert.deepEqual(deriveUserAccountCounts([
    { status: "active", is_active: true, count: 8 },
    { status: "active", is_active: false, count: 2 },
    { status: "inactive", is_active: true, count: 1 },
    { status: "suspended", is_active: false, count: 3 },
    { status: "banned", is_active: false, count: 4 },
    { status: "pending_deletion", is_active: true, count: 5 },
  ]), {
    total: 23,
    active: 8,
    suspended: 3,
    banned: 4,
    inactive: 3,
    pendingDeletion: 5,
  });
});

test("ignores invalid aggregate counts instead of fabricating statistics", () => {
  assert.deepEqual(deriveUserAccountCounts([
    { status: "active", is_active: true, count: "not-a-count" },
    { status: "active", is_active: true, count: -3 },
  ]), { total: 0, active: 0, suspended: 0, banned: 0, inactive: 0, pendingDeletion: 0 });
});
