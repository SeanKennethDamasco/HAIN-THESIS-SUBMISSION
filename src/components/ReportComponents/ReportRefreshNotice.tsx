import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type ReportType = "post" | "recipe" | "comment" | "user";

interface ReportRecord {
  report_id: string;
}

interface UseReportRefreshNoticeParams<TReport extends ReportRecord> {
  token: string | null;
  reportType: ReportType;
  reports: TReport[];
  enabled: boolean;
  onApplyReports: (reports: TReport[]) => void;
  intervalMs?: number;
}

export const useReportRefreshNotice = <TReport extends ReportRecord>({
  token,
  reportType,
  reports,
  enabled,
  onApplyReports,
  intervalMs = 5000,
}: UseReportRefreshNoticeParams<TReport>) => {
  const [latestReports, setLatestReports] = useState<TReport[]>([]);
  const [hasNewReports, setHasNewReports] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const isCheckingRef = useRef(false);

  const currentIds = useMemo(
    () => new Set(reports.map((report) => report.report_id)),
    [reports],
  );
  const currentIdsRef = useRef(currentIds);

  useEffect(() => {
    currentIdsRef.current = currentIds;
  }, [currentIds]);

  const fetchLatestReports = useCallback(async () => {
    if (!token) return [];

    const params = new URLSearchParams({
      report_type: reportType,
      status: "pending",
      _: Date.now().toString(),
    });
    const response = await fetch(
      `${import.meta.env.VITE_API_URL}/api/reports?${params}`,
      {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (!response.ok) throw new Error(`Failed to check ${reportType} reports`);

    const data: { reports?: TReport[] } = await response.json();
    return Array.isArray(data.reports) ? data.reports : [];
  }, [reportType, token]);

  const checkForNewReports = useCallback(async () => {
    if (!enabled || !token || isCheckingRef.current) return;

    try {
      isCheckingRef.current = true;
      setIsChecking(true);
      const nextReports = await fetchLatestReports();
      const knownIds = currentIdsRef.current;
      const hasNew = nextReports.some((report) => !knownIds.has(report.report_id));

      if (hasNew) {
        setLatestReports(nextReports);
        setHasNewReports(true);
      }
    } catch (err) {
      console.error(`${reportType} report refresh check failed:`, err);
    } finally {
      isCheckingRef.current = false;
      setIsChecking(false);
    }
  }, [enabled, fetchLatestReports, reportType, token]);

  useEffect(() => {
    if (!enabled || !token) return undefined;

    const timeoutId = window.setTimeout(checkForNewReports, 1500);
    const intervalId = window.setInterval(checkForNewReports, intervalMs);
    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
    };
  }, [checkForNewReports, enabled, intervalMs, token]);

  useEffect(() => {
    if (!hasNewReports) return;

    const stillHasNew = latestReports.some((report) => !currentIds.has(report.report_id));
    if (!stillHasNew) {
      setHasNewReports(false);
      setLatestReports([]);
    }
  }, [currentIds, hasNewReports, latestReports]);

  const refreshNow = useCallback(async () => {
    try {
      isCheckingRef.current = true;
      setIsChecking(true);
      const nextReports =
        latestReports.length > 0 ? latestReports : await fetchLatestReports();
      onApplyReports(nextReports);
      setHasNewReports(false);
      setLatestReports([]);
    } catch (err) {
      console.error(`${reportType} report refresh failed:`, err);
    } finally {
      isCheckingRef.current = false;
      setIsChecking(false);
    }
  }, [fetchLatestReports, latestReports, onApplyReports, reportType]);

  const newReportCount = latestReports.filter(
    (report) => !currentIds.has(report.report_id),
  ).length;

  return {
    hasNewReports,
    isChecking,
    newReportCount,
    refreshNow,
  };
};

interface ReportRefreshNoticeProps {
  count: number;
  isChecking: boolean;
  onRefresh: () => void;
}

export const ReportRefreshNotice = ({
  count,
  isChecking,
  onRefresh,
}: ReportRefreshNoticeProps) => (
  <div
    className="pointer-events-none fixed flex justify-center"
    style={{
      animation: "reportRefreshFloatIn 220ms ease-out both",
      left: "clamp(14rem, 55vw, calc(100vw - 2rem))",
      top: "7.25rem",
      transform: "translateX(-50%)",
      width: "min(34rem, calc(100vw - 2rem))",
      zIndex: 999,
    }}
  >
    <style>
      {`
        @keyframes reportRefreshFloatIn {
          from {
            opacity: 0;
            transform: translateX(-50%) translateY(-10px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateX(-50%) translateY(0) scale(1);
          }
        }

        @keyframes reportRefreshPulse {
          0%, 100% {
            box-shadow: 0 14px 30px rgba(15, 23, 42, 0.12);
          }
          50% {
            box-shadow: 0 18px 36px rgba(27, 67, 50, 0.18);
          }
        }
      `}
    </style>
    <button
      type="button"
      onClick={onRefresh}
      disabled={isChecking}
      className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-primary/20 bg-white px-4 py-2 text-sm font-bold text-primary transition hover:bg-[#EEF8F5] disabled:cursor-not-allowed disabled:opacity-60"
      style={{
        animation: "reportRefreshPulse 2.4s ease-in-out infinite",
      }}
    >
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" />
      </span>
      {count > 1 ? `${count} new reports available` : "New report available"}
      <span className="text-xs font-semibold text-slate-500">
        {isChecking ? "Checking..." : "Refresh"}
      </span>
    </button>
  </div>
);
