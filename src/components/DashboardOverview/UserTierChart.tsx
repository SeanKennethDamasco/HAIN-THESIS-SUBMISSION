import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";

interface TierData {
  free: number;
  premium: number;
  total: number;
}

const formatLastUpdated = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

const UserTierChart: React.FC<{
  refreshKey?: number;
}> = ({ refreshKey = 0 }) => {
  const { token } = useAuth();
  const [tiers, setTiers] = useState<TierData>({
    free: 0,
    premium: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchTiers = async () => {
    if (!token) return;

    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/user-tiers`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setTiers(res.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      setError("Unable to load user tier distribution.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTiers();
  }, [token, refreshKey]);

  const freePct =
    tiers.total > 0 ? Math.round((tiers.free / tiers.total) * 100) : 0;
  const premiumPct =
    tiers.total > 0 ? Math.round((tiers.premium / tiers.total) * 100) : 0;
  const circumference = 251.2;
  const freeOffset = circumference - (freePct / 100) * circumference;

  return (
    <MotionPanel
      delayMs={260}
      className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm"
    >
      <div className="flex justify-between items-center mb-8">
        <div>
          <h3 className="text-lg font-bold text-primary">
            User Tier Distribution
          </h3>
          <p className="text-sm text-slate-500">
            Orange shows free-tier users, gray shows premium users.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-bold text-red-700">Tier Distribution Unavailable</p>
          <p className="mt-1 text-xs text-red-600">{error}</p>
          <button
            onClick={fetchTiers}
            className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900"
          >
            Retry
          </button>
        </div>
      ) : (

        <div
          style={{
            alignItems: "center",
            display: "grid",
            gap: "1.5rem",
            gridTemplateColumns: "minmax(180px, 220px) minmax(0, 1fr)",
          }}
        >
          <div className="relative mx-auto h-44 w-44">
            {loading ? (
              <SkeletonBlock className="h-44 w-44 rounded-full" />
            ) : (
              <svg
                className="w-full h-full transform -rotate-90"
                viewBox="0 0 100 100"
                style={{ animation: "dashboardDraw 700ms ease-out both" }}
              >
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="transparent"
                  stroke="currentColor"
                  strokeWidth="12"
                  className="text-secondary/10"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="transparent"
                  stroke="currentColor"
                  strokeWidth="12"
                  strokeDasharray={circumference}
                  strokeDashoffset={freeOffset}
                  strokeLinecap="round"
                  className="text-primary-accent"
                  style={{ animation: "dashboardDraw 700ms ease-out both" }}
                />
              </svg>
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              {loading ? (
                <SkeletonBlock className="h-7 w-14" />
              ) : (
                <span className="text-2xl font-bold text-primary">{freePct}%</span>
              )}
              <span className="text-[10px] text-slate-500 font-medium">
                Free Tier
              </span>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gap: "0.75rem",
              minWidth: 0,
            }}
          >
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Total Users
              </p>
              <p className="mt-1 text-2xl font-bold text-primary">
                {loading ? "N/A" : tiers.total.toLocaleString()}
              </p>
            </div>

            <div
              style={{
                display: "grid",
                gap: "0.75rem",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              }}
            >
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 flex-shrink-0 rounded-full bg-primary-accent" />
                    <div>
                      <p className="text-sm font-bold text-primary">Free Tier</p>
                      <p className="text-xs text-slate-500">Standard user accounts</p>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-primary">
                    {loading ? "N/A" : `${freePct}%`}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-primary-accent transition-all duration-700"
                    style={{ width: loading ? "35%" : `${freePct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  {loading ? "N/A" : tiers.free.toLocaleString()} users
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 flex-shrink-0 rounded-full bg-slate-300" />
                    <div>
                      <p className="text-sm font-bold text-primary">Premium Tier</p>
                      <p className="text-xs text-slate-500">Paid or upgraded accounts</p>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-primary">
                    {loading ? "N/A" : `${premiumPct}%`}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-slate-300 transition-all duration-700"
                    style={{ width: loading ? "20%" : `${premiumPct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  {loading ? "N/A" : tiers.premium.toLocaleString()} users
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
      <p className="mt-4 text-right text-xs text-slate-400">
        {loading ? "Updating tier distribution..." : `Last updated ${formatLastUpdated(lastUpdated) ?? "-"}`}
      </p>
    </MotionPanel>
  );
};

export default UserTierChart;
