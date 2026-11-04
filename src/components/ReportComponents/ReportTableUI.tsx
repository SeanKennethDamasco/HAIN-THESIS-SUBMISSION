import { useEffect, useId, useRef, useState } from "react";
import ReactDOM from "react-dom";
import type { CSSProperties, ReactNode } from "react";
import {
  fadeUpStyle,
  SkeletonBlock,
} from "../DashboardOverview/DashboardMotion";
import Pagination from "../Pagination";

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
  dismissed:    "bg-slate-100 text-slate-600 border-slate-300",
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
  dismissed:      "Dismissed",
  undo_resolution: "Undid Action",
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

export const reportCellClass = "min-w-0 px-6 py-4 align-middle";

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

export const ReportBadge = ({ children, style }: ReportBadgeProps) => {
  const label =
    typeof children === "string" ? children.replace(/_/g, " ") : children;

  return (
    <span
      style={style}
      className="inline-flex max-w-full items-center rounded-md px-2.5 py-1 text-center text-xs font-bold uppercase leading-tight break-words whitespace-normal transition-transform duration-200"
    >
      {label}
    </span>
  );
};

export type ActionVariant = "warn" | "remove" | "danger" | "neutral";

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

interface ReportActionsMenuItem {
  label: string;
  onClick: () => void;
  variant?: ActionVariant;
}

interface ReportActionsMenuProps {
  disabled?: boolean;
  items: ReportActionsMenuItem[];
}

const menuItemClasses: Record<ActionVariant, string> = {
  warn: "text-amber-700 hover:bg-amber-50",
  remove: "text-orange-700 hover:bg-orange-50",
  danger: "text-red-700 hover:bg-red-50",
  neutral: "text-slate-700 hover:bg-slate-50",
};

