// Isolated candidate-route authorization checks. The database pool is replaced
// before handling requests and connect() always rejects, so no real DB is used.
process.env.DATABASE_URL = "postgres://invalid:invalid@127.0.0.1:1/none";
process.env.JWT_SECRET = "candidate-route-test-secret";

/* eslint-disable @typescript-eslint/no-require-imports */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const listen = (server: Server) => new Promise<string>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

const main = async () => {
  const express = require("express");
  const jwt = require("jsonwebtoken");
  const pool = require("../db/neon").default;
  const candidates = require("./recipeImportCandidates").default;
  pool.connect = async () => { throw new Error("Candidate route test must not connect to PostgreSQL."); };
  pool.query = async (sql: string) => {
    if (sql.includes("FROM admin_sessions")) return { rows: [{ is_active: true, invalidation_reason: null, token_expires_at: new Date(Date.now() + 60000).toISOString() }] };
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ total: 1 }] };
    if (/GROUP BY status/.test(sql)) return { rows: [{ status: "matched", total: 1 }] };
    return { rows: [{ candidate_id: "11111111-1111-4111-8111-111111111111", status: "matched" }] };
  };
  const app = express();
  app.use(express.json());
  app.use("/api/recipe-import-candidates", candidates);
  const server = createServer(app);
  const base = await listen(server);
  const token = (role: string) => jwt.sign({ id: 7, sessionId: "session-1", role }, process.env.JWT_SECRET);
  const request = async (path: string, role?: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, {
    method,
    headers: { ...(role ? { Authorization: `Bearer ${token(role)}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  try {
    assert.equal((await request("/api/recipe-import-candidates")).status, 401);
    assert.equal((await request("/api/recipe-import-candidates", "moderator")).status, 403);
    const list = await request("/api/recipe-import-candidates?status=matched", "admin");
    assert.equal(list.status, 200);
    assert.equal((await request("/api/recipe-import-candidates/11111111-1111-4111-8111-111111111111/promote", "admin", "POST", { revision: "1" })).status, 403);
    console.log("Candidate route authorization tests passed.");
  } finally { await new Promise((resolve) => server.close(resolve)); }
};

main().catch((error) => { console.error(error); process.exitCode = 1; });
