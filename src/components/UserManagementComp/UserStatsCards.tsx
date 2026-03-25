import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";

type Stats = {
  total: number | null;
  active: number | null;
  suspended: number | null;
  banned: number | null;
};

type Card = {
  label: string;
  value: number | null;
  sub: string;
  variant?: "primary";
};

const StatsCards: React.FC = () => {
  const { token } = useAuth();

  const [stats, setStats] = useState<Stats>({
    total: null,
    active: null,
    suspended: null,
    banned: null,
  });

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const [usersRes, statusRes] = await Promise.all([
          axios.get(`${import.meta.env.VITE_API_URL}/api/stats/users`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          axios.get(`${import.meta.env.VITE_API_URL}/api/stats/users/status`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        setStats({
          total: usersRes.data.total,
          active: statusRes.data.active,
          suspended: statusRes.data.suspended,
          banned: statusRes.data.banned,
        });
      } catch (err) {
        console.error(err);
      }
    };

    fetchStats();
  }, [token]);

  const cards: Card[] = [
    {
      label: "Total Users",
      value: stats.total,
      sub: "All Users",
      variant: "primary",
    },
    {
      label: "Active",
      value: stats.active,
      sub: "Currently Active",
    },
    {
      label: "Suspended",
      value: stats.suspended,
      sub: "Temp Disabled",
    },
    {
      label: "Banned",
      value: stats.banned,
      sub: "Permanently Blocked",
    },
  ];

  return (
    <div className="flex flex-col md:flex-row gap-6 mb-8 w-full">
      {cards.map((card) => (
        <div
          key={card.label}
          className={`
            flex-1 rounded-xl p-6 flex flex-col gap-2 
            transition-all duration-300

            ${
              card.variant === "primary"
                ? "bg-primary text-white shadow-xl shadow-primary/20"
                : "bg-white border border-slate-200 shadow-sm"
            }
          `}
        >
          <span
            className={`
              text-xs font-semibold tracking-widest uppercase
              ${card.variant === "primary" ? "text-white/70" : "text-slate-500"}
            `}
          >
            {card.label}
          </span>

          <span
            className={`
              text-3xl font-bold
              ${card.variant === "primary" ? "text-white" : "text-primary"}
            `}
          >
            {card.value !== null ? card.value.toLocaleString() : "—"}
          </span>

          <span
            className={`
              text-sm
              ${card.variant === "primary" ? "text-white/80" : "text-slate-500"}
            `}
          >
            {card.sub}
          </span>
        </div>
      ))}
    </div>
  );
};

export default StatsCards;
