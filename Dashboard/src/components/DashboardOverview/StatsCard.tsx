import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Flag, UtensilsCrossed, UsersRound } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";
import { asRecord, formatCount, toCount, toCountOrNull } from "./statsSafety";

interface RecipeStats {
  total: number;
  pending: number;
  rejected: number;
  revision: number;
}

interface ReportStats {
  total: number;
  open: number;
  pending: number;
  underReview: number;
  resolved: number;
}

const KPI_ICON_CONTAINER_CLASS = "box-border flex h-12 w-12 shrink-0 items-center justify-center rounded-lg p-0";
const KPI_ICON_CLASS = "block h-6 w-6 shrink-0";

export type DashboardNavigationTarget =
  | { view: "users" }
  | { view: "recipes" }
  | { view: "settings" }
  | { view: "content"; type: "recipe" | "standard" }
  | { view: "reports"; reportView: "posts" };

const toRecipeStats = (data: unknown): RecipeStats => {
  const body = asRecord(data);
  return {
    total: toCount(body.total),
    pending: toCount(body.pending),
    rejected: toCount(body.rejected),
    revision: toCount(body.revision),
  };
};

const toReportStats = (data: unknown): ReportStats => {
  const body = asRecord(data);
  return {
    total: toCount(body.total),
    open: toCount(body.open),
    pending: toCount(body.pending),
    underReview: toCount(body.underReview),
    resolved: toCount(body.resolved),
  };
};

const formatLastUpdated = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

