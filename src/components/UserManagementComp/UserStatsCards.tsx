import React, { useEffect, useState } from "react";
import axios from "axios";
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
    },
    { label: "Active", value: stats.active, sub: "In-Good Standing" },
    { label: "Suspended", value: stats.suspended, sub: "Temp Disabled" },
    { label: "Banned", value: stats.banned, sub: "Permanently Blocked" },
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
          className={`rounded-xl p-6 flex flex-col gap-2 transition-all duration-300 ${
            card.variant === "primary"
              ? "bg-primary text-white shadow-xl shadow-primary/20"
              : "bg-white border border-slate-200 shadow-sm"
          }`}
        >
          <span
            className={`text-xs font-semibold tracking-widest uppercase ${
              card.variant === "primary" ? "text-white/70" : "text-slate-500"
            }`}
          >
            {card.label}
          </span>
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
