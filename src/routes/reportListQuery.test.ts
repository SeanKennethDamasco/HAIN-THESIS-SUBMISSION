import assert from "node:assert/strict";
import { parseReportPaging, reportPagination } from "./reportListQuery";

assert.deepEqual(parseReportPaging({}), {
  page: 1,
  limit: 20,
  offset: 0,
  orderBy: "r.created_at DESC, r.report_id DESC",
  sort: "newest",
});
assert.deepEqual(parseReportPaging({ page: "3", limit: "7", sort: "priority" }), {
  page: 3,
  limit: 7,
  offset: 14,
  orderBy: "CASE r.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 WHEN 'low' THEN 4 ELSE 5 END, r.created_at DESC, r.report_id DESC",
  sort: "priority",
});
assert.ok("error" in parseReportPaging({ page: "0" }));
assert.ok("error" in parseReportPaging({ limit: "101" }));
assert.ok("error" in parseReportPaging({ sort: "created_at; DROP TABLE reports" }));
assert.deepEqual(reportPagination(2, 7, 15), { page: 2, limit: 7, total: 15, totalPages: 3 });

console.log("report list pagination tests passed");
