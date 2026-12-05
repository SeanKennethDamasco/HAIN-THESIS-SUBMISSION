import { useCallback, useEffect, useState } from "react";
import { RecipeDatasetAnalytics } from "./RecipeDatasetPanels";
import { SkeletonBlock } from "../components/DashboardOverview/DashboardMotion";
import { loadRecipeTaxonomy, orderedTaxonomyDimensions, type TaxonomyResponse } from "./recipeTaxonomyUiModel";

const API_URL = import.meta.env.VITE_API_URL;

const RecipeTaxonomyPanel = ({ token }: { token: string | null }) => {
  const [data, setData] = useState<TaxonomyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) {
      setLoading(false);
      setError("Sign in with an authorized administrator account to view the recipe taxonomy.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setData(await loadRecipeTaxonomy(API_URL, token, fetch, signal));
    } catch (fetchError) {
      if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
      setError(fetchError instanceof Error ? fetchError.message : "Recipe taxonomy is unavailable.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, retry]);

  const dimensions = orderedTaxonomyDimensions(data?.dimensions ?? []);
  return <div className="space-y-5">
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div><h2 className="text-lg font-bold text-primary">Recipe taxonomy</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">This is a read-only description of the eight metadata dimensions used by HAIN. Values are not edited here; coverage and recorded values come from the live dataset analytics.</p></div>
      {loading ? <div className="mt-5 grid gap-3 sm:grid-cols-2"><SkeletonBlock className="h-32 rounded-lg" /><SkeletonBlock className="h-32 rounded-lg" /><SkeletonBlock className="h-32 rounded-lg" /><SkeletonBlock className="h-32 rounded-lg" /></div> : null}
      {error ? <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4" role="alert"><p className="text-sm font-semibold text-amber-900">Taxonomy unavailable</p><p className="mt-1 text-sm text-amber-800">{error}</p><button type="button" onClick={() => setRetry((current) => current + 1)} className="mt-3 min-h-10 rounded-lg border border-amber-300 px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100">Retry</button></div> : null}
      {data ? <>
        {data.missingDimensions.length ? <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">The server returned a partial taxonomy. Missing dimensions: {data.missingDimensions.join(", ")}.</p> : null}
        {data.qualityIssues.map((issue) => <div key={`${issue.dimension}-${issue.title}`} className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-bold text-amber-950">{issue.title}</p><p className="mt-1 text-sm leading-6 text-amber-900">{issue.detail}</p></div>)}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {dimensions.map((dimension) => <article key={dimension.id} className="min-w-0 rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-bold text-slate-800">{dimension.label}</h3><div className="flex flex-wrap gap-1.5"><span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{dimension.cardinality === "single" ? "Single value" : "Multiple values"}</span><span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{dimension.vocabulary === "controlled" ? "Canonical list" : "Recipe-derived values"}</span></div></div>
            {dimension.safetyCritical ? <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Safety-critical. Unknown allergen status is not allergen-free. This view is read-only.</p> : null}
            <p className="mt-3 text-sm leading-5 text-slate-600">{dimension.source}</p>
            {dimension.values?.length ? <div className="mt-3 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto" aria-label={`${dimension.label} canonical vocabulary`}>{dimension.values.map((value) => <span key={value} className="max-w-full break-words rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700">{value}</span>)}</div> : <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">No administrator-managed master vocabulary.</p>}
            {dimension.id === "ingredients" ? <p className="mt-2 text-xs leading-5 text-slate-500">Ingredient names are read from recipe ingredient data and normalization; they are not an administrator-managed master list.</p> : null}
          </article>)}
        </div>
      </> : null}
    </section>
    <section aria-label="Recipe metadata coverage"><h2 className="mb-3 text-base font-bold text-primary">Dataset coverage</h2><RecipeDatasetAnalytics token={token} /></section>
  </div>;
};

export default RecipeTaxonomyPanel;
