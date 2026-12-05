import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Ban, ShieldCheck, UserMinus, Users } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "../DashboardOverview/DashboardMotion";
import { parseUserStats } from "./userListData";

type Stats = {
  total: number | null;
  active: number | null;
  suspended: number | null;
  banned: number | null;
};

interface StatsCardsProps {
  refreshTrigger?: number;
}

const StatsCards: React.FC<StatsCardsProps> = ({ refreshTrigger }) => {
  const { token } = useAuth();
  const [stats, setStats] = useState<Stats>({
    total: null,
    active: null,
    suspended: null,
    banned: null,
  });
  const [statsUnavailable, setStatsUnavailable] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/users-list`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const parsed = parseUserStats(res.data);
      setStats(parsed);
      setStatsUnavailable(Object.values(parsed).every((value) => value === null));
    } catch (err) {
      console.error(err);
      setStats({ total: null, active: null, suspended: null, banned: null });
      setStatsUnavailable(true);
    }
  }, [token]);

  useEffect(() => {
    if (token) fetchStats();
  }, [token, refreshTrigger, fetchStats]);

  const cards = [
    {
      label: "Total Users",
      value: stats.total,
      sub: "All Users",
      variant: "primary" as const,
      Icon: Users,
      iconClassName: "bg-white/15 text-white",
    },
    {
      label: "Active",
      value: stats.active,
      sub: "In-Good Standing",
      Icon: ShieldCheck,
      iconClassName: "bg-slate-100 text-slate-600",
    },
    {
      label: "Suspended",
      value: stats.suspended,
      sub: "Temp Disabled",
      Icon: UserMinus,
      iconClassName: "bg-slate-100 text-slate-600",
    },
    {
      label: "Banned",
      value: stats.banned,
      sub: "Permanently Blocked",
      Icon: Ban,
      iconClassName: "bg-slate-100 text-slate-600",
    },
  ];

  const getValueTextSizeClass = (value: number | null) => {
    const length = value?.toLocaleString().length ?? 0;

    if (length >= 13) return "text-xl sm:text-2xl lg:text-3xl";
    if (length >= 10) return "text-2xl sm:text-3xl lg:text-4xl";
    if (length >= 7) return "text-3xl sm:text-4xl lg:text-5xl";
    return "text-4xl sm:text-5xl lg:text-6xl";
  };

  return (
    <div
      className="mb-8 grid grid-cols-4 gap-2 sm:gap-4"
    >
      {cards.map((card, index) => (
        <MotionPanel
          key={card.label}
          delayMs={80 + index * 60}
          ariaLabel={`${card.label}: ${card.value ?? "loading"}`}
          className={`flex min-h-[104px] flex-col rounded-xl p-3 text-left transition-all duration-300 sm:min-h-[148px] sm:p-5 ${
            card.variant === "primary"
              ? "bg-primary text-white shadow-xl shadow-primary/20"
              : "bg-white border border-slate-200 shadow-sm"
          }`}
        >
          <div className="flex h-8 items-start justify-between gap-2 sm:h-11 sm:gap-4">
            <span
              className={`pt-1 text-[9px] font-black uppercase leading-tight sm:text-xs sm:tracking-widest ${
                card.variant === "primary" ? "text-white" : "text-[#123E30]"
              }`}
            >
              {card.label}
            </span>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-10 sm:w-10 ${card.iconClassName}`}
            >
              <card.Icon size={18} strokeWidth={2.6} className="sm:h-[21px] sm:w-[21px]" />
            </span>
          </div>
          <div className="mt-auto">
            <span
              className={`${getValueTextSizeClass(card.value)} block max-w-full whitespace-nowrap font-black leading-none ${
                card.variant === "primary" ? "text-white" : "text-primary"
              }`}
              title={card.value !== null ? card.value.toLocaleString() : undefined}
            >
              {card.value !== null ? (
                <span style={{ animation: "dashboardFadeUp 260ms ease-out both" }}>
                  {card.value.toLocaleString()}
                </span>
              ) : statsUnavailable ? (
                <span className="text-base font-semibold text-slate-400">Unavailable</span>
              ) : (
                <SkeletonBlock
                  className={`h-11 w-24 sm:h-14 lg:h-16 ${
                    card.variant === "primary" ? "bg-white/30" : ""
                  }`}
                />
              )}
            </span>
            <span
              className={`mt-2 block text-xs leading-tight sm:text-base ${
                card.variant === "primary" ? "text-white/80" : "text-slate-500"
              }`}
            >
              {card.sub}
            </span>
          </div>
        </MotionPanel>
      ))}
    </div>
  );
};

export default StatsCards;
