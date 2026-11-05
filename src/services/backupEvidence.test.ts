import assert from "node:assert/strict";
import { assessBackupHealth, loadBackupHealth } from "./backupEvidence";

const main = async () => {
  const now = Date.parse("2026-11-05T00:00:00.000Z");
  const recent = "2026-11-04T23:00:00.000Z";

  assert.equal(assessBackupHealth([], now).state, "unknown");
  assert.equal(assessBackupHealth([{ status: "completed", completed_at: recent }], now).state, "unknown");
  assert.equal(
    assessBackupHealth([{ verification_status: "passed", verification_source: "restore-check", verified_at: recent }], now).state,
    "healthy",
  );
  assert.equal(
    assessBackupHealth([{ verification_status: "failed", verification_source: "restore-check", verified_at: recent }], now).state,
    "critical",
  );
  let calls = 0;
  const state = await loadBackupHealth(async (sql) => {
    calls++;
    assert.match(sql, /^\s*SELECT\b/i);
    assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE)\b/i);
    return { rows: [{ status: "success", completed_at: recent }] };
  }, now);
  assert.equal(calls, 1);
  assert.equal(state.state, "unknown");
  const originalError = console.error;
  console.error = () => {};
  const unavailable = await loadBackupHealth(async () => { throw new Error("permission denied"); }, now);
  console.error = originalError;
  assert.equal(unavailable.state, "unknown");
  console.log("Backup evidence tests passed.");
};

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});