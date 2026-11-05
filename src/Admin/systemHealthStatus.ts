// Turns /api/stats/mobile-health into the System Health view model: one status
// per service, actionable items, and an overall verdict. Pure and import-free
// so it can be checked directly with Node.

export type ServiceState = "ok" | "attention" | "degraded" | "unknown";
export type OverallState = "operational" | "attention" | "degraded" | "unknown";
export type HealthTarget = "content" | "reports" | "users" | "recipes";

export interface ServiceStatus {
  id: "server" | "database" | "backups" | "ai" | "recipes" | "moderation";
  name: string;
  state: ServiceState;
  /** One plain-language line: what is true right now. */
  summary: string;
  /** Optional second line with supporting detail. */
  detail: string | null;
  /** ISO time the underlying signal last changed, when known. */
  updatedAt: string | null;
}

export interface AttentionItem {
  id: string;
  count: number;
  text: string;
  severity: "attention" | "degraded";
  target: HealthTarget | null;
}

export interface SystemHealthModel {
  overall: OverallState;
  headline: string;
  reasons: string[];
  services: ServiceStatus[];
  attention: AttentionItem[];
}

export const THRESHOLDS = {
  dbSlowMs: 1000,
  aiP95SlowMs: 5000,
  aiFailureDegradedRate: 0.2,
  queueStaleHours: 24,
};

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {});
const num = (value: unknown): number | null => {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const hoursSince = (iso: string | null, now: number) => {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  return Number.isNaN(time) ? null : (now - time) / 3_600_000;
};
const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export const formatAge = (iso: string | null, now = Date.now()) => {
  const hours = hoursSince(iso, now);
  if (hours === null) return null;
  if (hours < 1 / 60) return "just now";
  if (hours < 1) return `${Math.round(hours * 60)} min ago`;
  if (hours < 48) return `${Math.round(hours)} h ago`;
  return `${Math.round(hours / 24)} days ago`;
};

export const formatUptime = (seconds: number | null) => {
  if (seconds === null) return null;
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} days`;
};

export type DashboardHealth = "healthy" | "warning" | "critical" | "unknown";

/** A failed or malformed check is unknown, never healthy and never a guessed warning. */
export const toDashboardHealth = (health: unknown): DashboardHealth =>
  health === "operational" ? "healthy" : health === "warning" ? "warning" : health === "critical" ? "critical" : "unknown";

const BACKUP_STATES: Record<string, ServiceState> = { healthy: "ok", warning: "attention", critical: "degraded", unknown: "unknown" };

export const buildSystemHealth = (raw: unknown, now = Date.now()): SystemHealthModel => {
  const data = rec(raw);
  const pipelines = rec(data.pipelines);
  const system = rec(data.system);
  const ai = rec(data.ai);
  const content = rec(data.content);
  const reports = rec(data.reports);
  const moderation = rec(data.moderation);
  const mobile = rec(data.mobile);
  const services: ServiceStatus[] = [];

  // Admin server: the response itself proves it is answering.
  const server = rec(pipelines.server);
  const uptime = num(server.uptimeSeconds);
  const pollerOn = server.moderationPollerEnabled;
  services.push({
    id: "server",
    name: "Admin server",
    state: "ok",
    summary: uptime !== null ? `Responding, up ${formatUptime(uptime)}` : "Responding",
    detail: pollerOn === false ? "Automatic post moderation is turned off on this server." : null,
    updatedAt: str(data.generatedAt),
  });

  // Database: the Admin Server's own round trip during this check.
  const dbMs = num(system.dbResponseTimeMs);
  services.push({
    id: "database",
    name: "Database",
    state: dbMs === null ? "unknown" : dbMs >= THRESHOLDS.dbSlowMs ? "attention" : "ok",
    summary: dbMs === null ? "No response time reported" : dbMs >= THRESHOLDS.dbSlowMs ? `Slow: ${dbMs} ms per query` : `${dbMs} ms per query`,
    detail: "Measured from the Admin Server.",
    updatedAt: str(data.generatedAt),
  });

  // Backups.
  // The server decides from verification evidence only; a backup record proves nothing here.
  const backupHealth = rec(system.backupHealth);
  const backupAt = str(backupHealth.verifiedAt);
  const lastRecordAt = str(backupHealth.lastRecordAt);
  services.push({
    id: "backups",
    name: "Backups",
    state: BACKUP_STATES[str(backupHealth.state) ?? ""] ?? "unknown",
    summary: str(backupHealth.reason) ?? "Backup verification was not reported.",
    detail: lastRecordAt && !backupAt ? `Last record ${formatAge(lastRecordAt, now)}, not verified.` : null,
    updatedAt: backupAt,
  });

  // AI assistant requests from the mobile app (ai_requests).
  const aiTotal = num(ai.total7d) ?? 0;
  const aiFailed = num(ai.failed7d) ?? 0;
  const aiP95 = num(ai.p95ResponseMs);
  const failureRate = aiTotal > 0 ? aiFailed / aiTotal : 0;
  const aiState: ServiceState = aiTotal === 0
    ? "unknown"
    : failureRate >= THRESHOLDS.aiFailureDegradedRate
      ? "degraded"
      : aiFailed > 0 || (aiP95 ?? 0) >= THRESHOLDS.aiP95SlowMs
        ? "attention"
        : "ok";
  services.push({
    id: "ai",
    name: "AI assistant",
    state: aiState,
    summary: num(ai.total7d) === null
      ? "AI request data was not reported"
      : aiTotal === 0
        ? "No AI requests in the last 7 days"
      : `${Math.round((1 - failureRate) * 1000) / 10}% of ${plural(aiTotal, "request")} succeeded in 7 days`,
    detail: aiTotal > 0 && aiP95 !== null ? `95% answered within ${aiP95.toLocaleString()} ms.` : null,
    updatedAt: str(ai.latestRequestAt),
  });

  // Recipe pipeline: last import run and the embedding (vector sync) queue.
  const recipeImport = pipelines.recipeImport ? rec(pipelines.recipeImport) : null;
  const lastRun = recipeImport?.lastRun ? rec(recipeImport.lastRun) : null;
  const vector = pipelines.vectorSync ? rec(pipelines.vectorSync) : null;
  const vectorPending = num(vector?.pending);
  const vectorFailing = num(vector?.failing) ?? 0;
  const vectorAgeHours = hoursSince(str(vector?.oldestPendingAt), now);
  const runStatus = (str(lastRun?.status) ?? "").toLowerCase();
  const recipeState: ServiceState = runStatus === "failed" || vectorFailing > 0
    ? "degraded"
    : !recipeImport || vectorPending === null
      ? "unknown"
      : vectorPending > 0 && (vectorAgeHours ?? 0) > THRESHOLDS.queueStaleHours
        ? "attention"
        : "ok";
  const runText = !lastRun
    ? "No imports have run yet"
    : runStatus === "exhausted"
      ? `Last import found no new recipes${str(lastRun.target) ? ` for ${str(lastRun.target)}` : ""}`
      : runStatus === "failed"
        ? "Last import failed"
        : `Last import ${runStatus || "finished"}, ${plural(num(lastRun.imported) ?? 0, "official recipe")} added`;
  services.push({
    id: "recipes",
    name: "Recipe pipeline",
    state: recipeState,
    summary: recipeImport ? runText : "Import status was not reported",
    // An empty queue only means no sync work is waiting; it does not prove index coverage.
    detail: vectorFailing > 0
      ? `${plural(vectorFailing, "recipe")} failing to sync to search.`
      : vectorPending === null
        ? "Search sync queue status was not reported."
        : vectorPending > 0
          ? `${plural(vectorPending, "recipe")} waiting to sync to search.`
          : "Search sync queue is empty. Full Pinecone coverage is not verified.",
    updatedAt: str(lastRun?.completedAt) ?? str(lastRun?.startedAt),
  });

  // Moderation pipeline: posts waiting for review and the oldest one.
  const mod = pipelines.moderation ? rec(pipelines.moderation) : null;
  const pendingPosts = num(mod?.pendingPosts) ?? num(content.pending_review) ?? 0;
  const oldestPendingHours = hoursSince(str(mod?.oldestPendingAt), now);
  services.push({
    id: "moderation",
    name: "Moderation queue",
    state: !mod && num(content.pending_review) === null
      ? "unknown"
      : pendingPosts === 0
        ? "ok"
        : oldestPendingHours === null
          ? "unknown"
          : oldestPendingHours > THRESHOLDS.queueStaleHours ? "attention" : "ok",
    summary: !mod && num(content.pending_review) === null ? "Queue status was not reported" : pendingPosts === 0 ? "No posts waiting for review" : `${plural(pendingPosts, "post")} waiting for review`,
    detail: pendingPosts > 0 && str(mod?.oldestPendingAt) ? `Oldest submitted ${formatAge(str(mod?.oldestPendingAt), now)}.` : null,
    updatedAt: str(data.generatedAt),
  });

  // Actionable items, each linked to the module that resolves it.
  const attention: AttentionItem[] = [];
  const add = (id: string, count: number | null, text: (n: number) => string, target: HealthTarget | null, severity: AttentionItem["severity"] = "attention") => {
    if (count && count > 0) attention.push({ id, count, text: text(count), severity, target });
  };
  add("pending-posts", pendingPosts, (n) => `${plural(n, "post")} waiting for moderation`, "content");
  add("open-reports", num(reports.openReports), (n) => `${plural(n, "open report")}`, "reports");
  add("stale-reports", arr(reports.staleReports).length, (n) => `${plural(n, "report")} open for more than 24 hours`, "reports");
  add("pending-flags", num(moderation.pendingFlags), (n) => `${plural(n, "scanner flag")} to review`, "content");
  add("inconsistent-flags", arr(moderation.inconsistentFlags).length, (n) => `${plural(n, "scanner flag")} with an inconsistent resolution`, "content");
  add("resolved-no-action", num(reports.resolvedReportsMissingActions), (n) => `${plural(n, "resolved report")} with no recorded action`, "reports");
  add("deletion-requests", num(mobile.pendingDeletionRequests), (n) => `${plural(n, "account deletion request")} pending`, "users");
  add("ai-failures", aiFailed, (n) => `${plural(n, "AI request")} failed in the last 7 days`, null, aiState === "degraded" ? "degraded" : "attention");
  add("vector-failing", vectorFailing, (n) => `${plural(n, "recipe")} failing to sync to search`, "recipes", "degraded");
  add("posts-missing-owner", num(content.missing_owner), (n) => `${plural(n, "approved post")} missing an owner`, "content");

  const degraded = services.filter((service) => service.state === "degraded");
  const needsLook = services.filter((service) => service.state === "attention");
  const unknown = services.filter((service) => service.state === "unknown");
  const overall: OverallState = degraded.length ? "degraded" : needsLook.length || attention.length ? "attention" : unknown.length ? "unknown" : "operational";
  const reasons = [
    ...degraded.map((service) => `${service.name}: ${service.summary}`),
    ...needsLook.map((service) => `${service.name}: ${service.summary}`),
    ...unknown.map((service) => `${service.name}: ${service.summary}`),
  ];
  // Count actionable items, not services, so one problem is never counted twice.
  const headline = overall === "operational"
    ? "No problems found in monitored services"
    : overall === "unknown"
      ? `No problems found, but ${plural(unknown.length, "service")} could not be confirmed`
      : overall === "degraded"
        ? `${plural(degraded.length, "service")} ${degraded.length === 1 ? "is" : "are"} critical`
        : attention.length
          ? `${plural(attention.length, "item")} ${attention.length === 1 ? "needs" : "need"} attention`
          : `${plural(needsLook.length, "service")} ${needsLook.length === 1 ? "has a warning" : "have warnings"}`;

  return { overall, headline, reasons, services, attention };
};
