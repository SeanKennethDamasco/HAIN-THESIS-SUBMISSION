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
import type { DashboardNavigationTarget } from "../components/DashboardOverview/StatsCard";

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

type TrendMetric = "activeUsers" | "newUsers" | "postsCreated" | "reports" | "aiRequests";
type EvidenceView = "reports" | "aiErrors";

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
  details,
  action,
}: {
  title: string;
  value: number | string;
  helper: string;
  icon: string;
  tone?: keyof typeof toneStyles;
  details: Array<{ label: string; value: number | string }>;
  action?: { label: string; onClick: () => void };
}) => {
  const dotClassName =
    tone === "danger"
      ? "bg-red-400"
      : tone === "warning"
        ? "bg-amber-300"
        : tone === "primary"
          ? "bg-emerald-400"
          : "bg-slate-300";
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
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md border border-current/20 bg-white/80 px-3 text-sm font-bold transition-[transform,background-color] duration-150 hover:bg-white active:translate-y-px"
        >
          {action.label}
          <span className="material-icons text-base">arrow_forward</span>
        </button>
      ) : null}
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
  embedded = false,
}: {
  title: string;
  emptyText: string;
  rows: Array<Record<string, unknown>>;
  columns: Array<{ key: string; label: string; render?: (row: Record<string, unknown>) => string }>;
  embedded?: boolean;
}) => (
  <div className={embedded ? "overflow-hidden bg-white" : "overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm"}>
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

const MobileHealth = ({
  onNavigate,
}: {
  onNavigate?: (target: DashboardNavigationTarget) => void;
}) => {
  const { token } = useAuth();
  const [data, setData] = useState<MobileHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedTrend, setSelectedTrend] = useState<TrendMetric>("activeUsers");
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceView>("reports");

  const trendOptions: Array<{ id: TrendMetric; label: string; title: string; metric: string; lines: Array<{ key: keyof TrendPoint; name: string; color: string }> }> = [
    { id: "activeUsers", label: "Active users", title: "Daily Active Users", metric: "daily_active_users.unique_users", lines: [{ key: "value", name: "Active users", color: "#0F766E" }] },
    { id: "newUsers", label: "New users", title: "New Users", metric: "users.created_at", lines: [{ key: "value", name: "New users", color: "#2563EB" }] },
    { id: "postsCreated", label: "Posts", title: "Posts Created", metric: "posts.created_at", lines: [{ key: "value", name: "Posts", color: "#B45309" }] },
    { id: "reports", label: "Reports", title: "Reports Flow", metric: "reports.created_at / reports.reviewed_at", lines: [{ key: "opened", name: "Opened", color: "#DC2626" }, { key: "resolved", name: "Resolved", color: "#16A34A" }] },
    { id: "aiRequests", label: "AI requests", title: "AI Requests", metric: "ai_requests.created_at", lines: [{ key: "total", name: "Total", color: "#7C3AED" }, { key: "successful", name: "Successful", color: "#16A34A" }, { key: "failed", name: "Failed", color: "#DC2626" }] },
  ];
  const selectedTrendOption = trendOptions.find((option) => option.id === selectedTrend) ?? trendOptions[0];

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
              {data.warnings.length > 0 && (
                <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900" aria-labelledby="mobile-health-attention">
                  <div className="flex items-start gap-3">
                    <span className="material-icons mt-0.5 text-xl" aria-hidden="true">warning</span>
                    <div>
                      <h2 id="mobile-health-attention" className="text-base font-bold">Needs attention</h2>
                      <p className="mt-1 text-sm">Review these signals before moving to the wider activity trends.</p>
                    </div>
                  </div>
                  <ul className="mt-4 grid gap-2 text-sm md:grid-cols-2">
                    {data.warnings.map((warning) => (
                      <li key={warning} className="rounded-md border border-amber-200/80 bg-white/60 px-3 py-2">{warning}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="space-y-4" aria-labelledby="mobile-health-queues">
                <div>
                  <h2 id="mobile-health-queues" className="text-lg font-bold text-slate-900">Action queues</h2>
                  <p className="mt-1 text-sm text-slate-500">Open work that may require an admin or moderator decision.</p>
                </div>
                <div className="grid gap-4 xl:grid-cols-2">
                  <MotionPanel delayMs={0}>
                    <SignalTile
                      title="Open reports"
                      value={data.reports.openReports}
                      helper={`${data.reports.staleReports.length} sampled report${data.reports.staleReports.length === 1 ? "" : "s"} older than 24h`}
                      icon="flag"
                      tone={data.reports.openReports > 0 ? "warning" : "primary"}
                      details={[
                        { label: "Stale", value: data.reports.staleReports.length },
                        { label: "Missing action", value: data.reports.resolvedReportsMissingActions },
                      ]}
                      action={{ label: "Review reports", onClick: () => onNavigate?.({ view: "reports", reportView: "posts" }) }}
                    />
                  </MotionPanel>
                  <MotionPanel delayMs={35}>
                    <SignalTile
                      title="Scanner queue"
                      value={data.moderation.pendingFlags}
                      helper={`${data.moderation.inconsistentFlags.length} inconsistent flag sample${data.moderation.inconsistentFlags.length === 1 ? "" : "s"}`}
                      icon="policy"
                      tone={data.moderation.pendingFlags > 0 || data.moderation.inconsistentFlags.length > 0 ? "danger" : "primary"}
                      details={[
                        { label: "Inconsistent", value: data.moderation.inconsistentFlags.length },
                        { label: "Suspended", value: data.moderation.suspendedUsers },
                      ]}
                      action={{ label: "Open moderation", onClick: () => onNavigate?.({ view: "content", type: "standard" }) }}
                    />
                  </MotionPanel>
                </div>
              </section>

              <section className="space-y-4" aria-labelledby="mobile-health-snapshot">
                <div>
                  <h2 id="mobile-health-snapshot" className="text-lg font-bold text-slate-900">Service snapshot</h2>
                  <p className="mt-1 text-sm text-slate-500">Current app, member, and published-content signals.</p>
                </div>
                <div className="grid gap-4 xl:grid-cols-3">
                  <MotionPanel delayMs={0}>
                    <SignalTile
                      title="App Health"
                      value={data.health === "operational" ? "Operational" : "Needs Review"}
                      helper={`${data.warnings.length} active warning${data.warnings.length === 1 ? "" : "s"}`}
                      icon="monitor_heart"
                      tone={data.health === "operational" ? "primary" : "warning"}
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
                      details={[
                        { label: "Missing owner", value: data.content.missing_owner },
                        { label: "Recipe gaps", value: data.content.recipe_posts_without_recipe },
                      ]}
                    />
                  </MotionPanel>
                </div>
              </section>

              <section className="space-y-4" aria-labelledby="mobile-health-evidence">
                <div>
                  <h2 id="mobile-health-evidence" className="text-lg font-bold text-slate-900">Review desk</h2>
                  <p className="mt-1 text-sm text-slate-500">Inspect one priority evidence stream at a time without splitting your attention across cards.</p>
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex gap-2 overflow-x-auto border-b border-slate-100 p-3" role="tablist" aria-label="Review desk evidence">
                    <button type="button" role="tab" aria-selected={selectedEvidence === "reports"} onClick={() => setSelectedEvidence("reports")} className={`min-h-11 shrink-0 whitespace-nowrap rounded-md px-3 text-sm font-bold transition-colors ${selectedEvidence === "reports" ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50 hover:text-primary"}`}>
                      Stale reports ({data.reports.staleReports.length})
                    </button>
                    <button type="button" role="tab" aria-selected={selectedEvidence === "aiErrors"} onClick={() => setSelectedEvidence("aiErrors")} className={`min-h-11 shrink-0 whitespace-nowrap rounded-md px-3 text-sm font-bold transition-colors ${selectedEvidence === "aiErrors" ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50 hover:text-primary"}`}>
                      AI errors ({data.ai.recentErrors.length})
                    </button>
                  </div>
                  <div role="tabpanel" aria-label={selectedEvidence === "reports" ? "Stale reports" : "AI errors"}>
                    {selectedEvidence === "reports" ? (
                      <MiniTable embedded title="Open Reports Older Than 24h" emptyText="No stale open reports." rows={data.reports.staleReports} columns={[
                        { key: "report_id", label: "Report ID" }, { key: "report_type", label: "Type" }, { key: "status", label: "Status" }, { key: "created_at", label: "Created", render: (row) => formatDateTime(row.created_at) },
                      ]} />
                    ) : (
                      <MiniTable embedded title="Recent AI Errors" emptyText="No recent AI errors." rows={data.ai.recentErrors} columns={[
                        { key: "request_type", label: "Type" }, { key: "model_version", label: "Model" }, { key: "response_time_ms", label: "Latency", render: (row) => `${row.response_time_ms ?? 0}ms` }, { key: "created_at", label: "Time", render: (row) => formatDateTime(row.created_at) },
                      ]} />
                    )}
                  </div>
                </div>
              </section>

              <section className="space-y-4" aria-labelledby="mobile-health-trends">
                <div>
                  <h2 id="mobile-health-trends" className="text-lg font-bold text-slate-900">Activity trends</h2>
                  <p className="mt-1 text-sm text-slate-500">Use trends for context after urgent work is covered.</p>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Activity trend metric">
                  {trendOptions.map((option) => {
                    const isSelected = option.id === selectedTrend;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setSelectedTrend(option.id)}
                        className={`min-h-11 shrink-0 whitespace-nowrap rounded-md border px-3 text-sm font-bold transition-colors ${isSelected ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-600 hover:border-primary/40 hover:text-primary"}`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <div role="tabpanel" aria-label={selectedTrendOption.title}>
                  <TrendPanel
                    title={selectedTrendOption.title}
                    metric={selectedTrendOption.metric}
                    data={data.trends[selectedTrendOption.id]}
                    lines={selectedTrendOption.lines}
                  />
                </div>
              </section>

              <section className="grid gap-6 xl:grid-cols-3" aria-label="System pulse and operational history">
                <div className="xl:col-span-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-5 py-4">
                    <h2 className="text-lg font-bold text-slate-900">System pulse</h2>
                    <p className="mt-1 text-sm text-slate-500">A compact operational readout without repeating the same card pattern.</p>
                  </div>
                  <div className="divide-y divide-slate-100">
                    <div className="grid gap-4 px-5 py-4 md:grid-cols-[9rem_1fr]">
                      <h3 className="font-bold text-slate-900">Mobile users</h3>
                      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2"><div className="flex justify-between gap-3"><dt className="text-slate-500">New users, 7d</dt><dd className="font-bold">{data.mobile.newUsers7d}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">New users, 30d</dt><dd className="font-bold">{data.mobile.newUsers30d}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Push token users</dt><dd className="font-bold">{data.mobile.pushTokenUsers}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Deletion requests</dt><dd className="font-bold">{data.mobile.pendingDeletionRequests}</dd></div></dl>
                    </div>
                    <div className="grid gap-4 px-5 py-4 md:grid-cols-[9rem_1fr]">
                      <h3 className="font-bold text-slate-900">Content safety</h3>
                      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2"><div className="flex justify-between gap-3"><dt className="text-slate-500">Rejected</dt><dd className="font-bold">{data.content.rejected}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Revision</dt><dd className="font-bold">{data.content.revision}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Missing owner</dt><dd className="font-bold">{data.content.missing_owner}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Recipe sync gaps</dt><dd className="font-bold">{data.content.recipe_posts_without_recipe}</dd></div></dl>
                    </div>
                    <div className="grid gap-4 px-5 py-4 md:grid-cols-[9rem_1fr]">
                      <h3 className="font-bold text-slate-900">AI health</h3>
                      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2"><div className="flex justify-between gap-3"><dt className="text-slate-500">Tokens, 7d</dt><dd className="font-bold">{data.ai.tokens7d.toLocaleString()}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500">Average latency</dt><dd className="font-bold">{data.ai.total7d > 0 ? `${data.ai.avgResponseMs}ms` : "No logs"}</dd></div>{data.ai.requestTypes.map((requestType) => <div key={requestType.request_type} className="flex justify-between gap-3"><dt className="text-slate-500">{requestType.request_type}</dt><dd className="font-bold">{requestType.total} total · {requestType.failed} failed</dd></div>)}</dl>
                    </div>
                  </div>
                </div>
                <aside className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="text-lg font-bold text-slate-900">Operational history</h2>
                  <p className="mt-1 text-sm text-slate-500">Most recent admin activity.</p>
                  {data.system.recentAudit.length === 0 ? <p className="mt-6 text-sm text-slate-500">No recent admin activity.</p> : <ol className="mt-5 space-y-4">{data.system.recentAudit.map((activity) => <li key={activity.id} className="border-l-2 border-slate-200 pl-3"><p className="text-sm font-bold text-slate-800">{activity.action} · {activity.module}</p><p className="mt-1 text-xs text-slate-500">{activity.admin_email ?? "Admin"} · {formatDateTime(activity.created_at)}</p><p className="mt-1 text-sm text-slate-600">{activity.description}</p></li>)}</ol>}
                </aside>
              </section>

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
