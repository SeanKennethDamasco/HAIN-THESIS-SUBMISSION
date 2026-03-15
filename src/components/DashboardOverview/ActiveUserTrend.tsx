import { useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

type Range = "7 Days" | "28 Days" | "60 Days" | "Custom";

const data28: { date: string; users: number }[] = [
  { date: "Oct 1", users: 1200 },
  { date: "Oct 3", users: 2800 },
  { date: "Oct 5", users: 2400 },
  { date: "Oct 8", users: 2600 },
  { date: "Oct 10", users: 2100 },
  { date: "Oct 13", users: 1800 },
  { date: "Oct 15", users: 2200 },
  { date: "Oct 17", users: 2000 },
  { date: "Oct 19", users: 800 },
  { date: "Oct 22", users: 3200 },
  { date: "Oct 24", users: 2900 },
  { date: "Oct 26", users: 1400 },
  { date: "Oct 28", users: 2600 },
];

const data7: { date: string; users: number }[] = [
  { date: "Oct 22", users: 3200 },
  { date: "Oct 23", users: 2900 },
  { date: "Oct 24", users: 2700 },
  { date: "Oct 25", users: 1900 },
  { date: "Oct 26", users: 1400 },
  { date: "Oct 27", users: 2100 },
  { date: "Oct 28", users: 2600 },
];

const data60: { date: string; users: number }[] = [
  { date: "Sep 1", users: 900 },
  { date: "Sep 5", users: 1800 },
  { date: "Sep 10", users: 2100 },
  { date: "Sep 15", users: 1600 },
  { date: "Sep 20", users: 2400 },
  { date: "Sep 25", users: 1900 },
  { date: "Oct 1", users: 1200 },
  { date: "Oct 5", users: 2400 },
  { date: "Oct 10", users: 2100 },
  { date: "Oct 15", users: 2200 },
  { date: "Oct 22", users: 3200 },
  { date: "Oct 28", users: 2600 },
];

const rangeData: Record<Range, { date: string; users: number }[]> = {
  "7 Days": data7,
  "28 Days": data28,
  "60 Days": data60,
  Custom: data28,
};

const ActiveUserTrend = () => {
  const [activeRange, setActiveRange] = useState<Range>("28 Days");
  const data = rangeData[activeRange];

  const totalUsers = 48901;
  const growth = "+12%";
  const target = 60000;
  const avgDaily = 1746;
  const peakDaily = 2104;
  const retention = "68.2%";
  const progressPct = Math.min((totalUsers / target) * 100, 100);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 col-span-1 lg:col-span-2 mt-8">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h2 className="text-base font-bold text-slate-800">
            Active Users Trend
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitor engagement growth over time.
          </p>
        </div>
        {/* Range Buttons */}
        <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
          {(["7 Days", "28 Days", "60 Days", "Custom"] as Range[]).map(
            (range) => (
              <button
                key={range}
                onClick={() => setActiveRange(range)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  activeRange === range
                    ? "text-white"
                    : "text-slate-500 hover:text-slate-700"
                }`}
                style={
                  activeRange === range ? { backgroundColor: "#D97706" } : {}
                }
              >
                {range}
              </button>
            ),
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex gap-6  mt-5">
        {/* Left Stats */}
        <div className="flex flex-col justify-between min-w-[160px] mt-5">
          {/* Monthly Active Users */}
          <div className="bg-slate-50 rounded-xl p-4 mb-4">
            <p className="text-xs text-slate-400 mb-1">Monthly Active Users</p>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-800">
                {totalUsers.toLocaleString()}
              </span>
              <span
                className="text-xs font-semibold"
                style={{ color: "#16a34a" }}
              >
                {growth}
              </span>
            </div>
            {/* Progress bar */}
            <div className="mt-3">
              <div className="w-full bg-slate-200 rounded-full h-1.5">
                <div
                  className="h-1.5 rounded-full"
                  style={{
                    width: `${progressPct}%`,
                    backgroundColor: "#D97706",
                  }}
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1 uppercase tracking-wider">
                Target: {target.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Stats */}
          <div className="space-y-4">
            <div>
              <p className="text-xs text-slate-400">Avg. Daily</p>
              <p className="text-sm font-bold text-slate-800">
                {avgDaily.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Peak Daily</p>
              <p className="text-sm font-bold" style={{ color: "#D97706" }}>
                {peakDaily.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Retention</p>
              <p className="text-sm font-bold text-slate-800">{retention}</p>
            </div>
          </div>
        </div>

        {/* Chart */}
        <div className="flex-1 h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
            >
              <defs>
                <linearGradient id="userGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#D97706" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#D97706" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#94a3b8" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Area
                type="monotone"
                dataKey="users"
                stroke="#D97706"
                strokeWidth={2.5}
                fill="url(#userGradient)"
                dot={false}
                activeDot={{ r: 4, fill: "#D97706" }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

export default ActiveUserTrend;
