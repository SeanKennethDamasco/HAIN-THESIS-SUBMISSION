export const REPORTS_DEFAULT_LIMIT = 20;
export const REPORTS_MAX_LIMIT = 100;
const MAX_PAGE = 1_000_000;

const REPORT_SORTS: Record<string, string> = {
  newest: "r.created_at DESC, r.report_id DESC",
  oldest: "r.created_at ASC, r.report_id ASC",
  priority: "CASE r.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 WHEN 'low' THEN 4 ELSE 5 END, r.created_at DESC, r.report_id DESC",
};

const positiveInt = (value: unknown, fallback: number, maximum: number) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return parsed >= 1 && parsed <= maximum ? parsed : null;
};

export type ReportPaging =
  | { error: string }
  | { error?: undefined; page: number; limit: number; offset: number; orderBy: string; sort: string };

export function parseReportPaging(query: { page?: unknown; limit?: unknown; sort?: unknown }): ReportPaging {
  const page = positiveInt(query.page, 1, MAX_PAGE);
  if (page === null) return { error: "page must be a positive integer." };
  const limit = positiveInt(query.limit, REPORTS_DEFAULT_LIMIT, REPORTS_MAX_LIMIT);
  if (limit === null) return { error: `limit must be an integer from 1 to ${REPORTS_MAX_LIMIT}.` };
  const sort = query.sort === undefined ? "newest" : query.sort;
  if (typeof sort !== "string" || !Object.prototype.hasOwnProperty.call(REPORT_SORTS, sort)) {
    return { error: "sort must be newest, oldest, or priority." };
  }
  return { page, limit, offset: (page - 1) * limit, orderBy: REPORT_SORTS[sort], sort };
}

export const reportPagination = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});
