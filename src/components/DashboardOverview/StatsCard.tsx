import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";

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

export type DashboardNavigationTarget =
  | { view: "users" }
  | { view: "settings" }
  | { view: "content"; type: "recipe" | "standard" }
  | { view: "reports"; reportView: "posts" };

const StatValue = ({
  value,
  className,
  skeletonClassName,
}: {
  value: number | null;
  className: string;
  skeletonClassName: string;
}) => (
  <h3 className={className}>
    {value !== null ? (
      <span style={{ animation: "dashboardFadeUp 260ms ease-out both" }}>
        {value.toLocaleString()}
      </span>
    ) : (
      <SkeletonBlock className={skeletonClassName} />
    )}
  </h3>
);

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
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchStats = async () => {
    if (!token) return;

    setLoading(true);
    setError(null);

    try {
      const config = {
        headers: { Authorization: `Bearer ${token}` },
      };
      const baseUrl = import.meta.env.VITE_API_URL;

      const [usersRes, recipesRes, reportsRes] = await Promise.all([
        axios.get(`${baseUrl}/api/stats/users`, config),
        axios.get(`${baseUrl}/api/stats/recipes`, config),
        axios.get(`${baseUrl}/api/stats/reports`, config),
      ]);

      setTotalUsers(usersRes.data.total);
      setRecipeStats(recipesRes.data);
      setReportStats(reportsRes.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error("Dashboard stats error:", err);
      setError("Unable to load overview statistics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, [token, refreshKey]);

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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <MotionPanel
        delayMs={80}
        className="bg-primary rounded-xl p-6 text-white shadow-xl shadow-primary/20 relative overflow-hidden group cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary"
        onClick={() => onNavigate?.({ view: "users" })}
        ariaLabel="Open users module"
      >
        <div className="absolute right-0 top-0 p-4 opacity-10 group-hover:scale-110 transition-transform duration-500">
          <span className="material-icons" style={{ fontSize: "128px" }}>
            groups
          </span>
        </div>
        <div className="relative z-10">
          <div className="p-2 bg-white/20 w-fit rounded-lg backdrop-blur-sm mb-4">
            <span className="material-icons text-white">people_outline</span>
          </div>
          <StatValue
            value={loading ? null : totalUsers}
            className="text-3xl font-bold"
            skeletonClassName="h-9 w-28 bg-white/30"
          />
          <p className="text-white/80 text-sm font-medium">
            Total Registered Users
          </p>
        </div>
      </MotionPanel>

      <MotionPanel
        delayMs={140}
        className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex flex-col cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary"
        onClick={() => onNavigate?.({ view: "content", type: "recipe" })}
        ariaLabel="Open content moderation recipe queue"
      >
        <div className="flex justify-between items-start mb-4">
          <div className="p-2 bg-white rounded-lg shadow-sm">
            <span className="material-icons text-secondary">
              restaurant_menu
            </span>
          </div>
          <div className="text-right">
            <StatValue
              value={loading ? null : (recipeStats?.total ?? null)}
              className="text-2xl font-bold text-primary"
              skeletonClassName="ml-auto h-8 w-20"
            />
            <p className="text-secondary text-xs font-medium uppercase tracking-wider">
              Published Recipes
            </p>
          </div>
        </div>
        <div className="mt-auto grid grid-cols-3 gap-2 border-t border-slate-200 pt-4">
          <div className="text-center">
            <p className="text-xs text-slate-500">Pending</p>
            <p className="font-bold text-primary-accent">
              {!loading && recipeStats !== null ? recipeStats.pending.toLocaleString() : "N/A"}
            </p>
          </div>
          <div className="text-center border-x border-slate-200 px-2">
            <p className="text-xs text-slate-500">Published</p>
            <p className="font-bold text-primary">
              {!loading && recipeStats !== null ? recipeStats.total.toLocaleString() : "N/A"}
            </p>
          </div>
          <div className="text-center">
            <p className="text-xs text-slate-500">Rejected</p>
            <p className="font-bold text-red-500">
              {!loading && recipeStats !== null ? recipeStats.rejected.toLocaleString() : "N/A"}
            </p>
          </div>
        </div>
      </MotionPanel>

      <MotionPanel
        delayMs={200}
        className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex items-center gap-4 cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary"
        onClick={() => onNavigate?.({ view: "reports", reportView: "posts" })}
        ariaLabel="Open reports module"
      >
        <div className="relative flex h-12 w-12 items-center justify-center">
          <span className="absolute h-9 w-9 rounded-full bg-red-100/70 blur-sm" />
          <span className="material-icons relative text-[#B91C1C] text-4xl">
            flag
          </span>
        </div>
        <div>
          <StatValue
            value={loading ? null : (reportStats?.open ?? null)}
            className="text-3xl font-bold text-primary"
            skeletonClassName="h-9 w-24"
          />
          <p className="text-secondary text-sm font-medium">
            Open Reports Count
          </p>
          <p className="text-[10px] text-[#B91C1C] font-semibold mt-1 uppercase tracking-wider">
            {!loading && reportStats !== null
              ? `${reportStats.pending} flagged pending, ${reportStats.underReview} under review`
              : "Flagged Reports"}
          </p>
        </div>
      </MotionPanel>
      </div>
      <p className="mt-3 text-right text-xs text-slate-400">
        {loading ? "Updating statistics..." : `Last updated ${formatLastUpdated(lastUpdated) ?? "-"}`}
      </p>
    </div>
  );
};

export default StatsCards;
