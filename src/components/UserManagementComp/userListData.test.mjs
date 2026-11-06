import test from "node:test";
import assert from "node:assert/strict";
import { buildUserListSearchParams, formatSubscriptionTier, formatUserCreatedAt, formatUserJoinedAt, formatUserStatus, normalizeSubscriptionTier, normalizeUserListRecord, parseUserListResponse, parseUserStats, USER_TIER_FILTER_OPTIONS } from "./userListData.ts";

const row = (overrides = {}) => ({
  user_id: "synthetic-1",
  first_name: "Test",
  last_name: null,
  display_name: "test-user",
  email: "test@example.test",
  profile_image_url: null,
  subscription_tier: "free",
  created_at: "2026-01-02T00:00:00.000Z",
  status: "active",
  suspended_until: null,
  ban_type: null,
  ...overrides,
});

test("normalizes null and unknown account values without granting moderation actions", () => {
  const user = normalizeUserListRecord(row({ status: null, display_name: null, created_at: "bad-date" }));
  assert.equal(user.status, "unknown");
  assert.equal(user.display_name, "Test");
  assert.equal(formatUserStatus(user.status), "unknown");
  assert.equal(formatUserCreatedAt(user.created_at), "—");
  assert.equal(formatUserJoinedAt("invalid"), "—");
});

test("preserves known suspension and pending-deletion labels", () => {
  assert.equal(normalizeUserListRecord(row({ status: "suspended" })).status, "suspended");
  assert.equal(formatUserStatus("pending_deletion"), "pending deletion");
});

test("tier filter exposes exactly All, Free, Basic, and Pro", () => {
  assert.deepEqual(USER_TIER_FILTER_OPTIONS, [
    { value: "", label: "All" },
    { value: "free", label: "Free" },
    { value: "basic", label: "Basic" },
    { value: "pro", label: "Pro" },
  ]);
});

test("normalizes supported subscription labels and identifies legacy Premium safely", () => {
  assert.deepEqual(["FREE", "Basic", "pro", "premium", null].map(normalizeSubscriptionTier), [
    "free", "basic", "pro", "premium", "unknown",
  ]);
  assert.equal(formatSubscriptionTier("pro"), "Pro");
  assert.equal(formatSubscriptionTier("premium"), "Premium (legacy)");
  assert.equal(normalizeUserListRecord(row({ subscription_tier: "PRO" })).subscription_tier, "pro");
});

test("tier filtering composes with search, status, sort, date range, and pagination", () => {
  const params = buildUserListSearchParams({
    search: "test user", status: "active", tier: "pro", tierSort: "asc",
    dateFrom: "2026-10-01", dateTo: "2026-10-31",
  }, 3, 10);
  assert.deepEqual(Object.fromEntries(params), {
    page: "3", limit: "10", search: "test user", status: "active", tier: "pro",
    tierSort: "asc", dateFrom: "2026-10-01", dateTo: "2026-10-31",
  });
});

test("rejects malformed list envelopes and rows instead of rendering false empty data", () => {
  assert.throws(() => parseUserListResponse({ total: 0 }), /invalid user list/i);
  assert.throws(() => parseUserListResponse({ users: [null], total: 1 }), /incomplete user data/i);
});

test("rejects invalid pagination totals and ignores malformed summary counts", () => {
  for (const total of [null, -1, 1.5, "500"]) {
    assert.throws(() => parseUserListResponse({ users: [row()], total, counts: { total: "500" } }), /pagination/i);
  }
  const parsed = parseUserListResponse({ users: [row()], total: 1, counts: { total: "500" } });
  assert.equal(parsed.total, 1);
  assert.equal(parsed.unfilteredTotal, null);
  assert.equal(parsed.users.length, 1);
  assert.deepEqual(parseUserStats({ counts: { total: 12, active: -1, suspended: 2.5, banned: "3" } }), {
    total: 12, active: null, suspended: null, banned: null,
  });
  assert.equal(parseUserStats(null).total, null);
});
