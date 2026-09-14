import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
  SkeletonBlock,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";

interface TrendPoint {
  label: string;
  value?: number;
  opened?: number;
  resolved?: number;
  total?: number;
  successful?: number;
  failed?: number;
}

interface MobileHealthResponse {
  generatedAt: string;
  health: "operational" | "warning" | "critical";
  warnings: string[];
  mobile: {
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    suspendedUsers: number;
    bannedUsers: number;
    pendingDeletionUsers: number;
    deletedUsers: number;
    newUsers7d: number;
    newUsers30d: number;
    activeUsers7d: number;
    activeUsers30d: number;
    pendingDeletionRequests: number;
    pushTokenUsers: number;
  };
  content: {
    approved_active: number;
    pending_review: number;
    rejected: number;
    revision: number;
    inactive_posts: number;
    missing_owner: number;
    missing_type: number;
    approved_without_media_or_text: number;
    recipe_posts_without_recipe: number;
    pendingPosts: Array<Record<string, string | null>>;
    stalePosts: Array<Record<string, string | null>>;
  };
  reports: {
    openReports: number;
    staleReports: Array<Record<string, string | null>>;
    resolvedReportsMissingActions: number;
    summary: Array<{
      status: string;
      report_type: string | null;
      target_subtype: string | null;
      count: number;
    }>;
  };
  moderation: {
    pendingFlags: number;
    inconsistentFlags: Array<Record<string, string | number | null>>;
    flaggedSummary: Array<{
      content_type: string;
      status: string;
      resolution: string | null;
      count: number;
    }>;
    suspendedUsers: number;
    bannedUsers: number;
    userModerationSummary: Array<{
      status: string;
      ban_type: string | null;
      count: number;
    }>;
  };
  engagement: {
    notifications24h: number;
    unreadNotifications: number;
    aiRequests7d: number;
    failedAiRequests7d: number;
    featureEvents7d: number;
    pendingPayments: number;
  };
  ai: {
    totalAllTime: number;
    total7d: number;
    successful7d: number;
    failed7d: number;
    successRate7d: number;
    avgResponseMs: number;
    p95ResponseMs: number;
    tokens7d: number;
    users7d: number;
    avgRating30d: number | null;
    latestRequestAt: string | null;
    suggestionsGenerated30d: number;
    suggestionsAccepted30d: number;
    suggestionsCooked30d: number;
    suggestionAcceptanceRate30d: number;
    avgConfidence30d: number | null;
    avgSuggestionRating30d: number | null;
    latestSuggestionAt: string | null;
    requestTypes: Array<{
      request_type: string;
      total: number;
      failed: number;
      avg_response_ms: number | null;
    }>;
    recentErrors: Array<{
      request_id: string;
      request_type: string;
      model_version: string | null;
      response_time_ms: number | null;
      error_message: string | null;
      created_at: string | null;
    }>;
  };
  system: {
    dbResponseTimeMs: number;
    latestBackup: {
      status: string | null;
      integrity_status: string | null;
      started_at: string | null;
      completed_at: string | null;
    } | null;
    recentAudit: Array<{
      id: number;
      admin_email: string | null;
      module: string;
      action: string;
      description: string;
      created_at: string | null;
    }>;
  };
  trends: {
    activeUsers: TrendPoint[];
    newUsers: TrendPoint[];
    postsCreated: TrendPoint[];
    reports: TrendPoint[];
    aiRequests: TrendPoint[];
  };
}

const API_URL = import.meta.env.VITE_API_URL;

const toneStyles = {
  primary: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-red-200 bg-red-50 text-red-700",
  neutral: "border-slate-200 bg-white text-slate-700",
};

