import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";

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

const StatsCards: React.FC = () => {
  const { token } = useAuth();
  const [totalUsers, setTotalUsers] = useState<number | null>(null);
  const [totalRecipes, setTotalRecipes] = useState<number | null>(null);
  const [totalReports, setTotalReports] = useState<number | null>(null);

  useEffect(() => {
    const fetchStats = async () => {
      const config = {
        headers: { Authorization: `Bearer ${token}` },
      };
      const baseUrl = import.meta.env.VITE_API_URL;

      axios
        .get(`${baseUrl}/api/stats/users`, config)
        .then((res) => setTotalUsers(res.data.total))
        .catch((err) =>
          console.error("Users API Error:", err.response?.data || err.message),
        );

      axios
        .get(`${baseUrl}/api/stats/recipes`, config)
        .then((res) => setTotalRecipes(res.data.total))
        .catch((err) =>
          console.error(
            "Recipes API Error:",
            err.response?.data || err.message,
          ),
        );

      axios
        .get(`${baseUrl}/api/stats/reports`, config)
        .then((res) => setTotalReports(res.data.total))
        .catch((err) =>
          console.error(
            "Reports API Error:",
            err.response?.data || err.message,
          ),
        );
    };

    if (token) {
      fetchStats();
    }
  }, [token]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
      <MotionPanel
        delayMs={80}
        className="bg-primary rounded-xl p-6 text-white shadow-xl shadow-primary/20 relative overflow-hidden group"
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
            value={totalUsers}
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
        className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex flex-col"
      >
        <div className="flex justify-between items-start mb-4">
          <div className="p-2 bg-white rounded-lg shadow-sm">
            <span className="material-icons text-secondary">
              restaurant_menu
            </span>
          </div>
          <div className="text-right">
            <StatValue
              value={totalRecipes}
              className="text-2xl font-bold text-primary"
              skeletonClassName="ml-auto h-8 w-20"
            />
            <p className="text-secondary text-xs font-medium uppercase tracking-wider">
              Total Recipes
            </p>
          </div>
        </div>
        <div className="mt-auto grid grid-cols-3 gap-2 border-t border-slate-200 pt-4">
          <div className="text-center">
            <p className="text-xs text-slate-500">Pending</p>
            <p className="font-bold text-primary-accent">45</p>
          </div>
          <div className="text-center border-x border-slate-200 px-2">
            <p className="text-xs text-slate-500">Approved</p>
            <p className="font-bold text-primary">
              {totalRecipes !== null ? totalRecipes.toLocaleString() : "N/A"}
            </p>
          </div>
          <div className="text-center">
            <p className="text-xs text-slate-500">Rejected</p>
            <p className="font-bold text-red-500">125</p>
          </div>
        </div>
      </MotionPanel>

      <MotionPanel
        delayMs={200}
        className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex items-center gap-4"
      >
        <div className="p-4 bg-orange-100 rounded-full">
          <span className="material-icons text-primary-accent text-3xl">
            flag
          </span>
        </div>
        <div>
          <StatValue
            value={totalReports}
            className="text-3xl font-bold text-primary"
            skeletonClassName="h-9 w-24"
          />
          <p className="text-secondary text-sm font-medium">
            Open Reports Count
          </p>
          <p className="text-[10px] text-primary-accent font-semibold mt-1">
            Requires Attention
          </p>
        </div>
      </MotionPanel>
    </div>
  );
};

export default StatsCards;
