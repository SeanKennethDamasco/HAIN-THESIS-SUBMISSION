import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";

interface SystemData {
  api: { status: string };
  database: { status: string; responseTime: number | null };
  health: "operational" | "warning" | "critical" | "unknown";
  activeErrors: number | null;
  warningAlerts: number;
  criticalAlerts: number;
  pendingReports: number;
  underReviewReports: number;
  highPriorityReports: number;
  backupWarning?: boolean;
  performanceWarning?: boolean;
  lastBackup: string | null;
  lastBackupStatus: string | null;
  lastBackupNotes: string | null;
}

const formatLastUpdated = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

const StatusSkeleton = () => (
  <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
    <div className="flex items-center gap-4">
      <SkeletonBlock className="h-7 w-7 rounded-full" />
      <div>
        <SkeletonBlock className="h-4 w-32" />
        <SkeletonBlock className="mt-2 h-3 w-44" />
      </div>
    </div>
    <SkeletonBlock className="h-6 w-6 rounded-full" />
  </div>
);

const SystemStatus: React.FC<{
  refreshKey?: number;
}> = ({ refreshKey = 0 }) => {
  const { token } = useAuth();
  const [system, setSystem] = useState<SystemData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchSystem = useCallback(async () => {
    if (!token) return;

    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/system`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setSystem(res.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      setError("Unable to load current system health.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchSystem();
  }, [fetchSystem, refreshKey]);

  const health = system?.health ?? "unknown";
  const hasErrors = (system?.criticalAlerts ?? 0) > 0;
  const hasWarnings = (system?.warningAlerts ?? 0) > 0;
  const warningIconClassName = "text-[#B45309]";
  const checkIconClassName = "text-[#2F9E7E]";
  const warningSummary = system?.backupWarning
    ? "Backup status needs review."
    : system?.performanceWarning
      ? "Database response time is above the expected range."
      : hasWarnings
        ? "System checks need review."
        : "Backup and database checks are within range.";
  const statusBadge =
    health === "critical"
      ? {
          label: "CRITICAL",
          className: "bg-red-100 text-red-700",
          dotClassName: "bg-red-500",
        }
      : health === "warning"
        ? {
            label: "WARNING",
            className: "text-[#B45309]",
            dotClassName: "bg-[#B45309]",
          }
        : health === "unknown" ? {
            label: "UNKNOWN",
            className: "bg-slate-100 text-slate-700",
            dotClassName: "bg-slate-400",
          } : {
            label: "OPERATIONAL",
            className: "bg-[#E7F7EF] text-[#19735B]",
            dotClassName: "bg-[#2F9E7E]",
          };

  return (
    <MotionPanel
      delayMs={320}
      className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm flex flex-col h-full"
    >
      <div className="flex justify-between items-center mb-8">
        <h3 className="text-lg font-bold text-primary">System Status</h3>
        <span
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
            loading ? "text-slate-500" : statusBadge.className
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${statusBadge.dotClassName} ${loading ? "animate-pulse" : ""}`}
          />
          {loading ? "CHECKING" : statusBadge.label}
        </span>
      </div>

      <div className="flex-1 flex flex-col justify-between">
        <div className="space-y-4 flex-1 flex flex-col justify-start">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-700">System Status Unavailable</p>
              <p className="mt-1 text-xs text-red-600">{error}</p>
              <button
                onClick={fetchSystem}
                className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900"
              >
                Retry
              </button>
            </div>
          ) : loading ? (
            <>
              <StatusSkeleton />
              <StatusSkeleton />
              <StatusSkeleton />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span className="material-icons text-secondary">cloud_queue</span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      API Status:{" "}
                      {system?.api.status === "online" ? "Online" : system?.api.status === "offline" ? "Offline" : "Unknown"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {system?.api.status === "online"
                        ? "Service connectivity is stable."
                        : "API is not responding normally."}
                    </p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    system?.api.status === "online" ? checkIconClassName : system?.api.status === "offline" ? "text-red-500" : "text-slate-400"
                  }`}
                >
                  {system?.api.status === "online" ? "check_circle" : system?.api.status === "offline" ? "cancel" : "help"}
                </span>
              </div>

              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span className="material-icons text-secondary">storage</span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      Database Cluster
                    </p>
                    <p className="text-xs text-slate-500">
                      Database Response Time: {system?.database.responseTime ?? "N/A"} ms
                    </p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    system?.database.status === "online"
                      ? checkIconClassName
                      : "text-red-500"
                  }`}
                >
                  {system?.database.status === "online" ? "check_circle" : "cancel"}
                </span>
              </div>

              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span
                    className={`material-icons ${
                      hasErrors
                        ? "text-red-500"
                        : hasWarnings
                          ? warningIconClassName
                          : checkIconClassName
                    }`}
                  >
                    {hasErrors
                      ? "error_outline"
                      : hasWarnings
                        ? "warning_amber"
                        : "check_circle"}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-primary">
              Active application errors: {system?.activeErrors ?? "Unavailable"}
                    </p>
                    <p className="text-xs text-slate-500">
                      {system?.warningAlerts ?? 0} system warning
                      {(system?.warningAlerts ?? 0) === 1 ? "" : "s"}.{" "}
                      {warningSummary}
                    </p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    hasErrors
                      ? "text-red-500"
                      : hasWarnings
                        ? warningIconClassName
                        : checkIconClassName
                  }`}
                >
                  {hasErrors || hasWarnings ? "warning_amber" : "check_circle"}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="mt-6 p-4 border border-dashed border-slate-200 rounded-lg text-center bg-slate-50">
          <p className="text-xs text-slate-500 font-medium">
            Last Backup:{" "}
            {loading
              ? "Checking..."
              : system?.lastBackup
                ? new Date(system.lastBackup).toLocaleString()
                : "N/A"}
          </p>
          {!loading && system ? (
            <p className="mt-1 text-[11px] text-slate-500">
              Status: {system.lastBackupStatus ?? "Unknown"}
              {system.lastBackupNotes ? ` • ${system.lastBackupNotes}` : ""}
            </p>
          ) : null}
        </div>
        <p className="mt-3 text-right text-xs text-slate-400">
          {loading ? "Updating system health..." : `Last updated ${formatLastUpdated(lastUpdated) ?? "-"}`}
        </p>
      </div>
    </MotionPanel>
  );
};

export default SystemStatus;
