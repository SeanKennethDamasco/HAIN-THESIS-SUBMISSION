import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";

const API_URL = import.meta.env.VITE_API_URL;
const POLL_INTERVAL_MS = 5000;
const MAX_POLL_ATTEMPTS = 60;
const DEFAULT_MAX_RECIPES = 5;
const DEFAULT_CHUNK_SIZE = 10;
const MAX_BATCH_VALUE = 25;

type RunStatus = "queued" | "running" | "completed" | "completed_with_failures" | "failed";
interface EnrichmentRun {
  run_id: string;
  status: RunStatus;
  max_recipes: number;
  batch_size: number;
  scanned_count: number;
  suggested_count: number;
  no_evidence_count: number;
  skipped_count: number;
  failed_count: number;
  total_count: number;
  pending_count: number;
  retrying_count: number;
  processing_count: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  last_error: string | null;
}
interface EnrichmentItem {
  item_id: number;
  recipe_id: string | null;
  recipe_title: string;
  status: string;
  attempt_count: number;
  retry_count: number;
  suggestion_id: string | null;
  last_error: string | null;
  started_at: string | null;
  completed_at: string | null;
}
interface RunDetail extends EnrichmentRun {
  items: EnrichmentItem[];
  pagination: { limit: number; offset: number; total: number };
}
interface Props { token: string | null; onRunCompleted?: () => void }

const authHeaders = (token: string | null, json = false): HeadersInit => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});
const isActive = (status?: string) => status === "queued" || status === "running";
const terminalStatus = (status?: string) => status === "completed" || status === "completed_with_failures" || status === "failed";
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
const statusClass = (status: string) => status === "completed" ? "bg-emerald-100 text-emerald-800" :
  status === "completed_with_failures" || status === "failed" ? "bg-amber-100 text-amber-900" : "bg-sky-100 text-sky-800";

