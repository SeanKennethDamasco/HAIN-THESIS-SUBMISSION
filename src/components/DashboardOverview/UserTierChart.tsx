import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";

interface TierData {
  free: number;
  premium: number;
  total: number;
}

const UserTierChart: React.FC = () => {
  const { token } = useAuth();
  const [tiers, setTiers] = useState<TierData>({
    free: 0,
    premium: 0,
    total: 0,
  });

  useEffect(() => {
    const fetchTiers = async () => {
      try {
        const res = await axios.get(
          `${import.meta.env.VITE_API_URL}/api/stats/user-tiers`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        setTiers(res.data);
      } catch (err) {
        console.error(err);
      }
    };
    fetchTiers();
  }, [token]);

  const freePct =
    tiers.total > 0 ? Math.round((tiers.free / tiers.total) * 100) : 0;
  const circumference = 251.2;
  const freeOffset = circumference - (freePct / 100) * circumference;

  return (
    <div className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h3 className="text-lg font-bold text-primary">
            User Tier Distribution
          </h3>
          <p className="text-sm text-slate-500">Premium vs. Free Ratio</p>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center">
        <div className="relative w-48 h-48 mb-8">
          <svg
            className="w-full h-full transform -rotate-90"
            viewBox="0 0 100 100"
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
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-2xl font-bold text-primary">{freePct}%</span>
            <span className="text-[10px] text-slate-500 font-medium">
              Free Tier Users
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 w-full max-w-xs">
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-primary-accent flex-shrink-0"></div>
            <div>
              <p className="text-xs text-slate-500 font-medium">Premium</p>
              <p className="text-lg font-bold text-primary">
                {tiers.premium.toLocaleString()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-secondary/20 flex-shrink-0"></div>
            <div>
              <p className="text-xs text-slate-500 font-medium">Free</p>
              <p className="text-lg font-bold text-primary">
                {tiers.free.toLocaleString()}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserTierChart;
