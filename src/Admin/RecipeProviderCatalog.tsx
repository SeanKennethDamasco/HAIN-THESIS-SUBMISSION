import { useMemo, useRef, useState } from "react";
import { safeExternalUrl } from "./recipeCandidateReviewUiModel";
import { filterCatalogTargets, loadDiscoveryPreview, type CatalogTarget, type DiscoveryPreview } from "./recipeImportUiModel";

const API_URL = import.meta.env.VITE_API_URL;
type Kind = "all" | "category" | "area";

const stateLabel = (target: CatalogTarget) => !target.configured ? "Not configured" : target.enabled ? "Enabled" : "Disabled";
const stateTone = (target: CatalogTarget) => !target.configured ? "bg-slate-100 text-slate-600" : target.enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700";

const RecipeProviderCatalog = ({ token, targets }: { token: string | null; targets: CatalogTarget[] }) => {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [configuredOnly, setConfiguredOnly] = useState(false);
  const [preview, setPreview] = useState<DiscoveryPreview | null>(null);
  const [loadingKey, setLoadingKey] = useState("");
  const [error, setError] = useState("");
  const latest = useRef("");
  const visible = useMemo(() => filterCatalogTargets(targets, search, kind, configuredOnly), [targets, search, kind, configuredOnly]);

  const openPreview = async (key: string) => {
    if (!token) return;
    latest.current = key;
    setLoadingKey(key); setError(""); setPreview(null);
    try {
      const result = await loadDiscoveryPreview(API_URL, token, key);
      if (latest.current === key) setPreview(result);
    } catch (cause) {
      if (latest.current === key) setError(cause instanceof Error ? cause.message : "The provider preview is unavailable.");
    } finally {
      if (latest.current === key) setLoadingKey("");
    }
  };

  return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Provider target catalog">
    <h2 className="text-base font-bold text-primary">Provider target catalog</h2>
    <p className="mt-1 text-sm text-slate-600">What the provider offers and how HAIN is set up for it. Previewing a target only lists source links; it does not import anything.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
      <label className="block text-sm font-semibold text-slate-700" htmlFor="catalog-search">Search targets
        <input id="catalog-search" value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal focus:border-primary focus:outline-none" />
      </label>
      <label className="block text-sm font-semibold text-slate-700" htmlFor="catalog-kind">Type
        <select id="catalog-kind" value={kind} onChange={(event) => setKind(event.target.value as Kind)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal">
          <option value="all">All</option><option value="category">Category</option><option value="area">Area</option>
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={configuredOnly} onChange={(event) => setConfiguredOnly(event.target.checked)} className="h-4 w-4 rounded border-slate-300" />Configured only</label>
    </div>
    <p className="mt-3 text-xs text-slate-500" role="status">{visible.length} of {targets.length} targets</p>
    {visible.length ? <ul className="mt-2 max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
      {visible.map((target) => <li key={target.key} className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-slate-800">{target.label}</p>
          <p className="mt-0.5 text-xs text-slate-500">{target.kind === "area" ? "Area" : "Category"}{target.candidateCount === null ? "" : ` · about ${target.candidateCount} recipes`}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${stateTone(target)}`}>{stateLabel(target)}</span>
          <button type="button" disabled={Boolean(loadingKey)} onClick={() => void openPreview(target.key)} aria-label={`Preview ${target.label} source links`} className="min-h-10 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-primary hover:bg-slate-50 disabled:opacity-50">{loadingKey === target.key ? "Loading…" : "Preview"}</button>
        </div>
      </li>)}
    </ul> : <p className="mt-2 rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No targets match these filters.</p>}
    {error ? <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
    {preview ? <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Discovery preview results">
      <h3 className="text-sm font-bold text-primary">{preview.target.label}: showing {preview.results.length} of {preview.total}</h3>
      <p className="mt-1 text-xs text-slate-600">{preview.rights.notice}</p>
      {preview.results.length ? <ul className="mt-3 space-y-2">{preview.results.map((result) => {
        const href = safeExternalUrl(result.sourceUrl);
        return <li key={result.externalId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words font-medium text-primary underline underline-offset-2">{result.title}</a> : <span className="min-w-0 break-words">{result.title}</span>}
          {result.alreadyImported ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">Already imported</span> : null}
        </li>;
      })}</ul> : <p className="mt-3 text-sm text-slate-600">The provider listed no recipes for this target.</p>}
      <p className="mt-3 text-xs text-slate-500">Source: <a href={preview.provider.attribution.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{preview.provider.attribution.name}</a></p>
    </div> : null}
  </section>;
};

export default RecipeProviderCatalog;
