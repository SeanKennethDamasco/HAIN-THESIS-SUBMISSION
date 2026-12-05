import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Footer from "../components/Footer";
import { useAuth } from "../context/AuthContext";
import type { DashboardNavigationTarget } from "../components/DashboardOverview/StatsCard";
import {
  buildSystemHealth,
  formatAge,
  type AttentionItem,
  type HealthTarget,
  type OverallState,
  type ServiceState,
} from "./systemHealthStatus";

const API_URL = import.meta.env.VITE_API_URL;

type TrendPoint = { label: string; value?: number; opened?: number; resolved?: number; total?: number; successful?: number; failed?: number };
type TrendId = "activeUsers" | "newUsers" | "postsCreated" | "reports" | "aiRequests";

const TRENDS: { id: TrendId; label: string; lines: { key: keyof TrendPoint; name: string; color: string }[] }[] = [
  { id: "activeUsers", label: "Active users", lines: [{ key: "value", name: "Active users", color: "#0F766E" }] },
  { id: "newUsers", label: "New users", lines: [{ key: "value", name: "New users", color: "#2563EB" }] },
  { id: "postsCreated", label: "Posts", lines: [{ key: "value", name: "Posts", color: "#B45309" }] },
  { id: "reports", label: "Reports", lines: [{ key: "opened", name: "Opened", color: "#DC2626" }, { key: "resolved", name: "Resolved", color: "#16A34A" }] },
  { id: "aiRequests", label: "AI requests", lines: [{ key: "successful", name: "Succeeded", color: "#16A34A" }, { key: "failed", name: "Failed", color: "#DC2626" }] },
];

const NOT_MEASURED = [
  { title: "Mobile app stability", text: "Crash-free sessions and app errors are not collected from the mobile app." },
  { title: "Mobile backend uptime and API errors", text: "HAIN does not record uptime, latency, or error rates for the mobile backend." },
  { title: "External services", text: "Mistral, Pinecone, and Cloudinary are not checked directly; problems show up only as failed requests." },
  { title: "Pinecone index coverage", text: "The sync queue shows pending and failing jobs only. An empty queue does not prove every recipe is in the index." },
  { title: "Push notification delivery", text: "Whether notifications reach devices is not tracked." },
];

const OVERALL: Record<OverallState, { band: string; dot: string; icon: string; iconTone: string; label: string }> = {
  operational: { band: "border-l-4 border-emerald-600", dot: "bg-emerald-500", icon: "check_circle", iconTone: "text-emerald-600", label: "Healthy" },
  attention: { band: "border border-slate-200", dot: "bg-amber-500", icon: "warning_amber", iconTone: "text-slate-500", label: "Warning" },
  degraded: { band: "border-l-4 border-red-600", dot: "bg-red-500", icon: "report", iconTone: "text-red-600", label: "Critical" },
  unknown: { band: "border border-slate-200", dot: "bg-slate-400", icon: "help_outline", iconTone: "text-slate-500", label: "Unknown" },
};

const SERVICE_STATE: Record<ServiceState, { dot: string; text: string; label: string }> = {
  ok: { dot: "bg-emerald-500", text: "text-emerald-700", label: "Healthy" },
  attention: { dot: "bg-amber-500", text: "text-amber-800", label: "Warning" },
  degraded: { dot: "bg-red-500", text: "text-red-700", label: "Critical" },
  unknown: { dot: "bg-slate-400", text: "text-slate-600", label: "Unknown" },
};

const SERVICE_ICON: Record<string, string> = {
  server: "dns", database: "storage", backups: "backup", ai: "smart_toy", recipes: "menu_book", moderation: "shield",
};

const TARGET_LABEL: Record<HealthTarget, string> = { content: "Open moderation", reports: "Open reports", users: "Open users", recipes: "Open recipes" };

const toNavigation = (target: HealthTarget): DashboardNavigationTarget =>
  target === "content" ? { view: "content", type: "standard" } : target === "reports" ? { view: "reports", reportView: "posts" } : { view: target };

const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" }) : null);

