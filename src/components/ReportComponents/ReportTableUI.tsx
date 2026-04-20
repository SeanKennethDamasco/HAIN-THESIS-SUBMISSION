import type { CSSProperties, ReactNode } from "react";

export const reportHeaderCellClass =
  "px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider";

export const reportCellClass = "px-6 py-4 align-middle";

export const reportRowClass = "hover:bg-[#EEF8F5] transition-colors";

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
  <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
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
    className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold uppercase whitespace-nowrap"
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
    className="px-3 py-1.5 text-white text-xs font-bold rounded-md shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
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
        Showing {visibleCount} of {totalCount} pending reports
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
                : "text-slate-600 hover:bg-[#EEF8F5] hover:text-primary"
            }`}
          >
            {page}
          </button>
        ))}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
          disabled={currentPage === pageCount}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-lg">chevron_right</span>
        </button>
      </div>
    </div>
  );
};
