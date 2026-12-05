import { useEffect, useState } from "react";
import { SkeletonBlock } from "../components/DashboardOverview/DashboardMotion";
import { clampPage, loadImportRuns, runTone, runTriggerLabel, targetLabel, type CatalogTarget, type ImportRun } from "./recipeImportUiModel";

const API_URL = import.meta.env.VITE_API_URL;
const PAGE_SIZE = 10;
const when = (value: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";

const RecipeImportHistory = ({ token, catalog, refreshKey }: { token: string | null; catalog: CatalogTarget[]; refreshKey: number }) => {
  const [runs, setRuns] = useState<ImportRun[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true); setError("");
    loadImportRuns(API_URL, token, PAGE_SIZE, (page - 1) * PAGE_SIZE)
      .then((body) => {
        if (cancelled) return;
        const count = body.pagination?.total ?? 0;
        setRuns(body.runs ?? []); setTotal(count);
        setPage((current) => clampPage(current, count, PAGE_SIZE));
      })
      .catch((cause) => { if (!cancelled) { setRuns([]); setError(cause instanceof Error ? cause.message : "Import history is unavailable."); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, page, refreshKey, retry]);

  return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Import history">
    <h2 className="text-base font-bold text-primary">Import history</h2>
    <p className="mt-1 text-sm text-slate-600">Every recorded run, newest first. "Held or skipped" includes candidates waiting for review.</p>
    {loading ? <div className="mt-4 space-y-2"><SkeletonBlock className="h-16 rounded-lg" /><SkeletonBlock className="h-16 rounded-lg" /></div> : null}
    {error ? <div role="alert" className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"><span>{error}</span><button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-10 shrink-0 rounded-lg border border-amber-300 px-3 font-semibold hover:bg-amber-100">Retry</button></div> : null}
    {!loading && !error && !runs.length && total === 0 ? <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No import runs are recorded.</p> : null}
    {!loading && runs.length ? <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
      {runs.map((run) => <li key={run.import_run_id} className="min-w-0 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm font-semibold text-slate-800">{run.import_target ? targetLabel(run.import_target, catalog) : "All targets"} · {runTriggerLabel(run.trigger_type)}</p>
          <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${runTone(run.status)}`}>{run.status.replaceAll("_", " ")}</span>
        </div>
        <p className="mt-1 text-xs text-slate-600">{run.fetched_count} fetched · {run.imported_count} imported · {run.skipped_count} held or skipped · {run.duplicate_count} duplicates · {run.failed_count} failed</p>
        <p className="mt-1 text-xs text-slate-500">{run.provider} · {when(run.started_at)}</p>
        {run.error_message ? <p className="mt-1 break-words text-xs text-red-700">{run.error_message}</p> : null}
      </li>)}
    </ul> : null}
    {total > PAGE_SIZE ? <div className="mt-4 flex items-center justify-between gap-3 text-sm"><button type="button" disabled={page === 1 || loading} onClick={() => setPage((value) => value - 1)} className="min-h-10 rounded-lg border border-slate-200 px-3 disabled:opacity-50">Previous</button><span>Page {page} of {Math.ceil(total / PAGE_SIZE)}</span><button type="button" disabled={page * PAGE_SIZE >= total || loading} onClick={() => setPage((value) => value + 1)} className="min-h-10 rounded-lg border border-slate-200 px-3 disabled:opacity-50">Next</button></div> : null}
  </section>;
};

export default RecipeImportHistory;
