import { useEffect, useState } from "react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";

const API_URL = import.meta.env.VITE_API_URL;

type AuditModule = "auth" | "moderation" | "reports" | "recipes" | "backups";

interface AuditAdmin {
  id: number | null;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  middle_name?: string | null;
  role?: string | null;
}

interface AuditLogRow {
  id: number;
  admin_id: number | null;
  module: AuditModule | string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  description: string;
  metadata: Record<string, unknown>;
  method: string | null;
  route: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  admin: AuditAdmin | null;
}

interface AuditLogsResponse {
  logs: AuditLogRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const moduleOptions: Array<{ value: string; label: string }> = [
  { value: "", label: "All modules" },
  { value: "auth", label: "Auth" },
  { value: "moderation", label: "Moderation" },
  { value: "reports", label: "Reports" },
  { value: "recipes", label: "Recipes" },
  { value: "backups", label: "Backups" },
];

const pageSizeOptions = [10, 20, 50];

const authHeaders = (token: string | null): HeadersInit =>
  token ? { Authorization: `Bearer ${token}` } : {};

const formatDateTime = (value: string) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const getAdminLabel = (admin: AuditAdmin | null) => {
  if (!admin) return "Unknown admin";

  const fullName = [admin.first_name, admin.last_name].filter(Boolean).join(" ");
  return fullName || admin.email || "Unknown admin";
};

const prettifyAction = (action: string) =>
  action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());

const getPageRange = (current: number, total: number): (number | null)[] => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

  const rangeStart = Math.max(3, current - 1);
  const rangeEnd = Math.min(total - 2, current + 1);

  const pages: (number | null)[] = [1, 2];
  if (rangeStart > 3) pages.push(null);
  for (let p = rangeStart; p <= rangeEnd; p++) pages.push(p);
  if (rangeEnd < total - 2) pages.push(null);
  pages.push(total - 1, total);

  return pages;
};

const toCsvValue = (value: string) =>
  value.includes(",") || value.includes('"') || value.includes("\n")
    ? `"${value.replace(/"/g, '""')}"`
    : value;

const buildCsv = (rows: AuditLogRow[]) => {
  const headers = [
    "Timestamp",
    "Admin",
    "Email",
    "Module",
    "Action",
    "Entity Type",
    "Entity ID",
    "Description",
    "Method",
    "Route",
    "IP Address",
  ];

  const body = rows.map((row) =>
    [
      formatDateTime(row.created_at),
      getAdminLabel(row.admin),
      row.admin?.email || "",
      row.module,
      prettifyAction(row.action),
      row.entity_type || "",
      row.entity_id || "",
      row.description,
      row.method || "",
      row.route || "",
      row.ip_address || "",
    ]
      .map((value) => toCsvValue(String(value)))
      .join(","),
  );

  return [headers.join(","), ...body].join("\n");
};

