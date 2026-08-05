import type { CSSProperties, ReactNode } from "react";
import {
  fadeUpStyle,
  SkeletonBlock,
} from "../DashboardOverview/DashboardMotion";

// ── Shared types ──────────────────────────────────────────────────────────────

export interface ReportAction {
  action_type: string;
  notes: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

// ── Status badge ──────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  pending:      "bg-amber-50 text-amber-700 border-amber-200",
  under_review: "bg-[#E5F2EC] text-primary border-primary/20",
  resolved:     "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export const ReportStatusBadge = ({ status }: { status?: string | null }) => {
  if (!status) return null;
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.pending;
  return (
    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${style}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
};

// ── Action history ────────────────────────────────────────────────────────────

const ACTION_LABELS: Record<string, string> = {
  review_started: "Started Review",
  resolved:       "Resolved",
};

export const ActionHistory = ({ actions }: { actions?: ReportAction[] }) => {
  if (!actions || actions.length === 0) return null;
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <h4 className="mb-3 text-sm font-bold text-slate-700">Action History</h4>
      <div className="space-y-3">
        {actions.map((action, i) => (
          <div key={i} className="flex items-start gap-3">
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <span className="material-icons text-primary" style={{ fontSize: "12px" }}>history</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-700">
                {ACTION_LABELS[action.action_type] ?? action.action_type}
              </p>
              {action.notes && (
                <p className="mt-0.5 text-xs text-slate-500">{action.notes}</p>
              )}
              {typeof action.metadata?.resolution !== "undefined" && (
                <p className="mt-0.5 text-xs text-slate-500">
                  Resolution: {String(action.metadata.resolution).replace(/_/g, " ")}
                </p>
              )}
            </div>
            <span className="shrink-0 text-xs text-slate-400">
              {new Date(action.created_at).toLocaleDateString("en-US", {
                month: "short", day: "numeric", year: "numeric",
              })}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};

export const reportHeaderCellClass =
  "px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider";

export const reportCellClass = "px-6 py-4 align-middle";

export const reportRowClass =
  "report-row hover:bg-[#E1ECE7] transition-all duration-200";

export const reportDetailTitleClass =
  "text-xl font-bold text-primary";

export const reportDetailSectionTitleClass =
  "text-base font-bold text-primary";

export const reportDetailLabelClass =
  "text-[11px] font-extrabold uppercase tracking-wider text-slate-500";

export const startReviewButtonClass =
  "inline-flex h-9 items-center justify-center rounded-md border border-primary bg-primary px-4 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#153729] hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-sm";

interface ReportTableShellProps {
  children: ReactNode;
  footer: ReactNode;
  minWidth?: string;
}

export const ReportTableShell = ({
  children,
  footer,
  minWidth = "900px",
}: ReportTableShellProps) => (
  <div
    className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col"
    style={fadeUpStyle(120)}
  >
    <div className="overflow-x-auto w-full">
      <table
        className="w-full text-left border-collapse"
        style={{ minWidth, tableLayout: "fixed" }}
      >
        {children}
      </table>
    </div>
    {footer}
  </div>
);

interface ReportBadgeProps {
  children: ReactNode;
  style: CSSProperties;
}

export const ReportBadge = ({ children, style }: ReportBadgeProps) => (
  <span
    style={style}
    className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold uppercase whitespace-nowrap transition-transform duration-200"
  >
    {children}
  </span>
);

type ActionVariant = "warn" | "remove" | "danger" | "neutral";

const actionVariantStyles: Record<ActionVariant, CSSProperties> = {
  warn: { backgroundColor: "#f59e0b" },
  remove: { backgroundColor: "#D97706" },
  danger: { backgroundColor: "#E14B38" },
  neutral: { backgroundColor: "#1B4332" },
};

interface ReportActionButtonProps {
  children: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
  variant?: ActionVariant;
}

export const ReportActionButton = ({
  children,
  disabled = false,
  onClick,
  variant = "neutral",
}: ReportActionButtonProps) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    style={actionVariantStyles[variant]}
    className="px-3 py-1.5 text-white text-xs font-bold rounded-md shadow-sm whitespace-nowrap transition-all duration-200 hover:-translate-y-0.5 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
  >
    {children}
  </button>
);

interface ReportPaginationProps {
  currentPage: number;
  totalPages: number;
  visibleCount: number;
  totalCount: number;
  onPageChange: (page: number) => void;
}

export const ReportPagination = ({
  currentPage,
  totalPages,
  visibleCount,
  totalCount,
  onPageChange,
}: ReportPaginationProps) => {
  const pageCount = Math.max(1, totalPages);

  return (
    <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col items-end gap-3 sm:flex-row sm:items-center sm:justify-end">
      <p className="text-xs text-slate-500 font-medium">
        Showing {visibleCount} of {totalCount} reports
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#E1ECE7] hover:text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-lg">chevron_left</span>
        </button>

        {Array.from({ length: pageCount }, (_, i) => i + 1).map((page) => (
          <button
            type="button"
            key={page}
            onClick={() => onPageChange(page)}
            className={`w-8 h-8 flex items-center justify-center rounded-md text-xs font-medium transition-colors ${
              currentPage === page
                ? "bg-primary text-white font-bold"
                : "text-slate-600 hover:bg-[#E1ECE7] hover:text-primary"
            }`}
          >
            {page}
          </button>
        ))}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
          disabled={currentPage === pageCount}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#E1ECE7] hover:text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-lg">chevron_right</span>
        </button>
      </div>
    </div>
  );
};

interface ReportTableSkeletonProps {
  rows?: number;
  withThumbnail?: boolean;
  firstColumnAvatar?: boolean;
}

export const ReportTableSkeleton = ({
  rows = 6,
  withThumbnail = true,
  firstColumnAvatar = true,
}: ReportTableSkeletonProps) => (
  <div
    className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    style={fadeUpStyle(120)}
  >
    <div className="overflow-x-auto">
      <div style={{ minWidth: "900px" }}>
    <div className="grid grid-cols-[1.1fr_1.7fr_0.7fr_0.8fr_0.45fr] gap-4 border-b border-slate-100 bg-slate-50 px-6 py-4">
      {Array.from({ length: 5 }, (_, index) => (
        <SkeletonBlock
          key={`report-skeleton-head-${index}`}
          className="h-3"
          style={{ width: index === 1 ? "68%" : "48%" }}
        />
      ))}
    </div>

    <div className="divide-y divide-slate-100">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={`report-skeleton-row-${index}`}
          className="grid grid-cols-[1.1fr_1.7fr_0.7fr_0.8fr_0.45fr] items-center gap-4 px-6 py-4"
          style={fadeUpStyle(150 + index * 35)}
        >
          <div className="flex items-center gap-3">
            {firstColumnAvatar && (
              <SkeletonBlock className="h-8 w-8 shrink-0 rounded-full" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock className="h-3 w-28" />
              <SkeletonBlock className="h-3 w-20" />
            </div>
          </div>

          <div className="flex items-center gap-3">
            {withThumbnail && <SkeletonBlock className="h-12 w-12 shrink-0" />}
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock className="h-3 w-44" />
              <SkeletonBlock className="h-3 w-56 max-w-full" />
            </div>
          </div>

          <SkeletonBlock className="h-6 w-20" />
          <SkeletonBlock className="h-4 w-28" />
          <SkeletonBlock className="ml-auto h-8 w-14" />
        </div>
      ))}
    </div>

    <div className="flex items-center justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
      <SkeletonBlock className="h-4 w-44" />
      <SkeletonBlock className="h-8 w-8" />
      <SkeletonBlock className="h-8 w-8" />
      <SkeletonBlock className="h-8 w-8" />
    </div>
      </div>
    </div>
  </div>
);

export const ReportDetailSkeleton = () => (
  <div className="flex flex-col gap-6" style={fadeUpStyle(120)}>
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div
        style={{
          display: "grid",
          gap: "1.5rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
        }}
      >
        <SkeletonBlock className="h-72 w-full" />
        <div className="space-y-4">
          <div className="flex gap-2">
            <SkeletonBlock className="h-7 w-28" />
            <SkeletonBlock className="h-7 w-20" />
          </div>
          <SkeletonBlock className="h-16 w-full" />
          <SkeletonBlock className="h-16 w-full" />
          <div className="grid grid-cols-2 gap-4">
            <SkeletonBlock className="h-16 w-full" />
            <SkeletonBlock className="h-16 w-full" />
            <SkeletonBlock className="h-16 w-full" />
            <SkeletonBlock className="h-16 w-full" />
          </div>
        </div>
      </div>
    </div>

    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center gap-2">
        <SkeletonBlock className="h-5 w-32" />
        <SkeletonBlock className="h-6 w-20" />
      </div>
      <SkeletonBlock className="mb-4 h-14 w-full" />
      <div className="grid grid-cols-2 gap-4">
        <SkeletonBlock className="h-20 w-full" />
        <SkeletonBlock className="h-20 w-full" />
      </div>
      <div className="mt-4 grid grid-cols-4 gap-4">
        <SkeletonBlock className="h-16 w-full" />
        <SkeletonBlock className="h-16 w-full" />
        <SkeletonBlock className="h-16 w-full" />
        <SkeletonBlock className="h-16 w-full" />
      </div>
    </div>
  </div>
);
