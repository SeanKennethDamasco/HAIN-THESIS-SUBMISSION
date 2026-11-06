import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";
import { formatCount } from "./statsSafety";
import { parseUserTierDistribution, USER_TIER_ORDER, type UserTier } from "./userTierDistribution";

const TIER_PRESENTATION: Record<UserTier, { label: string; color: string; text: string; description: string }> = {
  free: { label: "Free", color: "#176B4D", text: "text-primary", description: "Core HAIN access" },
  basic: { label: "Basic", color: "#4C9A75", text: "text-[#347956]", description: "Basic subscription" },
  pro: { label: "Pro", color: "#9BCBB1", text: "text-[#46745B]", description: "Pro subscription" },
};

const formatLastUpdated = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

const UserTierChart: React.FC<{ refreshKey?: number }> = ({ refreshKey = 0 }) => {
  const { token } = useAuth();
  const [tiers, setTiers] = useState(() => parseUserTierDistribution({ free: 0, basic: 0, pro: 0 }));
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
      setTiers(parseUserTierDistribution(res.data));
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

  const circumference = 251.2;
  let chartOffset = 0;

  return (
    <MotionPanel
      delayMs={260}
      className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm"
    >
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold text-primary">User Tier Distribution</h3>
          <p className="text-sm text-slate-500">Active, non-admin accounts by subscription tier.</p>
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
        <div className="grid items-center gap-6 md:grid-cols-[minmax(180px,220px)_minmax(0,1fr)]">
          <div className="relative mx-auto h-44 w-44">
            {loading ? (
              <SkeletonBlock className="h-44 w-44 rounded-full" />
            ) : (
              <svg
                className="h-full w-full -rotate-90"
                viewBox="0 0 100 100"
                role="img"
                aria-label={`Tier distribution for ${formatCount(tiers.total)} active users`}
                style={{ animation: "dashboardDraw 700ms ease-out both" }}
              >
                <circle cx="50" cy="50" r="40" fill="transparent" stroke="#E2E8F0" strokeWidth="12" />
                {USER_TIER_ORDER.map((tier) => {
                  const length = tiers.total === 0 ? 0 : circumference * tiers.counts[tier] / tiers.total;
                  const offset = chartOffset;
                  chartOffset += length;
                  return length === 0 ? null : (
                    <circle
                      key={tier}
                      cx="50"
                      cy="50"
                      r="40"
                      fill="transparent"
                      stroke={TIER_PRESENTATION[tier].color}
                      strokeWidth="12"
                      strokeDasharray={`${length} ${circumference - length}`}
                      strokeDashoffset={-offset}
                    />
                  );
                })}
              </svg>
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              {loading ? (
                <SkeletonBlock className="h-7 w-14" />
              ) : (
                <span className="text-2xl font-bold text-primary">{formatCount(tiers.total)}</span>
              )}
              <span className="text-[10px] font-medium text-slate-500">Active users</span>
            </div>
          </div>

          <div className="grid min-w-0 gap-3">
            {USER_TIER_ORDER.map((tier) => {
              const presentation = TIER_PRESENTATION[tier];
              return (
                <div key={tier} data-tier-card={tier} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: presentation.color }} />
                      <div className="min-w-0">
                        <p data-tier-label className={`whitespace-nowrap text-sm font-bold ${presentation.text}`}>{presentation.label}</p>
                        <p className="truncate text-xs text-slate-500">{presentation.description}</p>
                      </div>
                    </div>
                    <p data-tier-percent className={`whitespace-nowrap text-sm font-bold ${presentation.text}`}>
                      {loading ? "N/A" : `${tiers.percentages[tier]}%`}
                    </p>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: loading ? "0%" : `${tiers.percentages[tier]}%`, backgroundColor: presentation.color }}
                    />
                  </div>
                  <p className={`mt-2 text-xs font-semibold ${presentation.text}`}>
                    {loading ? "N/A" : `${formatCount(tiers.counts[tier])} users`}
                  </p>
                </div>
              );
            })}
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