const downloadCsv = (content: string, fileName: string) => {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

const AuditLogs = () => {
  const { token } = useAuth();
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  useEffect(() => {
    setPage(1);
  }, [search, moduleFilter, actionFilter, startDate, endDate, limit]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    const fetchLogs = async () => {
      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          page: page.toString(),
          limit: limit.toString(),
          ...(search.trim() && { search: search.trim() }),
          ...(moduleFilter && { module: moduleFilter }),
          ...(actionFilter.trim() && { action: actionFilter.trim() }),
          ...(startDate && { startDate }),
          ...(endDate && { endDate }),
        });

        const response = await fetch(`${API_URL}/api/audit-logs?${params}`, {
          headers: authHeaders(token),
        });

        if (!response.ok) {
          throw new Error("Failed to fetch audit logs");
        }

        const data: AuditLogsResponse = await response.json();
        setLogs(data.logs || []);
        setPagination(
          data.pagination || {
            page: 1,
            limit,
            total: 0,
            totalPages: 1,
          },
        );
      } catch (fetchError) {
        console.error(fetchError);
        setError("Unable to load audit logs.");
      } finally {
        setLoading(false);
      }
    };

    fetchLogs();
  }, [token, page, limit, search, moduleFilter, actionFilter, startDate, endDate]);

  const handleExport = async () => {
    if (!token) return;

    setExporting(true);
    try {
      const params = new URLSearchParams({
        ...(search.trim() && { search: search.trim() }),
        ...(moduleFilter && { module: moduleFilter }),
        ...(actionFilter.trim() && { action: actionFilter.trim() }),
        ...(startDate && { startDate }),
        ...(endDate && { endDate }),
      });

      const response = await fetch(`${API_URL}/api/audit-logs/export?${params}`, {
        headers: authHeaders(token),
      });

      if (!response.ok) {
        throw new Error("Failed to export audit logs");
      }

      const data = await response.json();
      const rows = Array.isArray(data.rows) ? (data.rows as AuditLogRow[]) : [];
      downloadCsv(
        buildCsv(rows),
        `audit_logs_${new Date().toISOString().slice(0, 10)}.csv`,
      );
    } catch (exportError) {
      console.error(exportError);
      setError("Unable to export audit logs.");
    } finally {
      setExporting(false);
    }
  };

  const safePage = Math.min(page, pagination.totalPages || 1);

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />

      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Audit Logs</h1>
              <p className="mt-1 text-secondary">
                Review admin activity across authentication, moderation, reports,
                recipes, and backup operations.
              </p>
            </div>

            <button
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex items-center justify-center rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting ? "Exporting..." : "Export CSV"}
            </button>
          </div>

          <MotionPanel delayMs={70}>
            <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Search
                  </label>
                  <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Description, target ID, admin email"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Module
                  </label>
                  <select
                    value={moduleFilter}
                    onChange={(event) => setModuleFilter(event.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  >
                    {moduleOptions.map((option) => (
                      <option key={option.value || "all"} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Action
                  </label>
                  <input
                    type="text"
                    value={actionFilter}
                    onChange={(event) => setActionFilter(event.target.value)}
                    placeholder="login, resolve_report"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(event) => setEndDate(event.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-500">
                  {pagination.total} log entries matched the current filters.
                </p>

                <div className="flex items-center gap-3">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Rows
                  </label>
                  <select
                    value={limit}
                    onChange={(event) => setLimit(Number(event.target.value))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  >
                    {pageSizeOptions.map((size) => (
                      <option key={size} value={size}>
                        {size} / page
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </MotionPanel>

          <MotionPanel delayMs={110}>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                      <th className="px-6 py-4">Timestamp</th>
                      <th className="px-6 py-4">Admin</th>
                      <th className="px-6 py-4">Module</th>
                      <th className="px-6 py-4">Action</th>
                      <th className="px-6 py-4">Target</th>
                      <th className="px-6 py-4">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      Array.from({ length: limit }, (_, index) => (
                        <tr key={`audit-skeleton-${index}`}>
                          <td className="px-6 py-4">
                            <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-6 py-4">
                            <div className="h-3 w-32 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-6 py-4">
                            <div className="h-3 w-20 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-6 py-4">
                            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-6 py-4">
                            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-6 py-4">
                            <div className="h-3 w-full animate-pulse rounded bg-slate-200" />
                          </td>
                        </tr>
                      ))
                    ) : logs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-20 text-center text-slate-400">
                          No audit logs found.
                        </td>
                      </tr>
                    ) : (
                      logs.map((row) => (
                        <tr key={row.id} className="align-top hover:bg-slate-50/80">
                          <td className="whitespace-nowrap px-6 py-4 text-slate-500">
                            {formatDateTime(row.created_at)}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-semibold text-slate-800">
                              {getAdminLabel(row.admin)}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              {row.admin?.email || "No email available"}
                            </p>
                          </td>
                          <td className="px-6 py-4">
                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-emerald-700">
                              {row.module}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-medium text-slate-700">
                            {prettifyAction(row.action)}
                          </td>
                          <td className="px-6 py-4 text-slate-500">
                            <p>{row.entity_type || "-"}</p>
                            <p className="mt-1 break-all text-xs text-slate-400">
                              {row.entity_id || "No ID"}
                            </p>
                          </td>
                          <td className="px-6 py-4">
                            <p className="text-slate-700">{row.description}</p>
                            <p className="mt-2 text-xs text-slate-400">
                              {(row.method || "N/A").toUpperCase()} {row.route || ""}
                            </p>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-auto flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-6 py-4">
                <p className="text-sm font-medium text-slate-500">
                  Showing {logs.length > 0 ? (safePage - 1) * pagination.limit + 1 : 0}-
                  {Math.min(safePage * pagination.limit, pagination.total)} of{" "}
                  {pagination.total} entries
                </p>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPage((current) => Math.max(current - 1, 1))}
                    disabled={safePage === 1 || loading}
                    className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                    aria-label="Previous page"
                  >
                    <span className="material-symbols-outlined text-base">
                      chevron_left
                    </span>
                  </button>

                  {getPageRange(safePage, pagination.totalPages || 1).map((pageNumber, index) =>
                    pageNumber === null ? (
                      <span
                        key={`ellipsis-${index}`}
                        className="w-8 h-8 flex items-center justify-center text-slate-400 text-sm"
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={pageNumber}
                        onClick={() => setPage(pageNumber)}
                        className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                          safePage === pageNumber
                            ? "bg-primary text-white"
                            : "text-slate-600 hover:bg-slate-50 border border-transparent hover:border-slate-200"
                        }`}
                      >
                        {pageNumber}
                      </button>
                    ),
                  )}

                  <button
                    onClick={() =>
                      setPage((current) =>
                        Math.min(pagination.totalPages, current + 1),
                      )
                    }
                    disabled={safePage === pagination.totalPages || pagination.totalPages === 0 || loading}
                    className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                    aria-label="Next page"
                  >
                    <span className="material-symbols-outlined text-base">
                      chevron_right
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </MotionPanel>

          {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default AuditLogs;