export const RecipeMetadataEnrichmentBatch = ({ token, onRunCompleted }: Props) => {
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "super_admin";
  const [runs, setRuns] = useState<EnrichmentRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [itemOffset, setItemOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pollAttempts, setPollAttempts] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const [maxRecipes, setMaxRecipes] = useState(String(DEFAULT_MAX_RECIPES));
  const [batchSize, setBatchSize] = useState(String(DEFAULT_CHUNK_SIZE));
  const requestInFlight = useRef(false);
  const actionInFlight = useRef(false);
  const notifiedCompleted = useRef(new Set<string>());

  const refresh = useCallback(async (quiet = false) => {
    if (!token || requestInFlight.current) return;
    requestInFlight.current = true;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const listResponse = await fetch(`${API_URL}/api/recipes/metadata-enrichment/runs?limit=20&offset=0`, {
        headers: authHeaders(token),
        cache: "no-store",
      });
      const listBody = await listResponse.json().catch(() => null);
      if (!listResponse.ok) throw new Error(listBody?.message || "Batch enrichment runs are unavailable. The Admin Server update and migration 021 may not be deployed yet.");
      const nextRuns = Array.isArray(listBody?.runs) ? listBody.runs as EnrichmentRun[] : [];
      setRuns(nextRuns);
      const currentId = selectedRunId && nextRuns.some((run) => run.run_id === selectedRunId)
        ? selectedRunId
        : nextRuns.find((run) => isActive(run.status))?.run_id || nextRuns[0]?.run_id || null;
      setSelectedRunId(currentId);
      if (!currentId) { setDetail(null); return; }

      const detailResponse = await fetch(`${API_URL}/api/recipes/metadata-enrichment/runs/${encodeURIComponent(currentId)}?limit=100&offset=${itemOffset}`, {
        headers: authHeaders(token),
        cache: "no-store",
      });
      const detailBody = await detailResponse.json().catch(() => null);
      if (!detailResponse.ok) throw new Error(detailBody?.message || "Batch enrichment progress is unavailable.");
      const nextDetail = detailBody?.run as RunDetail | undefined;
      if (!nextDetail) throw new Error("The Admin Server returned an invalid batch run response.");
      setDetail(nextDetail);
      if (terminalStatus(nextDetail.status) && !notifiedCompleted.current.has(nextDetail.run_id)) {
        notifiedCompleted.current.add(nextDetail.run_id);
        onRunCompleted?.();
      }
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Batch enrichment runs are unavailable.");
    } finally {
      requestInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, selectedRunId, itemOffset, onRunCompleted]);

  useEffect(() => { void refresh(); }, [refresh]);

  const activeRun = detail?.run_id === selectedRunId ? detail : runs.find((run) => run.run_id === selectedRunId);
  const runIsActive = isActive(activeRun?.status);
  const hasActiveRun = runs.some((run) => isActive(run.status));
  const parsedMaxRecipes = Number(maxRecipes);
  const parsedBatchSize = Number(batchSize);
  const maxRecipesValid = maxRecipes.trim() !== "" && Number.isInteger(parsedMaxRecipes) && parsedMaxRecipes >= 1 && parsedMaxRecipes <= MAX_BATCH_VALUE;
  const batchSizeValid = batchSize.trim() !== "" && Number.isInteger(parsedBatchSize) && parsedBatchSize >= 1 && parsedBatchSize <= MAX_BATCH_VALUE;

  useEffect(() => {
    if (!runIsActive || pollPaused || pollAttempts >= MAX_POLL_ATTEMPTS) return;
    const timer = window.setInterval(() => {
      setPollAttempts((current) => current + 1);
      void refresh(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [runIsActive, pollPaused, pollAttempts, refresh]);

  useEffect(() => {
    if (pollAttempts >= MAX_POLL_ATTEMPTS && runIsActive) setPollPaused(true);
  }, [pollAttempts, runIsActive]);

  const selectRun = (runId: string) => {
    setItemOffset(0);
    setSelectedRunId(runId);
    setExpandedRunId(runId);
    setDetail(null);
  };

  const submitAction = async (kind: "start" | "resume", runId?: string) => {
    if (!token || !isSuperAdmin || actionInFlight.current) return;
    actionInFlight.current = true;
    setActionBusy(true);
    setError("");
    setNotice("");
    try {
      const url = kind === "start"
        ? `${API_URL}/api/recipes/metadata-enrichment/runs`
        : `${API_URL}/api/recipes/metadata-enrichment/runs/${encodeURIComponent(runId || "")}/resume`;
      const response = await fetch(url, {
        method: "POST",
        headers: authHeaders(token, true),
        body: JSON.stringify(kind === "start" ? { maxRecipes: parsedMaxRecipes, batchSize: parsedBatchSize } : {}),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || (response.status === 404
        ? "Batch enrichment is not deployed yet. Apply migration 021 and deploy the Admin Server update first."
        : "Unable to update the metadata enrichment run."));
      if (body?.runId) {
        setSelectedRunId(body.runId);
        setItemOffset(0);
        setDetail(null);
      }
      setPollAttempts(0);
      setPollPaused(false);
      setNotice(kind === "start" ? "Batch run started. Suggestions remain pending for human review." : "Batch run resumed.");
      await refresh(true);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Unable to update the metadata enrichment run.");
    } finally {
      actionInFlight.current = false;
      setActionBusy(false);
    }
  };

  const choosePage = (offset: number) => {
    setItemOffset(offset);
    setDetail(null);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Batch metadata enrichment">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-primary">Batch Metadata Enrichment</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Generate free, evidence-based suggestions for eligible recipes. Suggestions are not applied automatically and remain pending until reviewed and approved.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" onClick={() => { setPollAttempts(0); setPollPaused(false); void refresh(true); }} disabled={refreshing || loading || actionBusy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{refreshing ? "Refreshing…" : "Refresh runs"}</button>
          {isSuperAdmin ? <button type="button" onClick={() => void submitAction("start")} disabled={actionBusy || hasActiveRun || loading || !token || !maxRecipesValid || !batchSizeValid} className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50">{actionBusy ? "Starting…" : "Batch Generate Free Suggestions"}</button> : null}
        </div>
      </div>
      <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-4">
        {isSuperAdmin ? <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">Total Recipes to Process
            <input type="number" min={1} max={25} step={1} inputMode="numeric" value={maxRecipes} disabled={actionBusy || hasActiveRun} onChange={(event) => setMaxRecipes(event.target.value)} aria-invalid={!maxRecipesValid} aria-describedby="metadata-max-recipes-help metadata-max-recipes-error" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100" />
            <span id="metadata-max-recipes-help" className="mt-1 block font-normal text-slate-500">Maximum total recipes included in this run (1–25). Defaults to 5 for a small test.</span>
            {!maxRecipesValid ? <span id="metadata-max-recipes-error" className="mt-1 block font-semibold text-rose-700">Enter a whole number from 1 to 25.</span> : null}
          </label>
          <label className="block text-xs font-semibold text-slate-700">Recipes per Processing Chunk
            <input type="number" min={1} max={25} step={1} inputMode="numeric" value={batchSize} disabled={actionBusy || hasActiveRun} onChange={(event) => setBatchSize(event.target.value)} aria-invalid={!batchSizeValid} aria-describedby="metadata-batch-size-help metadata-batch-size-error" className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100" />
            <span id="metadata-batch-size-help" className="mt-1 block font-normal text-slate-500">Chunk size processed at a time (1–25); defaults to 10. This does not change the total run limit.</span>
            {!batchSizeValid ? <span id="metadata-batch-size-error" className="mt-1 block font-semibold text-rose-700">Enter a whole number from 1 to 25.</span> : null}
          </label>
        </div> : <p className="text-xs text-slate-600">Only Super Admins can start batch enrichment. Suggestions remain pending for human approval.</p>}
        <p className="mt-3 text-xs text-slate-600">Only active, approved official recipes are included. No Mistral call, recipe edit, import, or Pinecone sync is triggered.</p>
      </div>
      {error ? <div className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-4" role="alert"><p className="text-sm font-semibold text-amber-900">{error}</p><button type="button" onClick={() => void refresh()} className="mt-2 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100">Retry</button></div> : null}
      {notice ? <p className="border-b border-emerald-100 bg-emerald-50 px-5 py-2 text-xs text-emerald-800" role="status">{notice}</p> : null}
      {pollPaused ? <p className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900" role="status">Automatic progress refresh paused after five minutes. Use Refresh runs to check again.</p> : null}
      {loading && runs.length === 0 ? <div className="px-5 py-8 text-sm text-slate-400">Loading recent enrichment runs…</div> : runs.length === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-500">No batch enrichment runs yet. A Super Admin can start one when ready.</p> : (
        <div className="divide-y divide-slate-100">
          {runs.map((run) => {
            const expanded = expandedRunId === run.run_id;
            const shown = expanded && detail ? detail : run;
            const canResume = isSuperAdmin && ["queued", "running", "failed", "completed_with_failures"].includes(run.status);
            return <article key={run.run_id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${statusClass(run.status)}`}>{run.status.replaceAll("_", " ")}</span><span className="text-xs text-slate-500">Created {formatDate(run.created_at)}</span></div>
                  <p className="mt-2 break-all text-[10px] text-slate-400">Run {run.run_id}</p>
                  <p className="mt-1 text-xs text-slate-500">Total cap: {run.max_recipes} recipes · Selected: {run.total_count} · Chunk size: {run.batch_size} · {run.scanned_count} / {run.total_count} scanned · {run.pending_count} pending · {run.retrying_count} retrying · {run.processing_count} processing</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => expanded ? setExpandedRunId(null) : selectRun(run.run_id)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">{expanded ? "Hide outcomes" : "View outcomes"}</button>
                  {canResume ? <button type="button" onClick={() => void submitAction("resume", run.run_id)} disabled={actionBusy} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50">{actionBusy ? "Resuming…" : run.status === "running" || run.status === "queued" ? "Resume / Check Worker" : "Resume"}</button> : null}
                </div>
              </div>
              {expanded ? <>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {[["Scanned", shown.scanned_count], ["Suggested", shown.suggested_count], ["No evidence", shown.no_evidence_count], ["Skipped", shown.skipped_count], ["Failed", shown.failed_count]].map(([label, count]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-1 text-lg font-bold tabular-nums text-primary">{count}</p></div>)}
                </div>
                {shown.last_error ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Run error: {shown.last_error}</p> : null}
                {detail?.run_id === run.run_id ? <>
                  {detail.items.length ? <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200"><table className="min-w-[750px] w-full text-left text-xs"><thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-widest text-slate-400"><tr><th className="px-3 py-2">Recipe</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Attempts</th><th className="px-3 py-2">Retries</th><th className="px-3 py-2">Failure details</th></tr></thead><tbody className="divide-y divide-slate-100">{detail.items.map((item) => <tr key={item.item_id} className="align-top"><td className="px-3 py-3"><p className="font-semibold text-slate-700">{item.recipe_title}</p><p className="mt-1 break-all text-[10px] text-slate-400">{item.recipe_id || "Recipe no longer available"}</p></td><td className="px-3 py-3 capitalize text-slate-600">{item.status.replaceAll("_", " ")}</td><td className="px-3 py-3 tabular-nums text-slate-600">{item.attempt_count}</td><td className="px-3 py-3 tabular-nums text-slate-600">{item.retry_count}</td><td className="max-w-sm whitespace-normal break-words px-3 py-3 text-amber-900">{item.last_error || "—"}</td></tr>)}</tbody></table></div> : <p className="mt-4 text-xs text-slate-500">No recipe outcomes are available for this run.</p>}
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500"><span>Showing {detail.pagination.total ? detail.pagination.offset + 1 : 0}–{Math.min(detail.pagination.offset + detail.pagination.limit, detail.pagination.total)} of {detail.pagination.total}</span><div className="flex gap-2"><button type="button" onClick={() => choosePage(Math.max(0, detail.pagination.offset - detail.pagination.limit))} disabled={detail.pagination.offset === 0 || refreshing} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button><button type="button" onClick={() => choosePage(detail.pagination.offset + detail.pagination.limit)} disabled={detail.pagination.offset + detail.pagination.limit >= detail.pagination.total || refreshing} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button></div></div>
                </> : <p className="mt-4 text-xs text-slate-400">Loading run details…</p>}
              </> : null}
            </article>;
          })}
        </div>
      )}
    </section>
  );
};
