import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";
import { asRecord, formatCount, toCountOrNull } from "./statsSafety";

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

  const fetchTiers = useCallback(async () => {
    if (!token) return;

    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/user-tiers`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = asRecord(res.data);
      const free = toCountOrNull(body.free);
      const premium = toCountOrNull(body.premium);
      const total = toCountOrNull(body.total);
      if (free === null || premium === null || total === null) {
        throw new Error("The server returned incomplete tier metrics.");
      }
      setTiers({ free, premium, total });
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      setError("Unable to load user tier distribution.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchTiers();
  }, [fetchTiers, refreshKey]);

  const freePct =
    tiers.total > 0 ? Math.round((tiers.free / tiers.total) * 100) : 0;
  const premiumPct =
    tiers.total > 0 ? Math.round((tiers.premium / tiers.total) * 100) : 0;
  const circumference = 251.2;
  const premiumOffset = circumference - (premiumPct / 100) * circumference;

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
            Green shows free-tier users, amber shows premium users.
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
                  className="text-primary"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="transparent"
                  stroke="currentColor"
                  strokeWidth="12"
                  strokeDasharray={circumference}
                  strokeDashoffset={premiumOffset}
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
                {loading ? "N/A" : formatCount(tiers.total)}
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
                    <div className="h-3 w-3 flex-shrink-0 rounded-full bg-primary" />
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
                    className="h-full rounded-full bg-primary transition-all duration-700"
                    style={{ width: loading ? "35%" : `${freePct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs font-semibold text-primary">
                  {loading ? "N/A" : formatCount(tiers.free)} users
                </p>
              </div>

              <div className="rounded-lg border border-[#F3C37B] bg-[#FFF7ED] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 flex-shrink-0 rounded-full bg-primary-accent" />
                    <div>
                      <p className="text-sm font-bold text-[#B45309]">Premium Tier</p>
                      <p className="text-xs text-slate-500">Paid or upgraded accounts</p>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-[#B45309]">
                    {loading ? "N/A" : `${premiumPct}%`}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-primary-accent transition-all duration-700"
                    style={{ width: loading ? "20%" : `${premiumPct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs font-semibold text-[#B45309]">
                  {loading ? "N/A" : formatCount(tiers.premium)} users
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
