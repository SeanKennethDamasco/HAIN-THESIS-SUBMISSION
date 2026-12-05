import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { SkeletonBlock } from "../components/DashboardOverview/DashboardMotion";
import RecipeImportHistory from "./RecipeImportHistory";
import RecipeProviderCatalog from "./RecipeProviderCatalog";
import {
  canonicalTargetKey,
  configurationErrors,
  postManualImport,
  selectableCatalogTargets,
  targetLabel,
  targetStatusLabel,
  withSingleFlight,
  type CatalogTarget,
  type ImportConfiguration,
  type ImportTargetConfiguration,
} from "./recipeImportUiModel";

const API_URL = import.meta.env.VITE_API_URL;
type TargetProgress = {
  target: string;
  cursorOffset: number | null;
  cursorUpdatedAt: string | null;
  lastStatus: string | null;
  lastStartedAt: string | null;
  lastImported: number | null;
  importedTotal: number;
};
type ImportEvent = { import_event_id: number; outcome: string; reason: string | null; created_at: string; external_recipe_id: string | null; title: string | null };
type Automation = {
  enabled: boolean;
  canManage: boolean;
  override: boolean | null;
};
type ImportStatus = {
  automation: Automation;
  targetConfiguration: ImportConfiguration;
  targetStatus: TargetProgress[];
  totals: { recipes: number; imported: number };
  lastRun: { status: string; import_target: string | null; fetched_count: number; imported_count: number; skipped_count: number; duplicate_count: number; failed_count: number; started_at: string | null; completed_at: string | null } | null;
  recentEvents: ImportEvent[];
  vectorSync: { synced: number; pending: number; failed: number; failedJobs: Array<{ recipe_id: string; title: string | null; attempts: number; last_error: string }> };
};
type Catalog = { provider: { id: string; label: string; attribution: { name: string; url: string } }; generatedAt: string | null; targets: CatalogTarget[] };

const authHeaders = (token: string | null, json = false): HeadersInit => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});
const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";
const numberLabel = (value: number) => new Intl.NumberFormat().format(value || 0);
const statusTone = (status: string) => status === "Disabled" ? "bg-slate-100 text-slate-600" : status === "Exhausted" ? "bg-amber-100 text-amber-900" : status === "Never run" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800";

