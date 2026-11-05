import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeCsvCell } from "./csv.ts";

test("CSV escapes delimiters, quotes, line breaks, and UTF-8", () => {
  assert.equal(escapeCsvCell('Tagalog, "ulam"\nmañana'), '"Tagalog, ""ulam""\nmañana"');
});

test("CSV neutralizes spreadsheet formulas", () => {
  for (const value of ["=1+1", "+cmd", "-2", "@SUM(A1)", "  =1"]) {
    assert.equal(escapeCsvCell(value), `"'${value}"`);
  }
});

test("empty values remain valid CSV cells", () => assert.equal(escapeCsvCell(""), '""'));
