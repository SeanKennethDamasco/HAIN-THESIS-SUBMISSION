import { useEffect, useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import hainLogo from "../assets/hain_logo.png";
import Footer from "../components/Footer";
import Pagination from "../components/Pagination";
import ReportExportMonthModal from "../components/ReportExportMonthModal";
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

interface ReportMonthOption {
  value: string;
  label: string;
  count?: number;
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

const moduleBadgeStyles: Record<string, string> = {
  auth: "bg-sky-50 text-sky-700 ring-sky-200",
  moderation: "bg-amber-50 text-amber-700 ring-amber-200",
  reports: "bg-violet-50 text-violet-700 ring-violet-200",
  recipes: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  backups: "bg-cyan-50 text-cyan-700 ring-cyan-200",
};

const getModuleBadgeClass = (module: string) =>
  moduleBadgeStyles[module.toLowerCase()] ??
  "bg-slate-100 text-slate-700 ring-slate-200";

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

const formatReportDate = (value?: string | number | Date | null) =>
  new Date(value ?? Date.now()).toLocaleString("en-PH", {
    year: "numeric",
    month: "long",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const formatReportMonth = (value: string): string => {
  if (value.includes("..")) {
    const [startMonth, endMonth] = value.split("..");
    return `${formatReportMonth(startMonth)} to ${formatReportMonth(endMonth)}`;
  }

  const date = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const month = date.toLocaleString("en-PH", { month: "long" });
  return `${month}, ${date.getFullYear()}`;
};

const getReportPeriodDateRange = (value: string) => {
  const [startValue, endValue = startValue] = value.split("..");
  const [startYear, startMonth] = startValue.split("-").map(Number);
  const [endYear, endMonth] = endValue.split("-").map(Number);
  const start = new Date(startYear, startMonth - 1, 1);
  const end = new Date(endYear, endMonth, 0);

  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
};

const loadImageDataUrl = async (url: string) => {
  const response = await fetch(url);
  const blob = await response.blob();

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

const drawFooter = (doc: jsPDF, exportedAt: string) => {
  const pageCount = doc.getNumberOfPages();

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setDrawColor(229, 231, 235);
    doc.line(14, 197, pageWidth - 14, 197);
    doc.setFontSize(7);
    doc.setTextColor(107, 114, 128);
    doc.text("HAIN Admin Dashboard", 14, 203);
    doc.text(`Generated ${formatReportDate(exportedAt)}`, pageWidth / 2, 203, {
      align: "center",
    });
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, 203, {
      align: "right",
    });
  }
};

const drawReportHeader = (doc: jsPDF, logoDataUrl: string | null) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const headerY = 9;
  const logoSize = 10;
  const gap = logoDataUrl ? 4 : 0;

  doc.setFontSize(11);
  doc.setTextColor(18, 48, 38);
  const title = "HAIN Admin Dashboard";
  const titleWidth = doc.getTextWidth(title);
  const groupWidth = (logoDataUrl ? logoSize + gap : 0) + titleWidth;
  const startX = (pageWidth - groupWidth) / 2;

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", startX, headerY, logoSize, logoSize);
  }

  doc.text(title, startX + (logoDataUrl ? logoSize + gap : 0), headerY + 7.5);
  doc.setDrawColor(18, 48, 38);
  doc.setLineWidth(0.8);
  doc.line(14, 27, pageWidth - 14, 27);
};

const getLastAutoTableFinalY = (doc: jsPDF, fallback: number) =>
  (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable
    ?.finalY ?? fallback;

const getAdminLabel = (admin: AuditAdmin | null) => {
  if (!admin) return "Unknown admin";

  const fullName = [admin.first_name, admin.last_name].filter(Boolean).join(" ");
  return fullName || admin.email || "Unknown admin";
};

const prettifyAction = (action: string) =>
  action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());

const AuditLogs = () => {
  const { token, admin } = useAuth();
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [showExportMonthModal, setShowExportMonthModal] = useState(false);
  const [loadingExportMonths, setLoadingExportMonths] = useState(false);
  const [availableExportMonths, setAvailableExportMonths] = useState<ReportMonthOption[]>([]);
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

  const openAuditExportModal = async () => {
    if (!token || exporting) return;

    setShowExportMonthModal(true);
    setLoadingExportMonths(true);
    try {
      const params = new URLSearchParams({
        ...(search.trim() && { search: search.trim() }),
        ...(moduleFilter && { module: moduleFilter }),
        ...(actionFilter.trim() && { action: actionFilter.trim() }),
        ...(startDate && { startDate }),
        ...(endDate && { endDate }),
      });

      const response = await fetch(`${API_URL}/api/audit-logs/export-months?${params}`, {
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);
      setAvailableExportMonths(Array.isArray(data?.months) ? data.months : []);
    } catch (error) {
      console.error(error);
      setAvailableExportMonths([]);
    } finally {
      setLoadingExportMonths(false);
    }
  };

  const exportAuditLogs = async (reportMonth: string) => {
    if (!token) return;

    setExporting(true);
    try {
      const periodRange = getReportPeriodDateRange(reportMonth);
      const params = new URLSearchParams({
        ...(search.trim() && { search: search.trim() }),
        ...(moduleFilter && { module: moduleFilter }),
        ...(actionFilter.trim() && { action: actionFilter.trim() }),
        startDate: periodRange.startDate,
        endDate: periodRange.endDate,
      });

      const response = await fetch(`${API_URL}/api/audit-logs/export?${params}`, {
        headers: authHeaders(token),
      });

      if (!response.ok) throw new Error("Failed to export audit logs");

      const data = await response.json();
      const rows = Array.isArray(data.rows) ? (data.rows as AuditLogRow[]) : [];
      const exportedAt = data.exportedAt ?? new Date().toISOString();
      const exportedBy =
        [admin?.first_name, admin?.last_name].filter(Boolean).join(" ") ||
        admin?.email ||
        "Current Admin";
      const logoDataUrl = await loadImageDataUrl(hainLogo).catch(() => null);

      const doc = new jsPDF({ orientation: "landscape" });
      drawReportHeader(doc, logoDataUrl);

      doc.setFontSize(18);
      doc.setTextColor(17, 24, 39);
      doc.text("Audit Logs Report", 14, 31);

      doc.setFontSize(9);
      doc.setTextColor(107, 114, 128);
      doc.text("Administrative activity trail for authentication, moderation, reports, recipes, and backups.", 14, 38);

      autoTable(doc, {
        startY: 44,
        theme: "plain",
        styles: {
          cellPadding: 1.5,
          fontSize: 8,
          overflow: "linebreak",
          textColor: [55, 65, 81],
        },
        body: [
          ["Date Generated", formatReportDate(exportedAt), "Module", "Audit Logs"],
          ["Report Period", formatReportMonth(reportMonth), "Date Scope", "Selected Period"],
          ["Exported By", exportedBy, "Role", admin?.role ?? "Admin"],
          ["Date Range", `${periodRange.startDate} to ${periodRange.endDate}`, "Records", String(rows.length)],
          ["Filters", `Module: ${moduleFilter || "All"} | Action: ${actionFilter || "All"} | Search: ${search || "None"}`, "Format", "PDF"],
        ],
        columnStyles: {
          0: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 28 },
          1: { cellWidth: 105 },
          2: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 24 },
          3: { cellWidth: 85 },
        },
      });

      autoTable(doc, {
        startY: getLastAutoTableFinalY(doc, 64) + 8,
        head: [["Timestamp", "Admin", "Email", "Module", "Action", "Target", "Description"]],
        body: rows.length
          ? rows.map((row) => [
              formatDateTime(row.created_at),
              getAdminLabel(row.admin),
              row.admin?.email || "",
              row.module,
              prettifyAction(row.action),
              row.entity_type || "-",
              row.description,
            ])
          : [["No matching audit logs", "-", "-", "-", "-", "-", "No records were found for the selected filters or date range."]],
        margin: { left: 14, right: 14, bottom: 18 },
        headStyles: { fillColor: [18, 48, 38], textColor: 255, fontSize: 8 },
        bodyStyles: { fontSize: 8, overflow: "linebreak", textColor: [55, 65, 81] },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 30 },
          1: { cellWidth: 36 },
          2: { cellWidth: 45 },
          3: { cellWidth: 24 },
          4: { cellWidth: 34 },
          5: { cellWidth: 28 },
          6: { cellWidth: 72 },
        },
      });

      drawFooter(doc, exportedAt);

      doc.save(`audit_logs_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (exportError) {
      console.error(exportError);
      setError("Unable to export audit logs.");
    } finally {
      setExporting(false);
      setShowExportMonthModal(false);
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
              onClick={openAuditExportModal}
              disabled={exporting}
              className="inline-flex items-center justify-center rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting ? "Exporting..." : "Export PDF"}
            </button>
          </div>

          <MotionPanel delayMs={70}>
            <div className="mb-5 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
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
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto xl:overflow-x-visible">
                <table className="w-full min-w-[900px] table-fixed text-sm xl:min-w-0">
                  <thead>
                    <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                      <th className="w-[150px] px-4 py-3">Timestamp</th>
                      <th className="w-[190px] px-4 py-3">Admin</th>
                      <th className="w-[120px] px-4 py-3">Module</th>
                      <th className="w-[150px] px-4 py-3">Action</th>
                      <th className="w-[135px] px-4 py-3">Target</th>
                      <th className="px-4 py-3">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      Array.from({ length: limit }, (_, index) => (
                        <tr key={`audit-skeleton-${index}`}>
                          <td className="px-4 py-3">
                            <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-4 py-3">
                            <div className="h-3 w-32 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-4 py-3">
                            <div className="h-3 w-20 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-4 py-3">
                            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-4 py-3">
                            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
                          </td>
                          <td className="px-4 py-3">
                            <div className="h-3 w-full animate-pulse rounded bg-slate-200" />
                          </td>
                        </tr>
                      ))
                    ) : logs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-16 text-center text-slate-400">
                          No audit logs found.
                        </td>
                      </tr>
                    ) : (
                      logs.map((row) => (
                        <tr key={row.id} className="align-top hover:bg-slate-50/80">
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                            {formatDateTime(row.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <p className="truncate font-semibold text-slate-800">
                              {getAdminLabel(row.admin)}
                            </p>
                            <p className="mt-1 truncate text-xs text-slate-500">
                              {row.admin?.email || "No email available"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ${getModuleBadgeClass(row.module)}`}>
                              {row.module}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-700">
                            {prettifyAction(row.action)}
                          </td>
                          <td className="px-4 py-3 text-slate-500">
                            <p className="truncate">{row.entity_type || "-"}</p>
                            <p className="mt-1 truncate text-xs text-slate-400">
                              {row.entity_id || "No ID"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="line-clamp-2 text-slate-700">{row.description}</p>
                            <p className="mt-1 truncate text-xs text-slate-400">
                              {(row.method || "N/A").toUpperCase()} {row.route || ""}
                            </p>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <Pagination
                currentPage={safePage}
                totalPages={pagination.totalPages || 1}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                itemLabel="entries"
                disabled={loading}
                onPageChange={setPage}
              />
            </div>
          </MotionPanel>

          {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
        </div>
      </main>

      <ReportExportMonthModal
        open={showExportMonthModal}
        title="Export Audit Logs"
        loading={exporting}
        loadingMonths={loadingExportMonths}
        availableMonths={availableExportMonths}
        onClose={() => setShowExportMonthModal(false)}
        onConfirm={exportAuditLogs}
      />
      <Footer />
    </section>
  );
};

export default AuditLogs;