const RecipeImportPanel = ({ token }: { token: string | null }) => {
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "super_admin";
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [configuration, setConfiguration] = useState<ImportConfiguration | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selectedImportTarget, setSelectedImportTarget] = useState("");
  const [configurationDirty, setConfigurationDirty] = useState(false);
  const [activePolicyState, setActivePolicyState] = useState<"checking" | "active" | "missing" | "unknown">("checking");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [configurationError, setConfigurationError] = useState("");
  const [importError, setImportError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const importLock = useRef(false);
  const [historyKey, setHistoryKey] = useState(0);

  const refresh = useCallback(async (quiet = false) => {
    setHistoryKey((value) => value + 1);
    if (!token) {
      setLoading(false);
      setActivePolicyState("unknown");
      setStatusError("Sign in with an authorized administrator account to view recipe imports.");
      return;
    }
    if (quiet) setRefreshing(true); else setLoading(true);
    setActivePolicyState("checking");
    setStatusError("");
    setCatalogError("");
    setConfigurationError("");

    const getJson = async <T,>(path: string): Promise<T> => {
      const response = await fetch(`${API_URL}${path}`, { headers: authHeaders(token), cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || `Request failed (${response.status}).`);
      return body as T;
    };
    const [statusResult, configurationResult, catalogResult, policyResult] = await Promise.allSettled([
      getJson<ImportStatus>("/api/recipe-automation"),
      getJson<{ configuration: ImportConfiguration }>("/api/recipe-automation/configuration"),
      getJson<Catalog>("/api/recipe-automation/targets/catalog"),
      isSuperAdmin ? getJson<{ active: { version?: number } | null }>("/api/recipe-desired-policy/") : Promise.resolve(null),
    ]);
    if (statusResult.status === "fulfilled") setStatus(statusResult.value);
    else setStatusError(statusResult.reason instanceof Error ? statusResult.reason.message : "Import status is unavailable.");
    if (configurationResult.status === "fulfilled" && configurationResult.value?.configuration) {
      const loadedConfiguration = configurationResult.value.configuration;
      setConfiguration(loadedConfiguration);
      setConfigurationDirty(false);
      setSelectedImportTarget((current) => loadedConfiguration.targets.some((target) => target.target === current)
        ? current
        : loadedConfiguration.targets.find((target) => target.enabled)?.target ?? loadedConfiguration.targets[0]?.target ?? "");
    }
    else setConfigurationError(configurationResult.status === "rejected" ? (configurationResult.reason instanceof Error ? configurationResult.reason.message : "Import configuration is unavailable.") : "The server returned an invalid import configuration.");
    if (catalogResult.status === "fulfilled" && Array.isArray(catalogResult.value?.targets)) setCatalog(catalogResult.value);
    else setCatalogError(catalogResult.status === "rejected" ? (catalogResult.reason instanceof Error ? catalogResult.reason.message : "Provider catalog is unavailable.") : "The server returned an invalid provider catalog.");
    if (policyResult.status === "fulfilled" && policyResult.value && typeof policyResult.value === "object" && "active" in policyResult.value) {
      const active = policyResult.value.active;
      setActivePolicyState(active === null ? "missing" : active && typeof active === "object" && Number.isFinite(active.version) ? "active" : "unknown");
    } else setActivePolicyState("unknown");
    setLoading(false);
    setRefreshing(false);
  }, [token, isSuperAdmin]);

  useEffect(() => { void refresh(); }, [refresh]);

  const catalogTargets = useMemo(() => selectableCatalogTargets(catalog?.targets ?? []), [catalog]);
  const configuredCanonical = useMemo(() => new Set((configuration?.targets ?? []).map((entry) => canonicalTargetKey(entry.target))), [configuration]);
  const addableTargets = catalogTargets.filter((target) => !configuredCanonical.has(target.key));
  const orderedTargets = [...(configuration?.targets ?? [])].sort((a, b) => a.priority - b.priority || a.target.localeCompare(b.target));
  const validation = configuration ? configurationErrors(configuration) : [];
  const enabledCount = configuration?.targets.filter((target) => target.enabled).length ?? 0;
  const importTarget = configuration?.targets.find((target) => target.target === selectedImportTarget);
  const importTargetProgress = status?.targetStatus.find((entry) => canonicalTargetKey(entry.target) === canonicalTargetKey(selectedImportTarget));
  const importTargetCatalog = catalogTargets.find((entry) => entry.key === canonicalTargetKey(selectedImportTarget));
  const importState = importTarget ? targetStatusLabel(importTarget.enabled, importTargetProgress?.lastStatus ?? null, importTargetProgress?.lastStartedAt ?? null) : "Choose an enabled target";

  const updateTarget = (targetKey: string, update: Partial<ImportTargetConfiguration>) => {
    setConfiguration((current) => current ? { ...current, targets: current.targets.map((entry) => entry.target === targetKey ? { ...entry, ...update } : entry) } : current);
    setConfigurationDirty(true);
    setConfigurationError("");
    setNotice("");
  };

  const moveTarget = (targetKey: string, direction: -1 | 1) => {
    if (!configuration) return;
    const sorted = [...orderedTargets];
    const index = sorted.findIndex((entry) => entry.target === targetKey);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= sorted.length) return;
    [sorted[index], sorted[other]] = [sorted[other], sorted[index]];
    setConfiguration({ ...configuration, targets: sorted.map((entry, position) => ({ ...entry, priority: position + 1 })) });
    setConfigurationDirty(true);
    setConfigurationError("");
  };

  const addTarget = (targetKey: string) => {
    if (!configuration || !catalog || !targetKey) return;
    const candidate = catalogTargets.find((entry) => entry.key === targetKey);
    if (!candidate) {
      setConfigurationError("Choose a category or area offered by the current provider catalog.");
      return;
    }
    if (configuration.targets.length >= 40) {
      setConfigurationError("The maximum of 40 configured targets has been reached.");
      return;
    }
    if (configuredCanonical.has(candidate.key)) {
      setConfigurationError("This provider target is already configured.");
      return;
    }
    const usedPriorities = new Set(configuration.targets.map((entry) => entry.priority));
    const priority = Array.from({ length: 100 }, (_, index) => index + 1).find((value) => !usedPriorities.has(value));
    if (!priority) {
      setConfigurationError("No unique priority remains for another target.");
      return;
    }
    const enabled = enabledCount < 20;
    setConfiguration({ ...configuration, targets: [...configuration.targets, { target: candidate.key, enabled, priority, batchSize: null }] });
    setSelectedImportTarget(candidate.key);
    setConfigurationDirty(true);
    setConfigurationError("");
    setNotice(`${candidate.label} added${enabled ? " and enabled" : " as disabled because the 20-target enabled limit is reached"}. Save settings before running an import.`);
  };
  const saveConfiguration = async () => {
    if (!token || !isSuperAdmin || !configuration || saving) return;
    const errors = configurationErrors(configuration);
    if (errors.length) {
      setConfigurationError(errors.join(" "));
      return;
    }
    setSaving(true);
    setConfigurationError("");
    setNotice("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/configuration`, {
        method: "PATCH",
        headers: authHeaders(token, true),
        body: JSON.stringify({ defaultBatchSize: configuration.defaultBatchSize, targets: configuration.targets }),
        cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.configuration) throw new Error(body?.message || "Unable to save provider target settings.");
      setConfiguration(body.configuration as ImportConfiguration);
      setConfigurationDirty(false);
      setNotice("Import settings saved. Existing targets were retained so cursor and run history stay linked.");
      await refresh(true);
    } catch (error) {
      setConfigurationError(error instanceof Error ? error.message : "Unable to save provider target settings.");
    } finally {
      setSaving(false);
    }
  };

  const updateSchedule = async () => {
    if (!token || !isSuperAdmin || !status || saving) return;
    if (!status.automation.enabled && !window.confirm("Enable scheduled imports? Runs will start automatically and stage candidates for review.")) return;
    setSaving(true);
    setStatusError("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/settings`, {
        method: "PATCH", headers: authHeaders(token, true), body: JSON.stringify({ enabled: !status.automation.enabled }), cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Unable to update the scheduled import setting.");
      await refresh(true);
      setNotice(`Scheduled imports ${body?.automation?.enabled ? "enabled" : "disabled"}.`);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "Unable to update the scheduled import setting.");
    } finally {
      setSaving(false);
    }
  };

  const confirmImport = async () => {
    if (!token || !isSuperAdmin || !importTarget?.enabled || !selectedImportTarget || configurationDirty || activePolicyState !== "active" || importing) return;
    await withSingleFlight(importLock, async () => {
      setImporting(true);
      setImportError("");
      setNotice("");
      try {
        const result = await postManualImport(API_URL, token, selectedImportTarget);
        const summary = result.result;
        setNotice(result.exhausted
          ? `${targetLabel(selectedImportTarget, catalogTargets)} is exhausted; no new candidates were imported.`
          : `Import finished for ${targetLabel(selectedImportTarget, catalogTargets)}: ${numberLabel(Number(summary?.held ?? 0))} staged for review, ${numberLabel(Number(summary?.duplicates ?? 0))} duplicates, ${numberLabel(Number(summary?.policyRejected ?? 0))} rejected by policy, ${numberLabel(Number(summary?.failed ?? 0))} failed. No recipes were published.${summary?.desiredPolicy ? ` Desired policy v${summary.desiredPolicy.version}.` : ""}`);
        setConfirmOpen(false);
        await refresh(true);
      } catch (error) {
        setImportError(error instanceof Error ? error.message : "The import request failed.");
      } finally {
        setImporting(false);
      }
    });
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-primary">TheMealDB import</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Configure each provider target once below. Select the saved target you want to run; Manual Import will use that same selection.</p>
          </div>
          <button type="button" onClick={() => void refresh(true)} disabled={loading || refreshing} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> Refresh
          </button>
        </div>
        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm leading-6 text-blue-950">
          <p><strong>Manual import workflow:</strong> configure and save an enabled target, confirm that Desired Recipe Configuration above has an active policy, then start a batch below. Catalog Preview only previews a source; it does not configure or import it. Imported recipes are staged for Candidate Review and are never published by this action.</p>
          <a href="#manual-import" className="mt-2 inline-flex min-h-10 items-center font-semibold text-blue-800 underline underline-offset-2">Go to Manual Import</a>
        </div>
        {catalog ? <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
          <span><strong className="text-slate-800">Provider:</strong> {catalog.provider.label}</span>
          <a href={catalog.provider.attribution.url} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-2">{catalog.provider.attribution.name}</a>
          <span className="text-xs text-slate-500">Catalog snapshot: {dateLabel(catalog.generatedAt)}</span>
        </div> : null}
        <p className="mt-2 text-xs text-slate-500">Catalog counts are approximate. Duplicates and validation can reduce the number of new recipes in a run. Preview is informational; add a target once in Provider target setup to make it available for imports.</p>
        {catalog && catalogTargets.length === 0 ? <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600" role="status">The provider catalog returned no selectable category or area targets. Existing targets can still be reviewed.</p> : null}
        {loading ? <div className="mt-4 grid gap-3 sm:grid-cols-3"><SkeletonBlock className="h-20 rounded-lg" /><SkeletonBlock className="h-20 rounded-lg" /><SkeletonBlock className="h-20 rounded-lg" /></div> : null}
        {status ? <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Recipes in database" value={numberLabel(status.totals.recipes)} />
          <Metric label="Imported source records" value={numberLabel(status.totals.imported)} />
          <Metric label="Last run" value={status.lastRun ? `${status.lastRun.status.replaceAll("_", " ")} · ${dateLabel(status.lastRun.completed_at || status.lastRun.started_at)}` : "Never run"} />
          <Metric label="Vector sync queue health" value={`${status.vectorSync.pending} pending · ${status.vectorSync.failed} failed`} detail="Queue counts do not represent full Pinecone index coverage." />
        </div> : null}
      </section>

      <section id="provider-target-settings" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div><h2 className="text-base font-bold text-primary">Provider target setup</h2><p className="mt-1 text-sm text-slate-500">Add each provider target once, then enable and save it. These saved targets are shared by scheduled imports and the single target selector for a manual run. Disabled targets remain saved to preserve their cursor and history.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            {status ? <span className="text-sm font-semibold text-slate-700" data-testid="schedule-state">Scheduled imports: {status.automation.enabled ? "On" : "Off"}</span> : null}
            {isSuperAdmin ? (status ? <button type="button" onClick={() => void updateSchedule()} disabled={saving} className="min-h-10 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{status.automation.enabled ? "Disable schedule" : "Enable schedule"}</button> : null) : <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">Read only</span>}
          </div>
        </div>
        {statusError ? <InlineError message={statusError} onRetry={() => void refresh()} /> : null}
        {catalogError ? <InlineError message={`${catalogError} New provider targets cannot be validated until the catalog is available.`} onRetry={() => void refresh()} /> : null}
        {configurationError ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{configurationError}</p> : null}
        {notice ? <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p> : null}

        {configuration ? <>
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,220px)_1fr]">
            <div><label htmlFor="import-default-batch" className="mb-1.5 block text-sm font-semibold text-slate-700">Global default batch size</label><input id="import-default-batch" type="number" min="1" max="25" step="1" value={configuration.defaultBatchSize} disabled={!isSuperAdmin || saving} onChange={(event) => { setConfiguration({ ...configuration, defaultBatchSize: Number(event.target.value) }); setConfigurationDirty(true); }} className="min-h-11 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-primary focus:outline-none disabled:bg-slate-50" /><p className="mt-1 text-xs text-slate-500">Used when a target has no custom size. Maximum 25.</p></div>
            <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600"><p><strong className="text-slate-800">Enabled:</strong> {enabledCount} / 20</p><p className="mt-1"><strong className="text-slate-800">Configured:</strong> {configuration.targets.length} / 40</p><p className="mt-1">Targets cannot be deleted; disable them to retain their progress.</p></div>
          </div>

          <fieldset className="mt-5 space-y-3">
            <legend className="mb-2 text-sm font-semibold text-slate-700">Choose one saved target for Manual Import</legend>
            {orderedTargets.length ? orderedTargets.map((target, index) => {
              const progress = status?.targetStatus.find((entry) => canonicalTargetKey(entry.target) === canonicalTargetKey(target.target));
              const catalogTarget = catalogTargets.find((entry) => entry.key === canonicalTargetKey(target.target));
              const stateLabel = targetStatusLabel(target.enabled, progress?.lastStatus ?? null, progress?.lastStartedAt ?? null);
              const effectiveBatch = target.batchSize ?? configuration.defaultBatchSize;
              return <article key={target.target} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-800">{targetLabel(target.target, catalogTargets)}</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{target.target.startsWith("area:") || target.target === "filipino" ? "Area" : "Category"}</span><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${statusTone(stateLabel)}`}>{stateLabel}</span></div>
                    <p className="mt-2 text-xs text-slate-500">{target.target} · Priority {target.priority} · Effective batch size {effectiveBatch}</p>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                      <span>Cursor: {progress?.cursorOffset === null || progress?.cursorOffset === undefined ? "Not started" : numberLabel(progress.cursorOffset)}{catalogTarget?.candidateCount !== null && catalogTarget?.candidateCount !== undefined ? ` / about ${numberLabel(catalogTarget.candidateCount)} candidates` : ""}</span>
                      <span>Last run: {dateLabel(progress?.lastStartedAt)}</span>
                      {progress?.lastImported !== null && progress?.lastImported !== undefined ? <span>Last imported: {numberLabel(progress.lastImported)}</span> : null}
                      {progress ? <span>Imported total: {numberLabel(progress.importedTotal)}</span> : null}
                      {catalogTarget?.candidateCount !== null && catalogTarget?.candidateCount !== undefined ? <span>Approx. provider candidates: {numberLabel(catalogTarget.candidateCount)}</span> : null}
                    </div>
                  </div>
                  {isSuperAdmin ? <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end">
                    <label className="col-span-2 flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 sm:col-span-1"><input type="checkbox" checked={target.enabled} disabled={saving || (!target.enabled && enabledCount >= 20)} onChange={(event) => updateTarget(target.target, { enabled: event.target.checked })} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />{target.enabled ? "Enabled" : "Disabled"}</label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Batch <input type="number" min="1" max="25" step="1" value={target.batchSize ?? ""} placeholder={String(configuration.defaultBatchSize)} disabled={!isSuperAdmin || saving} aria-label={`${targetLabel(target.target, catalogTargets)} batch size`} onChange={(event) => updateTarget(target.target, { batchSize: event.target.value === "" ? null : Number(event.target.value) })} className="min-h-10 w-20 rounded-lg border border-slate-200 px-2 text-sm focus:border-primary focus:outline-none disabled:bg-slate-50" /></label>
                    <div className="col-span-2 flex items-center gap-1 sm:col-span-1"><span className="mr-1 text-xs text-slate-500">Order {index + 1}</span><button type="button" onClick={() => moveTarget(target.target, -1)} disabled={index === 0 || saving} aria-label={`Move ${targetLabel(target.target, catalogTargets)} earlier`} className="min-h-10 min-w-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40">↑</button><button type="button" onClick={() => moveTarget(target.target, 1)} disabled={index === orderedTargets.length - 1 || saving} aria-label={`Move ${targetLabel(target.target, catalogTargets)} later`} className="min-h-10 min-w-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40">↓</button></div>
                    <label className="col-span-2 flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 sm:col-span-1"><input type="radio" name="manual-import-target" value={target.target} checked={selectedImportTarget === target.target} onChange={() => setSelectedImportTarget(target.target)} disabled={importing} aria-label={`Select ${targetLabel(target.target, catalogTargets)} for Manual Import`} className="h-4 w-4 border-slate-300 text-primary focus:ring-primary" />Manual import target</label>
                  </div> : null}
                </div>
              </article>;
            }) : <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">No import targets are configured.</p>}
          </fieldset>

          {isSuperAdmin ? <div className="mt-5 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1"><label htmlFor="new-import-target" className="mb-1.5 block text-sm font-semibold text-slate-700">Add a category or area from the provider catalog</label><select id="new-import-target" value="" onChange={(event) => addTarget(event.target.value)} disabled={saving || !catalog || configuration.targets.length >= 40} className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-primary focus:outline-none disabled:bg-slate-100"><option value="">Choose a new target to add once</option>{addableTargets.map((entry) => <option key={entry.key} value={entry.key}>{entry.kind === "area" ? "Area" : "Category"}: {entry.label}{entry.candidateCount === null ? "" : ` · about ${numberLabel(entry.candidateCount)} candidates`}</option>)}</select><p className="mt-1 text-xs text-slate-500">Adding a target does not start an import. Review its settings, enable it if appropriate, then save. Ingredient targets are not supported yet.</p>{catalog && addableTargets.length === 0 ? <p className="mt-1 text-xs text-slate-500">No unconfigured category or area targets are available.</p> : null}</div>

            <button type="button" onClick={() => void saveConfiguration()} disabled={saving || validation.length > 0} className="min-h-11 rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">{saving ? "Saving…" : "Save settings"}</button>
          </div> : null}
          {validation.length > 0 ? <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-amber-800" aria-label="Configuration validation">{validation.map((message) => <li key={message}>{message}</li>)}</ul> : null}
          {configuration.targets.every((target) => !target.enabled) ? <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">All targets are disabled. Scheduled imports will skip until a target is enabled.</p> : null}
        </> : configurationError ? <p className="mt-4 text-sm text-slate-500">Configuration could not be loaded. Retry when the Admin Server is available.</p> : null}
      </section>

      <section id="manual-import" className="scroll-mt-4 rounded-xl border-2 border-primary/30 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-base font-bold text-primary">Manual Import</h2><p className="mt-1 text-sm text-slate-600">The selected target above is used for this run. New recipes go to Candidate Review for approval.</p></div></div>
        {!configurationError && configuration && enabledCount === 0 ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">No enabled target is available. Add a target from the provider catalog, enable it, and save the configuration above. Imports also remain blocked until an active desired policy is confirmed above.</p> : null}
        {configurationError ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">Target configuration is unavailable, so manual import cannot run. Retry the configuration request before continuing.</p> : null}
        {isSuperAdmin && activePolicyState === "missing" ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">No active desired recipe policy. Activate a policy above before starting an import.</p> : null}
        {isSuperAdmin && (activePolicyState === "unknown" || activePolicyState === "checking") ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status">Active policy state is not confirmed. Refresh and verify the policy above before starting an import.</p> : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-semibold text-slate-800">One target for this manual run</p>
            <p className="mt-1 text-slate-700">{importTarget ? `${targetLabel(importTarget.target, catalogTargets)} · ${importTarget.enabled ? "Enabled" : "Disabled"}` : "Choose one saved target in Provider target setup above."}</p>
            {configurationDirty ? <p className="mt-1 text-amber-800">Target settings have unsaved changes. Save settings above before running.</p> : null}
            {importTarget && !importTarget.enabled ? <p className="mt-1 text-amber-800">Enable this target and save settings before running an import.</p> : null}
          </div>
          {isSuperAdmin ? <button type="button" onClick={() => { setImportError(""); setConfirmOpen(true); }} disabled={!importTarget?.enabled || !selectedImportTarget || configurationDirty || activePolicyState !== "active" || importing || loading || !status} className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">Review selected target</button> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Manual imports are restricted to the System Administrator account.</p>}
        </div>
        {status?.recentEvents?.length ? <div className="mt-5 border-t border-slate-100 pt-4"><h3 className="text-sm font-bold text-slate-800">Recent import activity</h3><ul className="mt-2 divide-y divide-slate-100">{status.recentEvents.slice(0, 8).map((event) => <li key={event.import_event_id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0 truncate text-sm text-slate-700">{event.title || event.external_recipe_id || "Recipe"} · {event.outcome}{event.reason ? ` — ${event.reason}` : ""}</span><time className="shrink-0 text-xs text-slate-500">{dateLabel(event.created_at)}</time></li>)}</ul></div> : <p className="mt-4 text-sm text-slate-500">No recent import events are recorded.</p>}
        {status?.vectorSync.failedJobs.length ? <div className="mt-4 border-t border-slate-100 pt-4"><h3 className="text-sm font-bold text-slate-800">Failed vector sync jobs</h3><ul className="mt-2 divide-y divide-slate-100">{status.vectorSync.failedJobs.map((job) => <li key={job.recipe_id} className="py-2 text-sm"><span className="font-semibold text-slate-800">{job.title || job.recipe_id}</span><span className="ml-2 text-xs text-slate-500">Attempt {job.attempts}</span><p className="mt-1 break-words text-xs text-red-700">{job.last_error}</p></li>)}</ul></div> : null}
      </section>

      {catalog ? <RecipeProviderCatalog token={token} targets={catalog.targets} /> : null}
      <RecipeImportHistory token={token} catalog={catalogTargets} refreshKey={historyKey} />

      {confirmOpen && importTarget ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-3 py-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !importing) setConfirmOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="confirm-import-title" className="w-full max-w-lg rounded-xl bg-white p-5 shadow-2xl sm:p-6">
          <h2 id="confirm-import-title" className="text-lg font-bold text-primary">Confirm recipe import</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Review the selected target before starting one import batch. New recipes will enter candidate review and require separate System Administrator approval before publication.</p>
          <dl className="mt-4 space-y-2 rounded-lg bg-slate-50 p-4 text-sm"><InfoRow label="Provider" value={catalog?.provider.label || "TheMealDB"} /><InfoRow label="Target" value={`${targetLabel(importTarget.target, catalogTargets)} (${importTarget.target.startsWith("area:") || importTarget.target === "filipino" ? "Area" : "Category"})`} /><InfoRow label="Effective batch size" value={String(importTarget.batchSize ?? configuration?.defaultBatchSize ?? 0)} /><InfoRow label="Current target status" value={importState} /><InfoRow label="Target history" value={importTargetProgress?.lastStartedAt ? `Last run ${dateLabel(importTargetProgress.lastStartedAt)}` : "New / never run"} /></dl>
          {importTargetCatalog?.candidateCount !== null && importTargetCatalog?.candidateCount !== undefined ? <p className="mt-3 text-xs text-slate-500">About {numberLabel(importTargetCatalog.candidateCount)} candidates are listed by the provider; duplicates and validation may reduce new imports.</p> : null}
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">An active desired recipe policy and candidate staging are required. This run does not publish recipes or queue vector synchronization. Review and approval happen separately.</p>
          {importError ? <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{importError}</p> : null}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setConfirmOpen(false)} disabled={importing} className="min-h-11 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancel</button><button type="button" onClick={() => void confirmImport()} disabled={importing} className="min-h-11 rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60">{importing ? "Staging…" : "Stage Candidates"}</button></div>
        </section>
      </div> : null}
    </div>
  );
};

const Metric = ({ label, value, detail }: { label: string; value: string; detail?: string }) => <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 break-words text-sm font-bold text-slate-800">{value}</p>{detail ? <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p> : null}</div>;
const InfoRow = ({ label, value }: { label: string; value: string }) => <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3"><dt className="font-semibold text-slate-500">{label}</dt><dd className="break-words text-slate-800">{value}</dd></div>;
const InlineError = ({ message, onRetry }: { message: string; onRetry: () => void }) => <div className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between" role="alert"><span>{message}</span><button type="button" onClick={onRetry} className="min-h-10 shrink-0 rounded-lg border border-amber-300 px-3 font-semibold hover:bg-amber-100">Retry</button></div>;

export default RecipeImportPanel;
