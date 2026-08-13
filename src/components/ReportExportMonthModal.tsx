import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface ReportExportMonthModalProps {
  open: boolean;
  title?: string;
  confirmLabel?: string;
  loading?: boolean;
  loadingMonths?: boolean;
  availableMonths?: Array<{ value: string; label: string; count?: number }>;
  onClose: () => void;
  onConfirm: (reportMonth: string) => void;
}

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

const ReportExportMonthModal = ({
  open,
  title = "Select Report Month",
  confirmLabel = "Continue Export",
  loading = false,
  loadingMonths = false,
  availableMonths = [],
  onClose,
  onConfirm,
}: ReportExportMonthModalProps) => {
  const [periodMode, setPeriodMode] = useState<"single" | "range">("single");
  const [startMonth, setStartMonth] = useState(getCurrentMonth);
  const [endMonth, setEndMonth] = useState(getCurrentMonth);

  useEffect(() => {
    if (open) {
      const currentMonth = availableMonths[0]?.value ?? getCurrentMonth();
      setPeriodMode("single");
      setStartMonth(currentMonth);
      setEndMonth(currentMonth);
    }
  }, [availableMonths, open]);

  if (!open) return null;

  const confirmedPeriod =
    periodMode === "range" ? `${startMonth}..${endMonth}` : startMonth;
  const isInvalidRange = periodMode === "range" && startMonth > endMonth;
  const hasMonths = availableMonths.length > 0;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/40 px-4">
      <div className="w-full max-w-md rounded-lg bg-white shadow-2xl">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Choose from months that have available report data.
          </p>
        </div>

        <div className="space-y-4 px-6 py-5">
          {loadingMonths ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
              Loading available months...
            </div>
          ) : null}

          {!loadingMonths && !hasMonths ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-5 text-sm text-amber-800">
              No months with available data were found for this report.
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setPeriodMode("single")}
              disabled={loadingMonths || !hasMonths}
              className={`rounded-md px-3 py-2 text-sm font-bold transition-colors ${
                periodMode === "single"
                  ? "bg-white text-primary shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Single Month
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode("range")}
              disabled={loadingMonths || !hasMonths}
              className={`rounded-md px-3 py-2 text-sm font-bold transition-colors ${
                periodMode === "range"
                  ? "bg-white text-primary shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              Month Range
            </button>
          </div>

          <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
            {periodMode === "range" ? "Start Month" : "Report Month"}
          </label>
          <select
            value={startMonth}
            onChange={(event) => setStartMonth(event.target.value)}
            disabled={loadingMonths || !hasMonths}
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          >
            {availableMonths.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          {periodMode === "range" ? (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
                End Month
              </label>
              <select
                value={endMonth}
                onChange={(event) => setEndMonth(event.target.value)}
                disabled={loadingMonths || !hasMonths}
                className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              >
                {availableMonths.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {isInvalidRange ? (
                <p className="mt-2 text-sm text-red-600">
                  End month must be the same as or later than start month.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-md border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(confirmedPeriod)}
            disabled={loading || loadingMonths || !hasMonths || !startMonth || isInvalidRange}
            className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Exporting..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ReportExportMonthModal;
