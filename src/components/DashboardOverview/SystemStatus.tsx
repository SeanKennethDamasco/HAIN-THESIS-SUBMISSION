import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";
import { asRecord, toCount, toCountOrNull } from "./statsSafety";
import { toDashboardHealth, type DashboardHealth } from "../../Admin/systemHealthStatus";

interface SystemData {
  api: { status: string };
  database: { status: string; responseTime: number | null };
  health: DashboardHealth;
  activeErrors: number;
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
  backupHealth: { state: string; reason: string; verifiedAt: string | null };
}

const toSystemData = (data: unknown): SystemData => {
  const body = asRecord(data);
  const api = asRecord(body.api);
  const database = asRecord(body.database);
  const backup = asRecord(body.backupHealth);
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  const health = toDashboardHealth(body.health);
  return {
    api: { status: text(api.status) ?? "unknown" },
    database: { status: text(database.status) ?? "unknown", responseTime: toCountOrNull(database.responseTime) },
    health,
    activeErrors: toCount(body.activeErrors),
    warningAlerts: toCount(body.warningAlerts),
    criticalAlerts: toCount(body.criticalAlerts),
    pendingReports: toCount(body.pendingReports),
    underReviewReports: toCount(body.underReviewReports),
    highPriorityReports: toCount(body.highPriorityReports),
    backupWarning: Boolean(body.backupWarning),
    performanceWarning: Boolean(body.performanceWarning),
    lastBackup: text(body.lastBackup),
    lastBackupStatus: text(body.lastBackupStatus),
    lastBackupNotes: text(body.lastBackupNotes),
    backupHealth: {
      state: text(backup.state) ?? "unknown",
      reason: text(backup.reason) ?? "Backup verification was not reported.",
      verifiedAt: text(backup.verifiedAt),
    },
  };
};

const BACKUP_LABELS: Record<string, string> = { healthy: "Healthy", warning: "Warning", critical: "Critical", unknown: "Unknown" };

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
  const warningIconClassName = "text-[#B45309]";
  const checkIconClassName = "text-[#2F9E7E]";

  const fetchSystem = useCallback(async () => {
    if (!token) return;

    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/system`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setSystem(toSystemData(res.data));
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      // The server answers a database outage with 500 and a real health report; show it.
      const report = axios.isAxiosError(err) ? asRecord(err.response?.data) : {};
      if (toDashboardHealth(report.health) !== "unknown") {
        setSystem(toSystemData(report));
        setLastUpdated(new Date().toISOString());
      } else {
        setSystem(null);
        setError("Unable to load current system health.");
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchSystem();
  }, [fetchSystem, refreshKey]);

  const health: DashboardHealth = error ? "unknown" : system?.health ?? "unknown";
  const connection = (status?: string) => status === "online"
    ? { label: "Online", icon: "check_circle", tone: checkIconClassName }
    : status === "offline"
      ? { label: "Offline", icon: "cancel", tone: "text-red-500" }
      : { label: "Unknown", icon: "help_outline", tone: "text-slate-400" };
  const api = connection(system?.api.status);
  const database = connection(system?.database.status);
  const hasErrors = (system?.criticalAlerts ?? 0) > 0 || health === "critical";
  const hasWarnings = (system?.warningAlerts ?? 0) > 0 || health === "warning";
  const warningSummary = system?.database.status === "offline"
    ? "The database did not answer this check."
    : system?.backupWarning
    ? "Backup status needs review."
    : system?.performanceWarning
      ? "Database response time is above the expected range."
      : hasWarnings
        ? "System checks need review."
        : system?.backupHealth.state === "healthy"
          ? "Backup and database checks are within range."
          : health === "unknown" && system?.api.status === "online" && system.database.status === "online" && system.backupHealth.state === "unknown"
            ? `API and database checks are online; backup verification is unverified: ${system.backupHealth.reason}`
            : "System status is unverified because one or more checks returned no result.";
  const statusBadge = error
    ? {
        label: "UNAVAILABLE",
        className: "bg-red-100 text-red-700",
        dotClassName: "bg-red-500",
      }
    : health === "critical"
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
        : health === "healthy"
          ? {
              label: "HEALTHY",
              className: "bg-[#E7F7EF] text-[#19735B]",
              dotClassName: "bg-[#2F9E7E]",
            }
          : {
              label: system?.api.status === "online" && system.database.status === "online" && system.backupHealth.state === "unknown"
                ? "API/DB ONLINE"
                : system ? "UNVERIFIED" : "UNAVAILABLE",
              className: "bg-slate-100 text-slate-600",
              dotClassName: "bg-slate-400",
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
                className="mt-3 min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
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
                      API Status: {api.label}
                    </p>
                    <p className="text-xs text-slate-500">
                      {api.label === "Online"
                        ? "The API answered this check."
                        : api.label === "Offline"
                          ? "API is not responding normally."
                          : "The check did not report API status."}
                    </p>
                  </div>
                </div>
                <span className={`material-icons ${api.tone}`} aria-hidden="true">
                  {api.icon}
                </span>
              </div>

              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span className="material-icons text-secondary">storage</span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      Database: {database.label}
                    </p>
                    <p className="text-xs text-slate-500">
                      Response time: {system?.database.responseTime === null || system?.database.responseTime === undefined ? "not reported" : `${system.database.responseTime} ms`}
                    </p>
                  </div>
                </div>
                <span className={`material-icons ${database.tone}`} aria-hidden="true">
                  {database.icon}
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
                          : health === "unknown"
                            ? "text-slate-400"
                            : checkIconClassName
                    }`}
                  >
                    {hasErrors
                      ? "error_outline"
                      : hasWarnings
                        ? "warning_amber"
                        : health === "unknown" ? "help_outline" : "check_circle"}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      Critical alerts: {system?.criticalAlerts ?? 0}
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
                        : health === "unknown"
                          ? "text-slate-400"
                          : checkIconClassName
                  }`}
                >
                    {hasErrors || hasWarnings ? "warning_amber" : health === "unknown" ? "help_outline" : "check_circle"}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="mt-6 p-4 border border-dashed border-slate-200 rounded-lg text-center bg-slate-50">
          <p className="text-xs text-slate-500 font-medium" data-testid="dashboard-backup-health">
            Backup health:{" "}
            {loading ? "Checking..." : BACKUP_LABELS[system?.backupHealth.state ?? "unknown"] ?? "Unknown"}
          </p>
          {!loading && system ? (
            <p className="mt-1 text-[11px] text-slate-500">
              {system.backupHealth.reason}
              {system.backupHealth.verifiedAt ? ` Verified ${new Date(system.backupHealth.verifiedAt).toLocaleString()}.` : ""}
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