const SystemHealth = ({ onNavigate }: { onNavigate?: (target: DashboardNavigationTarget) => void }) => {
  const { token } = useAuth();
  const [raw, setRaw] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [trend, setTrend] = useState<TrendId>("activeUsers");
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    if (!token) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/stats/mobile-health`, { headers: { Authorization: `Bearer ${token}` } });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.message || `The health check returned HTTP ${response.status}.`);
      if (requestId === requestRef.current) setRaw(payload && typeof payload === "object" ? payload : {});
    } catch (loadError) {
      if (requestId === requestRef.current) setError(loadError instanceof Error ? loadError.message : "The health check could not be loaded.");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const model = useMemo(() => (raw ? buildSystemHealth(raw) : null), [raw]);
  const generatedAt = typeof raw?.generatedAt === "string" ? raw.generatedAt : null;
  const trends = (raw?.trends && typeof raw.trends === "object" ? raw.trends : {}) as Partial<Record<TrendId, TrendPoint[]>>;
  const trendOption = TRENDS.find((option) => option.id === trend) ?? TRENDS[0];
  const trendData = Array.isArray(trends[trend]) ? trends[trend]! : [];
  const overall = model ? OVERALL[model.overall] : null;

  return (
    <section className="flex flex-col bg-[#EEF8F5]" style={{ minHeight: "calc(100vh - 4rem)" }} aria-labelledby="system-health-title">
      <main className="flex-1 p-6 md:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 id="system-health-title" className="text-2xl font-bold text-primary">System health</h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Whether HAIN's services are working and what needs an administrator. Every figure comes from data HAIN already stores.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span aria-live="polite">{loading ? "Checking…" : generatedAt ? `Checked at ${timeOf(generatedAt)}` : null}</span>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className={`material-icons text-base ${loading ? "animate-spin" : ""}`} aria-hidden="true">refresh</span>
                Refresh
              </button>
            </div>
          </header>

          {/* Overall status: the one place this page is loud. */}
          {error && !model ? (
            <div role="alert" className="rounded-xl border-l-4 border-red-600 bg-white p-6 shadow-sm">
              <p className="text-lg font-bold text-red-800">The health check could not be loaded</p>
              <p className="mt-1 text-sm text-slate-600">{error} The rest of the dashboard is unaffected.</p>
              <button type="button" onClick={() => void load()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-green-900">
                Try again
              </button>
            </div>
          ) : !model || !overall ? (
            <div className="h-[132px] animate-pulse rounded-xl border-l-4 border-slate-200 bg-white" aria-label="Loading system health" />
          ) : (
            <div className={`rounded-xl bg-white p-6 shadow-sm ${overall.band}`} data-testid="overall-status" data-state={model.overall}>
              <div className="flex flex-wrap items-start gap-4">
                <span className={`material-icons text-4xl ${overall.iconTone}`} aria-hidden="true">
                  {overall.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-600"><span className={`h-2 w-2 rounded-full ${overall.dot}`} aria-hidden="true" />{overall.label}</p>
                  <p className="text-2xl font-bold leading-tight text-slate-900">{model.headline}</p>
                  {model.reasons.length ? (
                    <ul className="mt-3 space-y-1 text-sm text-slate-700">
                      {model.reasons.map((reason) => (
                        <li key={reason} className="flex gap-2"><span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${overall.dot}`} />{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                  {error ? <p role="status" className="mt-3 text-xs font-semibold text-amber-700">Refresh failed: {error} Showing the previous check.</p> : null}
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-5">
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-3" aria-labelledby="services-title">
              <h2 id="services-title" className="border-b border-slate-100 px-5 py-4 text-base font-bold text-slate-900">Services and pipelines</h2>
              {!model ? (
                <ul className="divide-y divide-slate-100">{Array.from({ length: 6 }, (_, index) => <li key={index} className="h-[68px] animate-pulse bg-slate-50/60" />)}</ul>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {model.services.map((service) => {
                    const state = SERVICE_STATE[service.state];
                    return (
                      <li key={service.id} className="flex items-start gap-4 px-5 py-4" data-service={service.id} data-state={service.state}>
                        <span className="material-icons mt-0.5 text-xl text-slate-400" aria-hidden="true">{SERVICE_ICON[service.id]}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900">{service.name}</p>
                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${state.text}`}>
                              <span className={`h-2 w-2 rounded-full ${state.dot}`} aria-hidden="true" />
                              {state.label}
                            </span>
                          </div>
                          <p className="mt-0.5 text-sm text-slate-700">{service.summary}</p>
                          {service.detail || service.updatedAt ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {[service.detail, service.updatedAt && service.id !== "server" && service.id !== "database" && service.id !== "moderation" ? `Updated ${formatAge(service.updatedAt)}.` : null].filter(Boolean).join(" ")}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2" aria-labelledby="attention-title">
              <h2 id="attention-title" className="border-b border-slate-100 px-5 py-4 text-base font-bold text-slate-900">Needs attention</h2>
              {!model ? (
                <div className="h-48 animate-pulse bg-slate-50/60" />
              ) : model.attention.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-600">Nothing is waiting on an administrator right now.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {model.attention.map((item: AttentionItem) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3" data-attention={item.id}>
                      <span className="flex min-w-0 items-start gap-2 text-sm text-slate-800">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.severity === "degraded" ? "bg-red-500" : "bg-amber-500"}`} aria-hidden="true" />
                        {item.text}
                      </span>
                      {item.target && onNavigate ? (
                        <button
                          type="button"
                          onClick={() => onNavigate(toNavigation(item.target!))}
                          className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-emerald-50 focus:outline-none focus:ring-2 focus:ring-primary"
                        >
                          {TARGET_LABEL[item.target]}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="activity-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="activity-title" className="text-base font-bold text-slate-900">Activity</h2>
                <p className="text-xs text-slate-500">Daily totals for context. These are not health signals.</p>
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Activity metric">
                {TRENDS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={trend === option.id}
                    onClick={() => setTrend(option.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${trend === option.id ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-slate-800"}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 h-56">
              {!model ? (
                <div className="h-full animate-pulse rounded-lg bg-slate-50" />
              ) : trendData.length === 0 ? (
                <p className="flex h-full items-center justify-center text-sm text-slate-500">No {trendOption.label.toLowerCase()} recorded for this period.</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748B" }} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} tickLine={false} axisLine={false} />
                    <Tooltip />
                    {trendOption.lines.map((line) => (
                      <Line key={line.key} type="monotone" dataKey={line.key} name={line.name} stroke={line.color} strokeWidth={2} dot={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-5" aria-labelledby="not-measured-title">
            <h2 id="not-measured-title" className="text-base font-bold text-slate-900">Not measured yet</h2>
            <p className="mt-1 text-xs text-slate-500">This page cannot tell you about these until HAIN starts collecting the data.</p>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {NOT_MEASURED.map((item) => (
                <li key={item.title} className="text-sm">
                  <p className="font-semibold text-slate-700">{item.title}</p>
                  <p className="text-xs text-slate-500">{item.text}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <Footer />
    </section>
  );
};

export default SystemHealth;
