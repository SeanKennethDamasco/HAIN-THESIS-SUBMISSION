import { useCallback, useEffect, useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";
import { asRecord, formatCount, toCountOrNull } from "./statsSafety";

type Range = "7 Days" | "28 Days" | "60 Days";

const rangeMap: Record<Range, string> = {
  "7 Days": "7",
  "28 Days": "28",
  "60 Days": "60",
};

interface TrendData {
  data: { date: string; users: number }[];
  avgDaily: number;
  peakDaily: number;
  total: number;
  totalDailyActivity: number;
  uniqueUsers: number;
}

const formatLastUpdated = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

const ActiveUserTrend = ({
  refreshKey = 0,
}: {
  refreshKey?: number;
}) => {
  const { token } = useAuth();
  const [activeRange, setActiveRange] = useState<Range>("28 Days");
  const [trend, setTrend] = useState<TrendData>({
    data: [],
    avgDaily: 0,
    peakDaily: 0,
    total: 0,
    totalDailyActivity: 0,
    uniqueUsers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const fetchTrend = useCallback(async () => {
    if (!token) return;

    try {
      setLoading(true);
      setError(null);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/stats/active-users?range=${rangeMap[activeRange]}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = asRecord(res.data);
      const counts = {
        avgDaily: toCountOrNull(body.avgDaily),
        peakDaily: toCountOrNull(body.peakDaily),
        total: toCountOrNull(body.total),
        totalDailyActivity: toCountOrNull(body.totalDailyActivity),
        uniqueUsers: toCountOrNull(body.uniqueUsers),
      };
      if (Object.values(counts).some((value) => value === null) || !Array.isArray(body.data)) {
        throw new Error("The server returned incomplete activity metrics.");
      }
      const data = body.data.map((point) => {
        const row = asRecord(point);
        const users = toCountOrNull(row.users);
        if (typeof row.date !== "string" || !row.date || users === null) {
          throw new Error("The server returned an invalid activity point.");
        }
        return { date: row.date, users };
      });
      setTrend({
        data,
        avgDaily: counts.avgDaily as number,
        peakDaily: counts.peakDaily as number,
        total: counts.total as number,
        totalDailyActivity: counts.totalDailyActivity as number,
        uniqueUsers: counts.uniqueUsers as number,
      });
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      setError("Unable to load active user trend data.");
    } finally {
      setLoading(false);
    }
  }, [activeRange, token]);

  useEffect(() => {
    void fetchTrend();
  }, [fetchTrend, refreshKey]);

  return (
    <MotionPanel
      delayMs={380}
      className="bg-white rounded-xl border border-slate-200 mt-4 shadow-sm p-6 col-span-1 lg:col-span-2"
    >
      <div className="flex items-start justify-between mb-6">
        <div>
          <h2 className="text-base font-bold text-slate-800">
            Active Users Trend
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitor daily engagement and unique active users over time.
          </p>
        </div>
        <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
          {(["7 Days", "28 Days", "60 Days"] as Range[]).map((range) => (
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
          ))}
        </div>
      </div>

      <div className="flex gap-6">
        <div className="flex flex-col justify-between min-w-[160px]">
          <div className="bg-slate-50 rounded-xl p-4 mb-4">
            <p className="text-xs text-slate-400 mb-1">Unique Active Users</p>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-800">
                {loading ? (
                  <SkeletonBlock className="h-8 w-20" />
                ) : (
                  error ? "N/A" : formatCount(trend.uniqueUsers)
                )}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Distinct users active in the selected range.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <p className="text-xs text-slate-400">Avg. Daily</p>
              <p className="text-sm font-bold text-slate-800">
                {loading || error ? "N/A" : formatCount(trend.avgDaily)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Peak Daily</p>
              <p className="text-sm font-bold" style={{ color: "#D97706" }}>
                {loading || error ? "N/A" : formatCount(trend.peakDaily)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Total Activity</p>
              <p className="text-sm font-bold text-slate-800">
                {loading || error ? "N/A" : formatCount(trend.totalDailyActivity)}
              </p>
            </div>
          </div>
        </div>

        <div className="w-full h-[300px]">
          {loading ? (
            <div className="h-full flex flex-col justify-end gap-3 px-4">
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-12 w-[92%]" />
              <SkeletonBlock className="h-16 w-[76%]" />
              <SkeletonBlock className="h-24 w-[88%]" />
            </div>
          ) : error ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <p className="text-sm font-semibold text-red-700">Trend Unavailable</p>
              <p className="mt-1 text-xs text-slate-500">{error}</p>
              <button
                onClick={fetchTrend}
                className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900"
              >
                Retry
              </button>
            </div>
          ) : trend.data.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm">
              No data available for this range.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trend.data}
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
          )}
        </div>
      </div>
      <p className="mt-4 text-right text-xs text-slate-400">
        {loading ? "Updating trend..." : `Last updated ${formatLastUpdated(lastUpdated) ?? "-"}`}
      </p>
    </MotionPanel>
  );
};

export default ActiveUserTrend;
