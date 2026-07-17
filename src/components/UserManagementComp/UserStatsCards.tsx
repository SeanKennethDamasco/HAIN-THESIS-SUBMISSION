import React, { useEffect, useState } from "react";
import axios from "axios";
import { Ban, PauseCircle, ShieldCheck, Users } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "../DashboardOverview/DashboardMotion";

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

  const fetchStats = async () => {
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/users-list`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setStats({
        total: res.data.counts.total,
        active: res.data.counts.active,
        suspended: res.data.counts.suspended,
        banned: res.data.counts.banned,
      });
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (token) fetchStats();
  }, [token, refreshTrigger]);

  const cards = [
    {
      label: "Total Users",
      value: stats.total,
      sub: "All Users",
      variant: "primary" as const,
      Icon: Users,
      iconClassName: "bg-white/20 text-white",
    },
    {
      label: "Active",
      value: stats.active,
      sub: "In-Good Standing",
      Icon: ShieldCheck,
      iconClassName: "bg-[#E7F7EF] text-[#2F9E7E]",
    },
    {
      label: "Suspended",
      value: stats.suspended,
      sub: "Temp Disabled",
      Icon: PauseCircle,
      iconClassName: "bg-[#FFF4E5] text-[#F97316]",
    },
    {
      label: "Banned",
      value: stats.banned,
      sub: "Permanently Blocked",
      Icon: Ban,
      iconClassName: "bg-[#FEE2E2] text-[#DC2626]",
    },
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
        gap: "1.5rem",
        marginBottom: "2rem",
      }}
    >
      {cards.map((card, index) => (
        <MotionPanel
          key={card.label}
          delayMs={80 + index * 60}
          className={`rounded-xl p-6 flex min-h-[154px] flex-col gap-2 transition-all duration-300 ${
            card.variant === "primary"
              ? "bg-primary text-white shadow-xl shadow-primary/20"
              : "bg-white border border-slate-200 shadow-sm"
          }`}
        >
          <div className="mb-2 flex h-11 items-start justify-between gap-4">
            <span
              className={`pt-1 text-xs font-black tracking-widest uppercase ${
                card.variant === "primary" ? "text-white" : "text-[#123E30]"
              }`}
            >
              {card.label}
            </span>
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${card.iconClassName}`}
            >
              <card.Icon size={24} strokeWidth={2.75} />
            </span>
          </div>
          <span
            className={`text-3xl font-bold ${
              card.variant === "primary" ? "text-white" : "text-primary"
            }`}
          >
            {card.value !== null ? (
              <span style={{ animation: "dashboardFadeUp 260ms ease-out both" }}>
                {card.value.toLocaleString()}
              </span>
            ) : (
              <SkeletonBlock
                className={`h-9 w-24 ${
                  card.variant === "primary" ? "bg-white/30" : ""
                }`}
              />
            )}
          </span>
          <span
            className={`text-sm ${
              card.variant === "primary" ? "text-white/80" : "text-slate-500"
            }`}
          >
            {card.sub}
          </span>
        </MotionPanel>
      ))}
    </div>
  );
};

export default StatsCards;