const StatsCards: React.FC<{
  onNavigate?: (target: DashboardNavigationTarget) => void;
  refreshKey?: number;
}> = ({ onNavigate, refreshKey = 0 }) => {
  const { token } = useAuth();
  const [totalUsers, setTotalUsers] = useState<number | null>(null);
  const [recipeStats, setRecipeStats] = useState<RecipeStats | null>(null);
  const [reportStats, setReportStats] = useState<ReportStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failedCards, setFailedCards] = useState<string[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    if (!token) return;

    setLoading(true);
    setError(null);

    const config = {
      headers: { Authorization: `Bearer ${token}` },
    };
    const baseUrl = import.meta.env.VITE_API_URL;

    // Each card loads independently so one failing endpoint only blanks its own card.
    const [usersRes, recipesRes, reportsRes] = await Promise.allSettled([
      axios.get(`${baseUrl}/api/stats/users`, config),
      axios.get(`${baseUrl}/api/stats/recipes`, config),
      axios.get(`${baseUrl}/api/stats/reports`, config),
    ]);

    const failed: string[] = [];
    if (usersRes.status === "fulfilled") {
      setTotalUsers(toCountOrNull(asRecord(usersRes.value.data).total));
    } else {
      setTotalUsers(null);
      failed.push("users");
    }
    if (recipesRes.status === "fulfilled") {
      setRecipeStats(toRecipeStats(recipesRes.value.data));
    } else {
      setRecipeStats(null);
      failed.push("recipes");
    }
    if (reportsRes.status === "fulfilled") {
      setReportStats(toReportStats(reportsRes.value.data));
    } else {
      setReportStats(null);
      failed.push("reports");
    }

    for (const result of [usersRes, recipesRes, reportsRes]) {
      if (result.status === "rejected") console.error("Dashboard stats error:", result.reason);
    }
    setFailedCards(failed);
    if (failed.length === 3) setError("Unable to load overview statistics.");
    if (failed.length < 3) setLastUpdated(new Date().toISOString());
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats, refreshKey]);

  if (error) {
    return (
      <MotionPanel
        delayMs={80}
        className="mb-8 rounded-xl border border-red-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-red-700">Overview Stats Unavailable</h3>
            <p className="mt-1 text-sm text-slate-600">{error}</p>
          </div>
          <button
            onClick={fetchStats}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900"
          >
            Retry
          </button>
        </div>
      </MotionPanel>
    );
  }

  return (
    <div className="mb-8">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
        <MotionPanel
          delayMs={80}
          className="group min-w-0 cursor-pointer rounded-xl border border-emerald-900/10 bg-primary p-6 text-white shadow-md transition-shadow hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary"
          onClick={() => onNavigate?.({ view: "users" })}
          ariaLabel="Open users module"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Accounts</p>
              <p className="mt-3 text-4xl font-bold leading-none tabular-nums" aria-live="polite">
                {loading ? <SkeletonBlock className="h-10 w-28 bg-white/25" /> : formatCount(totalUsers)}
              </p>
              <p className="mt-2 text-sm font-medium text-white/85">Total Registered Users</p>
            </div>
            <span className={`${KPI_ICON_CONTAINER_CLASS} bg-white/15`} aria-hidden="true"><UsersRound className={KPI_ICON_CLASS} size={24} viewBox="0 1.2 24 21.6" preserveAspectRatio="none" strokeWidth={2} /></span>
          </div>
          <p className="mt-5 text-xs font-semibold text-white/70">View user accounts <span aria-hidden="true">→</span></p>
        </MotionPanel>

        <MotionPanel
          delayMs={140}
          className="group min-w-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary"
          onClick={() => onNavigate?.({ view: "content", type: "recipe" })}
          ariaLabel="Open recipe moderation queue"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Library</p>
              <p className="mt-3 text-4xl font-bold leading-none tabular-nums text-primary">
                {loading ? <SkeletonBlock className="h-10 w-24" /> : formatCount(recipeStats?.total)}
              </p>
              <p className="mt-2 text-sm font-medium text-slate-600">Total Recipes</p>
            </div>
            <span className={`${KPI_ICON_CONTAINER_CLASS} bg-emerald-50 text-secondary`} aria-hidden="true"><UtensilsCrossed className={KPI_ICON_CLASS} size={24} strokeWidth={2} /></span>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
            <div><p className="text-xs text-slate-500">Pending</p><p className="mt-1 font-bold text-primary-accent">{loading ? "—" : formatCount(recipeStats?.pending)}</p></div>
            <div className="border-l border-slate-100 pl-3"><p className="text-xs text-slate-500">Rejected</p><p className="mt-1 font-bold text-slate-700">{loading ? "—" : formatCount(recipeStats?.rejected)}</p></div>
          </div>
        </MotionPanel>

        <MotionPanel
          delayMs={200}
          className={`group min-w-0 cursor-pointer rounded-xl border p-6 shadow-sm transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-red-600 ${reportStats?.open ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-white"}`}
          onClick={() => onNavigate?.({ view: "reports", reportView: "posts" })}
          ariaLabel="Open reports module"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Moderation</p>
              <p className={`mt-3 text-4xl font-bold leading-none tabular-nums ${reportStats?.open ? "text-red-700" : "text-primary"}`}>
                {loading ? <SkeletonBlock className="h-10 w-24" /> : formatCount(reportStats?.open)}
              </p>
              <p className="mt-2 text-sm font-medium text-slate-700">Open Reports</p>
            </div>
            <span className={`${KPI_ICON_CONTAINER_CLASS} ${reportStats?.open ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`} aria-hidden="true"><Flag className={KPI_ICON_CLASS} size={24} viewBox="2.4 0 19.2 24" preserveAspectRatio="none" strokeWidth={2} /></span>
          </div>
          <p className={`mt-5 border-t pt-4 text-xs font-semibold ${reportStats?.open ? "border-red-200 text-red-800" : "border-slate-100 text-slate-600"}`}>
            {!loading && reportStats !== null
              ? `${formatCount(reportStats.pending)} pending · ${formatCount(reportStats.underReview)} under review`
              : "Report counts unavailable"}
            <span className="sr-only">. Open reports for review.</span>
          </p>
        </MotionPanel>
      </div>
      <p className="mt-3 text-right text-xs text-slate-400">
        {loading ? "Updating statistics..." : `Last updated ${formatLastUpdated(lastUpdated) ?? "-"}`}
      </p>
      {!loading && failedCards.length > 0 && (
        <div className="mt-2 flex items-center justify-end gap-3 text-xs text-amber-700" role="status">
          <span>Some statistics are unavailable ({failedCards.join(", ")}).</span>
          <button onClick={fetchStats} className="font-semibold underline hover:text-amber-900">
            Retry
          </button>
        </div>
      )}
    </div>
  );
};

export default StatsCards;
