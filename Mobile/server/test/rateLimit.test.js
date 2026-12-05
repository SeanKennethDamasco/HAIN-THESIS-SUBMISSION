// Request limiter — blocks a client after `max` requests per window, counts
// signed-in users separately even when they share one IP.
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { rateLimit } from "../src/middleware/rateLimit.js";

process.env.JWT_SECRET ||= "test-secret";

function run(limiter, headers = {}) {
  const req = { method: "GET", headers, originalUrl: "/x", socket: {} };
  let status = 200;
  let body = null;
  const res = {
    set() {},
    status(code) { status = code; return this; },
    json(data) { body = data; return this; },
  };
  let passed = false;
  limiter(req, res, () => { passed = true; });
  return { passed, status, body };
}

test("blocks a client after the limit and says why", () => {
  const limiter = rateLimit({ windowMs: 60_000, max: 2 });
  const ip = { "x-forwarded-for": "203.0.113.5" };
  assert.equal(run(limiter, ip).passed, true);
  assert.equal(run(limiter, ip).passed, true);
  const blocked = run(limiter, ip);
  assert.equal(blocked.passed, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.rate_limited, true);
});

test("users sharing one IP are counted separately", () => {
  const limiter = rateLimit({ windowMs: 60_000, max: 1 });
  const ip = "198.51.100.7";
  const tokenFor = (id) => jwt.sign({ user_id: id }, process.env.JWT_SECRET);
  const userA = { "x-forwarded-for": ip, authorization: `Bearer ${tokenFor("a")}` };
  const userB = { "x-forwarded-for": ip, authorization: `Bearer ${tokenFor("b")}` };
  assert.equal(run(limiter, userA).passed, true);
  assert.equal(run(limiter, userB).passed, true);
  assert.equal(run(limiter, userA).passed, false);
});

test("an invalid token is counted by IP, and skipped requests always pass", () => {
  const limiter = rateLimit({ windowMs: 60_000, max: 1, skip: (req) => req.headers.skip === "yes" });
  const bad = { "x-forwarded-for": "192.0.2.1", authorization: "Bearer not-a-token" };
  assert.equal(run(limiter, bad).passed, true);
  assert.equal(run(limiter, { "x-forwarded-for": "192.0.2.1" }).passed, false);
  assert.equal(run(limiter, { skip: "yes" }).passed, true);
  assert.equal(run(limiter, { skip: "yes" }).passed, true);
});