const formatDateTime = (value: unknown) => {
  if (typeof value !== "string" || !value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

const SignalTile = ({
  title,
  value,
  helper,
  icon,
  tone = "neutral",
  progress,
  details,
}: {
  title: string;
  value: number | string;
  helper: string;
  icon: string;
  tone?: keyof typeof toneStyles;
  progress?: number;
  details: Array<{ label: string; value: number | string }>;
}) => {
  const dotClassName =
    tone === "danger"
      ? "bg-red-400"
      : tone === "warning"
        ? "bg-amber-300"
        : tone === "primary"
          ? "bg-emerald-400"
          : "bg-slate-300";
  const progressColor =
    tone === "danger"
      ? "bg-red-500"
      : tone === "warning"
        ? "bg-amber-500"
        : tone === "primary"
          ? "bg-emerald-600"
          : "bg-primary";
  const safeProgress = Math.max(0, Math.min(progress ?? 0, 100));

  return (
    <div className={`rounded-lg border p-5 shadow-sm ${toneStyles[tone]}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${dotClassName}`} />
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</p>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900">{typeof value === "number" ? value.toLocaleString() : value}</p>
          <p className="mt-1 text-xs text-slate-500">{helper}</p>
        </div>
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/70 text-primary shadow-sm ring-1 ring-black/5">
          <span className="material-icons">{icon}</span>
        </div>
      </div>
      {progress !== undefined ? (
        <div className="mt-4">
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className={`h-full rounded-full ${progressColor}`} style={{ width: `${safeProgress}%` }} />
          </div>
        </div>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        {details.map((detail) => (
          <div key={detail.label} className="rounded-md bg-white/70 px-3 py-2 ring-1 ring-black/5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{detail.label}</p>
            <p className="mt-1 text-sm font-bold text-slate-800">
              {typeof detail.value === "number" ? detail.value.toLocaleString() : detail.value}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};

const TrendPanel = ({
  title,
  metric,
  data,
  lines,
}: {
  title: string;
  metric: string;
  data: TrendPoint[];
  lines: Array<{ key: keyof TrendPoint; name: string; color: string }>;
}) => (
  <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <p className="mt-1 font-mono text-[11px] text-slate-400">{metric}</p>
      </div>
      <span className="material-icons text-primary">show_chart</span>
    </div>
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
          <CartesianGrid stroke="#E2E8F0" strokeDasharray="4 4" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748B" }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{
              borderRadius: 8,
              border: "1px solid #CBD5E1",
              fontSize: 12,
            }}
          />
          {lines.map((line) => (
            <Line
              key={String(line.key)}
              type="monotone"
              dataKey={line.key}
              name={line.name}
              stroke={line.color}
              strokeWidth={2.4}
              dot={{ r: 2.5 }}
              activeDot={{ r: 5 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>
);

const MiniTable = ({
  title,
  emptyText,
  rows,
  columns,
}: {
  title: string;
  emptyText: string;
  rows: Array<Record<string, unknown>>;
  columns: Array<{ key: string; label: string; render?: (row: Record<string, unknown>) => string }>;
}) => (
  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-slate-100 px-5 py-4">
      <h2 className="text-base font-bold text-slate-900">{title}</h2>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="bg-slate-50">
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-500"
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-slate-400">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={String(row.id ?? row.report_id ?? index)} className="hover:bg-slate-50/80">
                {columns.map((column) => (
                  <td key={column.key} className="px-4 py-3 text-slate-600">
                    {column.render ? column.render(row) : String(row[column.key] ?? "-")}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  </div>
);

const MobileHealth = () => {
  const { token } = useAuth();
  const [data, setData] = useState<MobileHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHealth = async () => {
    if (!token) return;

    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/api/stats/mobile-health`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(payload?.message || "Unable to load mobile health");
      }

      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load mobile health");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
  }, [token]);

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />
      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Mobile Health</h1>
              <p className="mt-1 text-secondary">
                Monitor mobile app readiness, content queues, reports, and safety signals.
              </p>
            </div>
            <button
              type="button"
              onClick={loadHealth}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="material-icons text-base">refresh</span>
              Refresh
            </button>
          </div>

          {loading ? (
            <div className="space-y-4">
              <div className="grid gap-4 xl:grid-cols-3">
                {Array.from({ length: 3 }, (_, index) => (
                  <SkeletonBlock key={index} className="h-32 rounded-lg" />
                ))}
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                {Array.from({ length: 2 }, (_, index) => (
                  <SkeletonBlock key={index} className="h-32 rounded-lg" />
                ))}
              </div>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-5 text-red-700">
              <p className="font-bold">Mobile health unavailable</p>
              <p className="mt-1 text-sm">{error}</p>
            </div>
          ) : data ? (
            <div className="space-y-6">
              <div className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-3">
                  <MotionPanel delayMs={0}>
                    <SignalTile
                      title="App Health"
                      value={data.health === "operational" ? "Operational" : "Needs Review"}
                      helper={`${data.warnings.length} active warning${data.warnings.length === 1 ? "" : "s"}`}
                      icon="monitor_heart"
                      tone={data.health === "operational" ? "primary" : "warning"}
                      progress={data.health === "operational" ? 100 : 66}
                      details={[
                        { label: "Warnings", value: data.warnings.length },
                        { label: "DB", value: `${data.system.dbResponseTimeMs}ms` },
                      ]}
                    />
                  </MotionPanel>

                  <MotionPanel delayMs={35}>
                    <SignalTile
                      title="Active Users"
                      value={data.mobile.activeUsers}
                      helper={`${data.mobile.activeUsers30d} active users in 30 days`}
                      icon="groups"
                      progress={data.mobile.totalUsers > 0 ? (data.mobile.activeUsers / data.mobile.totalUsers) * 100 : 0}
                      details={[
                        { label: "New 7d", value: data.mobile.newUsers7d },
                        { label: "Deletion", value: data.mobile.pendingDeletionRequests },
                      ]}
                    />
                  </MotionPanel>

                  <MotionPanel delayMs={70}>
                    <SignalTile
                      title="Approved Feed"
                      value={data.content.approved_active}
                      helper={`${data.content.pending_review} waiting for moderation`}
                      icon="dynamic_feed"
                      tone={data.content.pending_review > 0 ? "warning" : "primary"}
                      progress={data.content.pending_review > 0 ? 72 : 100}
                      details={[
                        { label: "Missing owner", value: data.content.missing_owner },
                        { label: "Recipe gaps", value: data.content.recipe_posts_without_recipe },
                      ]}
                    />
                  </MotionPanel>
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <MotionPanel delayMs={105}>
                    <SignalTile
                      title="Open Reports"
                      value={data.reports.openReports}
                      helper={`${data.reports.staleReports.length} sample reports older than 24h`}
                      icon="flag"
                      tone={data.reports.openReports > 0 ? "warning" : "primary"}
                      progress={data.reports.openReports > 0 ? 58 : 100}
                      details={[
                        { label: "Stale", value: data.reports.staleReports.length },
                        { label: "No action", value: data.reports.resolvedReportsMissingActions },
                      ]}
                    />
                  </MotionPanel>

                  <MotionPanel delayMs={140}>
                    <SignalTile
                      title="Scanner Queue"
                      value={data.moderation.pendingFlags}
                      helper={`${data.moderation.inconsistentFlags.length} inconsistent flag samples`}
                      icon="policy"
                      tone={data.moderation.pendingFlags > 0 || data.moderation.inconsistentFlags.length > 0 ? "danger" : "primary"}
                      progress={data.moderation.pendingFlags > 0 || data.moderation.inconsistentFlags.length > 0 ? 35 : 100}
                      details={[
                        { label: "Inconsistent", value: data.moderation.inconsistentFlags.length },
                        { label: "Suspended", value: data.moderation.suspendedUsers },
                      ]}
                    />
                  </MotionPanel>
                </div>
              </div>

              <div className="grid gap-6 xl:grid-cols-3">
                <TrendPanel
                  title="Daily Active Users"
                  metric="daily_active_users.unique_users"
                  data={data.trends.activeUsers}
                  lines={[{ key: "value", name: "Active users", color: "#0F766E" }]}
                />
                <TrendPanel
                  title="New Users"
                  metric="users.created_at"
                  data={data.trends.newUsers}
                  lines={[{ key: "value", name: "New users", color: "#2563EB" }]}
                />
                <TrendPanel
                  title="Posts Created"
                  metric="posts.created_at"
                  data={data.trends.postsCreated}
                  lines={[{ key: "value", name: "Posts", color: "#B45309" }]}
                />
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <TrendPanel
                  title="Reports Flow"
                  metric="reports.created_at / reports.reviewed_at"
                  data={data.trends.reports}
                  lines={[
                    { key: "opened", name: "Opened", color: "#DC2626" },
                    { key: "resolved", name: "Resolved", color: "#16A34A" },
                  ]}
                />
                <TrendPanel
                  title="AI Requests"
                  metric="ai_requests.created_at"
                  data={data.trends.aiRequests}
                  lines={[
                    { key: "total", name: "Total", color: "#7C3AED" },
                    { key: "successful", name: "Successful", color: "#16A34A" },
                    { key: "failed", name: "Failed", color: "#DC2626" },
                  ]}
                />
              </div>
              {data.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-amber-800">
                  <h2 className="text-sm font-bold uppercase tracking-wide">Needs Attention</h2>
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {data.warnings.map((warning) => (
                      <div key={warning} className="flex items-start gap-2 text-sm">
                        <span className="material-icons mt-0.5 text-base">warning</span>
                        <span>{warning}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-6 xl:grid-cols-2">
                <MiniTable
                  title="Open Reports Older Than 24h"
                  emptyText="No stale open reports."
                  rows={data.reports.staleReports}
                  columns={[
                    { key: "report_id", label: "Report ID" },
                    { key: "report_type", label: "Type" },
                    { key: "status", label: "Status" },
                    { key: "created_at", label: "Created", render: (row) => formatDateTime(row.created_at) },
                  ]}
                />
                <MiniTable
                  title="Recent AI Errors"
                  emptyText="No recent AI errors."
                  rows={data.ai.recentErrors}
                  columns={[
                    { key: "request_type", label: "Type" },
                    { key: "model_version", label: "Model" },
                    { key: "response_time_ms", label: "Latency", render: (row) => `${row.response_time_ms ?? 0}ms` },
                    { key: "created_at", label: "Time", render: (row) => formatDateTime(row.created_at) },
                  ]}
                />
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <MiniTable
                  title="AI Request Types"
                  emptyText="No AI requests in the last 30 days."
                  rows={data.ai.requestTypes}
                  columns={[
                    { key: "request_type", label: "Type" },
                    { key: "total", label: "Total" },
                    { key: "failed", label: "Failed" },
                    { key: "avg_response_ms", label: "Avg Latency", render: (row) => `${row.avg_response_ms ?? 0}ms` },
                  ]}
                />
                <MiniTable
                  title="Recent Admin Activity"
                  emptyText="No recent audit activity."
                  rows={data.system.recentAudit}
                  columns={[
                    { key: "admin_email", label: "Admin" },
                    { key: "module", label: "Module" },
                    { key: "action", label: "Action" },
                    { key: "created_at", label: "Time", render: (row) => formatDateTime(row.created_at) },
                  ]}
                />
              </div>

              <div className="grid gap-6 xl:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Mobile Users</h2>
                  <div className="mt-4 space-y-3 text-sm">
                    <p className="flex justify-between"><span className="text-slate-500">New 7d</span><strong>{data.mobile.newUsers7d}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">New 30d</span><strong>{data.mobile.newUsers30d}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Push token users</span><strong>{data.mobile.pushTokenUsers}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Pending deletion requests</span><strong>{data.mobile.pendingDeletionRequests}</strong></p>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Content Safety</h2>
                  <div className="mt-4 space-y-3 text-sm">
                    <p className="flex justify-between"><span className="text-slate-500">Rejected</span><strong>{data.content.rejected}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Revision</span><strong>{data.content.revision}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Missing owner</span><strong>{data.content.missing_owner}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Recipe sync gaps</span><strong>{data.content.recipe_posts_without_recipe}</strong></p>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">Engagement Signals</h2>
                  <div className="mt-4 space-y-3 text-sm">
                    <p className="flex justify-between"><span className="text-slate-500">Notifications 24h</span><strong>{data.engagement.notifications24h}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Unread notifications</span><strong>{data.engagement.unreadNotifications}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Feature events 7d</span><strong>{data.engagement.featureEvents7d}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Pending payments</span><strong>{data.engagement.pendingPayments}</strong></p>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-base font-bold text-slate-900">AI Usage</h2>
                  <div className="mt-4 space-y-3 text-sm">
                    <p className="flex justify-between"><span className="text-slate-500">Request logs</span><strong>{data.ai.totalAllTime}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Latest request</span><strong>{formatDateTime(data.ai.latestRequestAt)}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Tokens 7d</span><strong>{data.ai.tokens7d.toLocaleString()}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Avg latency</span><strong>{data.ai.total7d > 0 ? `${data.ai.avgResponseMs}ms` : "No logs"}</strong></p>
                    <p className="flex justify-between"><span className="text-slate-500">Suggestions accepted</span><strong>{data.ai.suggestionAcceptanceRate30d}%</strong></p>
                  </div>
                </div>
              </div>

              <p className="text-right text-xs text-slate-400">
                Last generated {formatDateTime(data.generatedAt)}
              </p>
            </div>
          ) : null}
        </div>
      </main>
      <Footer />
    </section>
  );
};

export default MobileHealth;