export const ReportActionsMenu = ({
  disabled = false,
  items,
}: ReportActionsMenuProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    window.addEventListener("mousedown", closeOnOutsideClick);
    return () => window.removeEventListener("mousedown", closeOnOutsideClick);
  }, [isOpen]);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        disabled={disabled || items.length === 0}
        onClick={() => setIsOpen((current) => !current)}
        className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#153729] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
      >
        Actions
        <span className="material-icons" style={{ fontSize: "16px" }}>
          expand_more
        </span>
      </button>

      {isOpen && (
        <div className="absolute bottom-full right-0 z-30 mb-2 w-52 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setIsOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold transition-colors ${menuItemClasses[item.variant ?? "neutral"]}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface ReportConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText: string;
  isSubmitting?: boolean;
  variant?: ActionVariant;
  requireReason?: boolean;
  requireDuration?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (decision: { reason?: string; durationDays?: number }) => void;
}

const confirmationButtonClasses: Record<ActionVariant, string> = {
  warn: "bg-amber-500 hover:bg-amber-600",
  remove: "bg-orange-600 hover:bg-orange-700",
  danger: "bg-red-600 hover:bg-red-700",
  neutral: "bg-primary hover:bg-[#153729]",
};

export const ReportConfirmationModal = ({
  isOpen,
  title,
  message,
  confirmText,
  isSubmitting = false,
  variant = "neutral",
  requireReason = false,
  requireDuration = false,
  error = "",
  onCancel,
  onConfirm,
}: ReportConfirmationModalProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const messageId = useId();
  const reasonId = useId();
  const durationId = useId();
  const [reason, setReason] = useState("");
  const [durationDays, setDurationDays] = useState("7");
  const [showValidation, setShowValidation] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setReason("");
    setDurationDays("7");
    setShowValidation(false);
    const timer = window.setTimeout(() => (requireReason ? reasonRef.current : dialogRef.current)?.focus(), 0);
    return () => {
      window.clearTimeout(timer);
      if (previous?.isConnected) previous.focus();
    };
  }, [isOpen, title, requireReason]);
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isSubmitting) onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('textarea:not(:disabled), select:not(:disabled), button:not(:disabled)'));
      if (!focusable.length) { event.preventDefault(); dialogRef.current.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSubmitting, onCancel]);
  if (!isOpen) return null;

  const trimmedReason = reason.trim();
  const reasonInvalid = requireReason && (trimmedReason.length < 10 || trimmedReason.length > 2000);
  const duration = Number(durationDays);
  const durationInvalid = requireDuration && (!Number.isInteger(duration) || duration < 1 || duration > 90);
  const handleConfirm = () => {
    if (isSubmitting) return;
    if (reasonInvalid || durationInvalid) { setShowValidation(true); return; }
    onConfirm({ ...(requireReason ? { reason: trimmedReason } : {}), ...(requireDuration ? { durationDays: duration } : {}) });
  };

  const portalRoot = document.getElementById("portal") ?? document.body;

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close confirmation"
        className="absolute inset-0 bg-black/55 backdrop-blur-sm"
        onClick={onCancel}
        disabled={isSubmitting}
      />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={messageId} tabIndex={-1} className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="border-b border-slate-100 px-6 py-5">
          <h3 id={titleId} className="text-lg font-bold text-slate-900">{title}</h3>
          <p id={messageId} className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
        </div>
        <div className="space-y-4 px-6 py-5">
          {requireReason && <div>
            <label htmlFor={reasonId} className="block text-sm font-semibold text-slate-800">Resolution reason (required)</label>
            <textarea ref={reasonRef} id={reasonId} maxLength={2000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} disabled={isSubmitting} aria-describedby={`${reasonId}-help`} className="mt-1 w-full resize-y rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100" />
            <p id={`${reasonId}-help`} className="mt-1 text-xs text-slate-500">Enter 10–2000 characters. This is saved in the report action history.</p>
            {showValidation && reasonInvalid && <p role="alert" className="mt-1 text-xs text-red-700">Enter a reason between 10 and 2000 characters.</p>}
          </div>}
          {requireDuration && <div>
            <label htmlFor={durationId} className="block text-sm font-semibold text-slate-800">Account suspension duration (required)</label>
            <select id={durationId} value={durationDays} onChange={(event) => setDurationDays(event.target.value)} disabled={isSubmitting} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100">
              {[1, 3, 7, 30, 90].map((days) => <option key={days} value={days}>{days} day{days === 1 ? "" : "s"}</option>)}
            </select>
          </div>}
          {error && <p role="alert" aria-live="assertive" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-md border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting || Boolean(reasonInvalid) || Boolean(durationInvalid)}
            className={`rounded-md px-4 py-2 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${confirmationButtonClasses[variant]}`}
          >
            {isSubmitting ? "Processing..." : confirmText}
          </button>
          </div>
        </div>
      </div>
    </div>,
    portalRoot,
  );
};

interface ReportToastProps {
  message: string;
  onClose: () => void;
}

export const ReportToast = ({ message, onClose }: ReportToastProps) => {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onClose, 3500);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <div role="status" aria-live="polite" className="fixed right-4 top-4 z-[110] w-[min(360px,calc(100vw-32px))] rounded-lg border border-emerald-200 bg-white px-4 py-3 text-sm font-medium text-emerald-700 shadow-xl">
      <div className="flex items-start gap-3">
        <span className="material-icons mt-0.5 text-emerald-600" style={{ fontSize: "18px" }}>
          check_circle
        </span>
        <p className="min-w-0 flex-1 leading-5">{message}</p>
        <button
          type="button"
          onClick={onClose}
          className="rounded text-slate-400 transition-colors hover:text-slate-600"
          aria-label="Dismiss notification"
        >
          <span className="material-icons" style={{ fontSize: "16px" }}>close</span>
        </button>
      </div>
    </div>
  );
};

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
  totalCount,
  onPageChange,
}: ReportPaginationProps) => (
  <Pagination
    currentPage={currentPage}
    totalPages={totalPages}
    totalItems={totalCount}
    pageSize={7}
    itemLabel="reports"
    onPageChange={onPageChange}
  />
);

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
