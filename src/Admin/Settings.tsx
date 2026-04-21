import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";

const API_URL = import.meta.env.VITE_API_URL;

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("token") || sessionStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function formatDateTime(raw: string): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).replace(",", " —").replace(" at", " -");
}

function toFirstOfMonth(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1)
    .toISOString()
    .slice(0, 10);
}

function toLastOfMonth(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 0)
    .toISOString()
    .slice(0, 10);
}

// ─── Backup Status Card ───────────────────────────────────────────────────────

interface BackupStatus {
  started_at: string;
}

const BackupCard = () => {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [backing, setBacking] = useState(false);

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/settings/backup-status`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setStatus(data.backup);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  const handleBackupNow = async () => {
    setBacking(true);
    try {
      await fetch(`${API_URL}/api/settings/backup-now`, {
        method: "POST",
        headers: authHeaders(),
      });
      await fetchStatus();
    } finally {
      setBacking(false);
    }
  };

  return (
    <div
      style={{
        backgroundColor: '#1D3C2F',
        borderRadius: '1rem',
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        color: 'white',
        flex: 1,
        minWidth: 0,
      }}
    >
      <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
        System Backup Status
      </h2>

      {/* Inner darker box */}
      <div
        style={{
          backgroundColor: '#2D5240',
          borderRadius: '0.75rem',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        {/* Left: cloud icon + label */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          {/* Cloud icon circle */}
          <span
            style={{
              flexShrink: 0,
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg
              width="18"
              height="18"
              fill="none"
              viewBox="0 0 24 24"
              stroke="#9CA3AF"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 15a4 4 0 004 4h10a4 4 0 001-7.874A5 5 0 006.07 9.13 4.002 4.002 0 003 15z"
              />
            </svg>
          </span>
          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'white' }}>
            Last backup integrity check
          </span>
        </div>

        {/* Right: green checkmark circle */}
        <span
          style={{
            flexShrink: 0,
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: '#22C55E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="13"
            height="13"
            fill="none"
            viewBox="0 0 24 24"
            stroke="white"
            strokeWidth={3}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </span>
      </div>

      {/* Date & Time row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
        <span style={{ fontSize: '0.75rem', color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Date &amp; Time
        </span>
        {loading ? (
          <div
            style={{
              height: '16px',
              width: '160px',
              borderRadius: '4px',
              backgroundColor: 'rgba(255,255,255,0.15)',
              animation: 'pulse 1.5s ease-in-out infinite',
            }}
          />
        ) : (
          <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'white' }}>
            {status ? formatDateTime(status.started_at) : '—'}
          </span>
        )}
      </div>

      {/* Backup Now button */}
      <button
        onClick={handleBackupNow}
        disabled={backing || loading}
        style={{
          marginTop: 'auto',
          width: '80%',
          alignSelf: 'center',
          padding: '8px 0',
          borderRadius: '0.5rem',
          backgroundColor: '#E07B2A',
          border: 'none',
          color: 'white',
          fontWeight: 700,
          cursor: backing || loading ? 'not-allowed' : 'pointer',
          opacity: backing || loading ? 0.6 : 1,
          transition: 'opacity 0.2s',
        }}
      >
        {backing ? 'Backing up…' : 'Backup Now'}
      </button>
    </div>
  );
};

// ─── System Status Export Card ────────────────────────────────────────────────

const REPORT_TYPES = [
  "System Performance Audit",
  "Error Log Summary",
  "Backup History Report",
] as const;

const ExportCard = () => {
  const [startDate, setStartDate] = useState(toFirstOfMonth());
  const [endDate, setEndDate] = useState(toLastOfMonth());
  const [reportType, setReportType] = useState<string>(REPORT_TYPES[0]);
  const [exporting, setExporting] = useState<"pdf" | "csv" | null>(null);

  const buildUrl = () =>
    `${API_URL}/api/settings/export?startDate=${startDate}&endDate=${endDate}&reportType=${encodeURIComponent(reportType)}`;

  const handleExportPDF = async () => {
    setExporting("pdf");
    try {
      const res = await fetch(buildUrl(), { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      const rows: unknown[] = Array.isArray(data) ? data : data.data ?? [];

      const tableRows = rows.map((row: any) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#111827">${row.error_message ?? ''}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#4b5563">${row.diagnostics ?? ''}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;font-weight:700;color:${row.status === 'critical' ? '#EF4444' : row.status === 'warning' ? '#F59E0B' : '#3B82F6'}">${(row.status ?? '').toUpperCase()}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e5e7eb;color:#6b7280">${row.logged_at ? new Date(row.logged_at).toLocaleString() : '—'}</td>
        </tr>
      `).join('');

      const html = `
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"><title>${reportType} Report</title></head>
        <body style="font-family:sans-serif;padding:40px;color:#111827">
          <div style="margin-bottom:24px">
            <h1 style="font-size:22px;font-weight:700;color:#1D3C2F;margin:0">HAIN Admin — ${reportType}</h1>
            <p style="color:#6b7280;margin:6px 0 0">Period: ${startDate} to ${endDate} &nbsp;|&nbsp; Exported: ${new Date().toLocaleString()}</p>
          </div>
          <table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead>
              <tr style="background:#f9fafb">
                <th style="padding:10px 14px;text-align:left;font-size:11px;text-transform:uppercase;color:#6b7280;border-bottom:2px solid #e5e7eb">Error Message</th>
                <th style="padding:10px 14px;text-align:left;font-size:11px;text-transform:uppercase;color:#6b7280;border-bottom:2px solid #e5e7eb">Diagnostics</th>
                <th style="padding:10px 14px;text-align:left;font-size:11px;text-transform:uppercase;color:#6b7280;border-bottom:2px solid #e5e7eb">Status</th>
                <th style="padding:10px 14px;text-align:left;font-size:11px;text-transform:uppercase;color:#6b7280;border-bottom:2px solid #e5e7eb">Timestamp</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
          ${rows.length === 0 ? '<p style="text-align:center;color:#9ca3af;padding:40px">No data found for the selected period.</p>' : ''}
        </body>
        </html>
      `;

      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType.replace(/\s+/g, '_')}_${startDate}_${endDate}.html`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  const handleExportCSV = async () => {
    setExporting("csv");
    try {
      const res = await fetch(buildUrl(), { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();

      const rows: unknown[] = Array.isArray(data) ? data : data.rows ?? [data];
      if (rows.length === 0) return;

      const headers = Object.keys(rows[0] as object);
      const csv = [
        headers.join(","),
        ...rows.map((row) =>
          headers
            .map((h) => {
              const val = String((row as Record<string, unknown>)[h] ?? "");
              return val.includes(",") || val.includes('"')
                ? `"${val.replace(/"/g, '""')}"`
                : val;
            })
            .join(",")
        ),
      ].join("\n");

      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${reportType.replace(/\s+/g, "_")}_${startDate}_${endDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div
      style={{
        backgroundColor: 'white',
        borderRadius: '1rem',
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        flex: '1 1 0%',
        minWidth: 0,
        boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
      }}
    >
      <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1F2937', margin: 0 }}>
        System Status
      </h2>

      {/* START DATE / END DATE row */}
      <div style={{ display: 'flex', gap: '16px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          <label
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              color: '#6B7280',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            Start Date
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            style={{
              border: '1px solid #D1D5DB',
              borderRadius: '0.5rem',
              padding: '8px 12px',
              fontSize: '0.875rem',
              color: '#374151',
              outline: 'none',
              width: '100%',
              boxSizing: 'border-box',
            }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          <label
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              color: '#6B7280',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            End Date
          </label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            style={{
              border: '1px solid #D1D5DB',
              borderRadius: '0.5rem',
              padding: '8px 12px',
              fontSize: '0.875rem',
              color: '#374151',
              outline: 'none',
              width: '100%',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {/* REPORT TYPE */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <label
          style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            color: '#6B7280',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          Report Type
        </label>
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value)}
          style={{
            border: '1px solid #D1D5DB',
            borderRadius: '0.5rem',
            padding: '8px 12px',
            fontSize: '0.875rem',
            color: '#374151',
            backgroundColor: 'white',
            outline: 'none',
            width: '100%',
            appearance: 'auto',
          }}
        >
          {REPORT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Export buttons */}
      <div style={{ display: 'flex', gap: '12px', marginTop: 'auto' }}>
        <button
          onClick={handleExportPDF}
          disabled={exporting !== null}
          style={{
            flex: 1,
            padding: '6px 0',
            borderRadius: '0.5rem',
            border: '1px solid #D1D5DB',
            backgroundColor: 'white',
            color: '#374151',
            fontWeight: 700,
            cursor: exporting !== null ? 'not-allowed' : 'pointer',
            opacity: exporting !== null ? 0.6 : 1,
            transition: 'background-color 0.15s',
          }}
        >
          {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
        </button>
        <button
          onClick={handleExportCSV}
          disabled={exporting !== null}
          style={{
            flex: 1,
            padding: '6px 0',
            borderRadius: '0.5rem',
            border: 'none',
            backgroundColor: '#E07B2A',
            color: 'white',
            fontWeight: 700,
            cursor: exporting !== null ? 'not-allowed' : 'pointer',
            opacity: exporting !== null ? 0.6 : 1,
            transition: 'opacity 0.15s',
          }}
        >
          {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>
    </div>
  );
};

// ─── Diagnostics Table ────────────────────────────────────────────────────────

type DiagnosticStatus = "CRITICAL" | "WARNING" | "INFO";

interface DiagnosticRow {
  id: number | string;
  error_message: string;
  diagnostics: string;
  status: DiagnosticStatus;
  logged_at: string;
}

const STATUS_META: Record<
  DiagnosticStatus,
  { badgeStyle: React.CSSProperties; icon: React.ReactNode }
> = {
  CRITICAL: {
    badgeStyle: { color: '#EF4444', fontWeight: 700, fontSize: '12px' },
    icon: (
      <span style={{ flexShrink: 0, width: '20px', height: '20px', borderRadius: '50%', border: '2px solid #EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#EF4444', fontWeight: 700, fontSize: '11px' }}>!</span>
    ),
  },
  WARNING: {
    badgeStyle: { color: '#F59E0B', fontWeight: 700, fontSize: '12px' },
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
    ),
  },
  INFO: {
    badgeStyle: { color: '#3B82F6', fontWeight: 700, fontSize: '12px' },
    icon: (
      <span style={{ flexShrink: 0, width: '20px', height: '20px', borderRadius: '50%', border: '2px solid #3B82F6', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3B82F6', fontWeight: 700, fontSize: '11px' }}>i</span>
    ),
  },
};

const FILTER_OPTIONS = ["All", "Critical", "Warning", "Info"] as const;
const PAGE_SIZE = 5;

const DiagnosticsTable = () => {
  const [rows, setRows] = useState<DiagnosticRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("All");
  const [page, setPage] = useState(1);

  const fetchDiagnostics = async (statusFilter: string) => {
    setLoading(true);
    try {
      const query =
        statusFilter === "All" ? "" : `?status=${statusFilter.toLowerCase()}`;
      const res = await fetch(`${API_URL}/api/settings/diagnostics${query}`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setRows(Array.isArray(data) ? data : data.diagnostics ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics(filter);
    setPage(1);
  }, [filter]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const paginated = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
      {/* Table header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800">
          System Status Diagnostic
        </h2>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-1.5 pr-8 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
          style={{ width: 'auto', minWidth: '100px', appearance: 'auto' }}
        >
          {FILTER_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
              <th className="text-left px-6 py-3 font-semibold">
                Error Message
              </th>
              <th className="text-left px-6 py-3 font-semibold">
                Diagnostics
              </th>
              <th className="text-left px-6 py-3 font-semibold">Status</th>
              <th className="text-left px-6 py-3 font-semibold">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              Array.from({ length: PAGE_SIZE }).map((_, i) => (
                <tr key={i}>
                  {[...Array(4)].map((__, j) => (
                    <td key={j} className="px-6 py-4">
                      <div className="h-3 rounded bg-gray-200 animate-pulse w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : paginated.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-6 py-16 text-center text-gray-400"
                >
                  No diagnostics found.
                </td>
              </tr>
            ) : (
              paginated.map((row) => {
                const normalizedStatus = (row.status ?? "").toUpperCase() as DiagnosticStatus;
                const meta =
                  STATUS_META[normalizedStatus] ?? STATUS_META["INFO"];
                return (
                  <tr key={row.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {meta.icon}
                        <span className="text-gray-800 font-medium">
                          {row.error_message}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-gray-600 max-w-xs truncate">
                      {row.diagnostics}
                    </td>
                    <td className="px-6 py-4">
                      <span style={meta.badgeStyle}>
                        {normalizedStatus}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-500 whitespace-nowrap">
                      {formatDateTime(row.logged_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="mt-auto flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-6 py-4">
        <p className="text-sm text-slate-500 font-medium">
          Showing {rows.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0}-{Math.min(page * PAGE_SIZE, rows.length)} of {rows.length} entries
        </p>
        <div className="flex items-center gap-2">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors">
            <ChevronLeft size={16} />
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
            <button key={p} onClick={() => setPage(p)} className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${page === p ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50 border border-transparent hover:border-slate-200"}`}>{p}</button>
          ))}
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────

const Settings = () => {
  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />

      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          {/* Page heading */}
          <div
            className="flex flex-row justify-between items-end mb-8"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Settings</h1>
              <p className="text-secondary mt-1">
                Monitor system health, manage database backups, and generate
                performance diagnostic reports.
              </p>
            </div>
          </div>

          {/* Top row — Backup + Export cards */}
          <MotionPanel delayMs={70}>
            <div className="flex flex-col md:flex-row gap-6 mb-6">
              <BackupCard />
              <ExportCard />
            </div>
          </MotionPanel>

          {/* Bottom section — Diagnostics table */}
          <MotionPanel delayMs={130}>
            <DiagnosticsTable />
          </MotionPanel>
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default Settings;
