import test from "node:test";
import assert from "node:assert/strict";
import { getReportPeriodDateRange } from "./reportDateRange.ts";

test("October 2026 uses inclusive calendar-date boundaries", () => {
  assert.deepEqual(getReportPeriodDateRange("2026-10"), {
    startDate: "2026-10-01",
    endDate: "2026-10-31",
  });
});

test("February uses the correct leap and non-leap year end dates", () => {
  assert.equal(getReportPeriodDateRange("2024-02").endDate, "2024-02-29");
  assert.equal(getReportPeriodDateRange("2025-02").endDate, "2025-02-28");
});

test("a range spanning December to January preserves both calendar months", () => {
  assert.deepEqual(getReportPeriodDateRange("2026-12..2027-01"), {
    startDate: "2026-12-01",
    endDate: "2027-01-31",
  });
});

test("date-only output is unchanged across local timezone settings", () => {
  const originalTimezone = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const west = getReportPeriodDateRange("2026-10");
    process.env.TZ = "Asia/Manila";
    const east = getReportPeriodDateRange("2026-10");
    process.env.TZ = "UTC";
    const utc = getReportPeriodDateRange("2026-10");
    assert.deepEqual(west, utc);
    assert.deepEqual(east, utc);
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});

test("month ranges crossing a year keep the selected endpoint inclusive", () => {
  assert.deepEqual(getReportPeriodDateRange("2025-12..2026-01"), {
    startDate: "2025-12-01",
    endDate: "2026-01-31",
  });
});
