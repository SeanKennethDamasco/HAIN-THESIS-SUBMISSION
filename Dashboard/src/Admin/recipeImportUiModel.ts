export type CatalogTarget = {
  provider: string;
  key: string;
  kind: "category" | "area" | "ingredient";
  label: string;
  candidateCount: number | null;
  legacyKey: string | null;
  configured: boolean;
  enabled: boolean;
};

export type ImportTargetConfiguration = {
  target: string;
  enabled: boolean;
  priority: number;
  batchSize: number | null;
};

export type ImportConfiguration = {
  defaultBatchSize: number;
  defaultBatchSizeOverride: number | null;
  targets: ImportTargetConfiguration[];
};

const LEGACY_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  filipino: "Filipino",
};

export const canonicalTargetKey = (target: string): string => {
  if (target === "breakfast") return "category:Breakfast";
  if (target === "vegetarian") return "category:Vegetarian";
  if (target === "vegan") return "category:Vegan";
  if (target === "filipino") return "area:Filipino";
  return target;
};

export const targetLabel = (target: string, catalog: CatalogTarget[] = []): string => {
  if (LEGACY_LABELS[target]) return LEGACY_LABELS[target];
  const canonical = canonicalTargetKey(target);
  const providerLabel = catalog.find((entry) => entry.key === canonical)?.label;
  const valueLabel = target.split(":").slice(1).join(":");
  return providerLabel || valueLabel || target;
};

export const selectableCatalogTargets = (targets: CatalogTarget[]): CatalogTarget[] =>
  targets.filter((target) => (target.kind === "category" || target.kind === "area") && target.key.startsWith(`${target.kind}:`) && target.candidateCount !== 0);

export const configurationErrors = (configuration: ImportConfiguration): string[] => {
  const errors: string[] = [];
  if (!Number.isInteger(configuration.defaultBatchSize) || configuration.defaultBatchSize < 1 || configuration.defaultBatchSize > 25) {
    errors.push("Global default batch size must be an integer from 1 to 25.");
  }
  const targets = configuration.targets;
  if (!targets.length) errors.push("Configure at least one target.");
  if (targets.length > 40) errors.push("No more than 40 targets can be configured.");
  if (new Set(targets.map((target) => canonicalTargetKey(target.target))).size !== targets.length) errors.push("Each provider target can be configured only once.");
  if (targets.some((target) => typeof target.enabled !== "boolean")) errors.push("Each target must have an enabled or disabled state.");
  if (new Set(targets.map((target) => target.priority)).size !== targets.length || targets.some((target) => !Number.isInteger(target.priority) || target.priority < 1 || target.priority > 100)) {
    errors.push("Each target needs a unique priority from 1 to 100.");
  }
  if (targets.filter((target) => target.enabled).length > 20) errors.push("No more than 20 targets can be enabled at once.");
  if (targets.some((target) => target.batchSize !== null && (!Number.isInteger(target.batchSize) || target.batchSize < 1 || target.batchSize > 25))) {
    errors.push("Each custom batch size must be empty or an integer from 1 to 25.");
  }
  if (targets.some((target) => !/^(breakfast|vegetarian|vegan|filipino|(?:category|area):[^:]{1,40})$/.test(target.target))) {
    errors.push("Targets must come from the provider catalog or an existing legacy target.");
  }
  return errors;
};

export const targetStatusLabel = (enabled: boolean, lastStatus: string | null, lastStartedAt: string | null): string => {
  if (!enabled) return "Disabled";
  if (lastStatus === "exhausted") return "Exhausted";
  if (!lastStartedAt) return "Never run";
  return lastStatus ? `Last run: ${lastStatus.replaceAll("_", " ")}` : "Ready";
};

export type ImportRun = {
  import_run_id: string; provider: string; trigger_type: string; import_target: string | null; requested_batch_size: number;
  fetched_count: number; imported_count: number; skipped_count: number; duplicate_count: number; failed_count: number;
  status: string; error_message: string | null; started_at: string | null; completed_at: string | null;
};

export type DiscoveryPreview = {
  provider: { id: string; label: string; attribution: { name: string; url: string } };
  target: { key: string; label: string };
  total: number;
  results: Array<{ externalId: string; title: string; sourceUrl: string; alreadyImported: boolean }>;
  rights: { status: string; notice: string };
};

const TRIGGER_LABELS: Record<string, string> = { manual: "Manual", scheduled: "Scheduled", candidate_promotion: "Candidate promotion" };
export const runTriggerLabel = (trigger: string) => TRIGGER_LABELS[trigger] ?? trigger.replaceAll("_", " ");
export const runTone = (status: string) => status === "failed" ? "bg-red-100 text-red-800" : status === "running" ? "bg-sky-100 text-sky-800" : status === "exhausted" ? "bg-slate-100 text-slate-700" : "bg-emerald-100 text-emerald-800";

/** The last page that still has rows; used when a list shrinks while an admin is on a later page. */
export const clampPage = (page: number, total: number, pageSize: number) =>
  Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));

export const filterCatalogTargets =(targets: CatalogTarget[], search: string, kind: "all" | "category" | "area", configuredOnly: boolean) => {
  const term = search.trim().toLowerCase();
  return targets.filter((target) => (kind === "all" || target.kind === kind)
    && (!configuredOnly || target.configured)
    && (!term || target.label.toLowerCase().includes(term)));
};

const readJson = async <T,>(url: string, token: string, fallback: string, fetcher: typeof fetch): Promise<T> => {
  const response = await fetcher(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || fallback);
  return body as T;
};

export const loadImportRuns = (apiUrl: string, token: string, limit: number, offset: number, fetcher: typeof fetch = fetch) =>
  readJson<{ runs: ImportRun[]; pagination: { total: number } }>(`${apiUrl}/api/recipe-automation/runs?limit=${limit}&offset=${offset}`, token, "Import history is unavailable.", fetcher);

export const loadDiscoveryPreview = (apiUrl: string, token: string, target: string, fetcher: typeof fetch = fetch) =>
  readJson<DiscoveryPreview>(`${apiUrl}/api/recipe-automation/targets/discovery?target=${encodeURIComponent(target)}`, token, "The provider preview is unavailable.", fetcher);

export const withSingleFlight =async <T>(lock: { current: boolean }, action: () => Promise<T>): Promise<T | undefined> => {
  if (lock.current) return undefined;
  lock.current = true;
  try {
    return await action();
  } finally {
    lock.current = false;
  }
};

export const postManualImport = async (
  apiUrl: string,
  token: string,
  target: string,
  fetcher: typeof fetch = fetch,
) => {
  if (!target) throw new Error("Choose a configured provider target before importing.");
  const response = await fetcher(`${apiUrl}/api/recipe-automation/import`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ target }),
    cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  const result = body?.result;
  const exhausted = response.status === 409 && (body?.reason === "no_new_candidates" || result?.status === "exhausted");
  if (!response.ok && !exhausted) throw new Error(body?.message || "Unable to run the recipe import.");
  return { exhausted, body, result };
};
