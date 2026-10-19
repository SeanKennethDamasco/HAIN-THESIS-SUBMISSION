import { useCallback, useEffect, useState } from "react";
import Pagination from "../components/Pagination";
import { SkeletonBlock } from "../components/DashboardOverview/DashboardMotion";
import { MetadataSuggestionReview } from "./MetadataSuggestionReview";
import { RecipeMetadataEnrichmentBatch } from "./RecipeMetadataEnrichmentBatch";

const API_URL = import.meta.env.VITE_API_URL;
const authHeaders = (token: string | null): HeadersInit =>
  token ? { Authorization: `Bearer ${token}` } : {};

type CountRow = { value: string; count: number };
type Distribution = { value: string; count: number }[];

interface DatasetAnalytics {
  generatedAt: string;
  totals: {
    recipes: number;
    bySource: CountRow[];
    byStatus: CountRow[];
    imported: number;
    byImportProvider: { provider: string; count: number }[];
  };
  distributions: {
    cuisine: Distribution;
    region: Distribution;
    mealType: Distribution;
    foodCategory: Distribution;
    dietaryTags: Distribution;
    courseType: Distribution;
    declaredAllergens?: Distribution;
  };
  metadata: {
    completeness: { total: number; fields: Record<string, { present: number; missing: number }> };
    canonicalTaxonomy: Record<string, { canonicalValues: number; legacyValues: number; recordsWithLegacyValues: number }>;
    allergens: {
      reviewStatus: { unknown: number; reviewed: number; invalid: number };
      declarations: {
        recordsWithStoredValues: number;
        recordsWithoutStoredValues: number;
        reviewedWithoutDeclaredAllergens: number;
        unknownWithStoredValues: number;
      };
    };
    formats: {
      ingredients: Record<string, number>;
      allergens: Record<string, number>;
      substitution: Record<string, number>;
      substitutions: Record<string, number>;
    };
    substitutions: { recordsWithEitherFormat: number; recordsWithoutSubstitutionData: number };
  };
  pineconeQueueHealth: {
    label: string;
    tracked: number;
    synced: number;
    pending: number;
    retrying: number;
    processing: number;
    withErrors: number;
    ready: number;
  };
}

interface ReviewQualityFlags {
  missingFields: string[];
  noncanonicalValues: Record<string, string[]>;
  allergenReviewStatusUnknown: boolean;
  allergenDeclarationsMissing: boolean;
  allergenValuesUnverified: boolean;
  legacyIngredientFormat: boolean;
  ingredientFormat: string;
}

interface ReviewRecipe {
  recipe_id: string;
  title: string | null;
  source: string | null;
  status: string | null;
  cuisine: string | null;
  region: string | null;
  dietary_tags: unknown;
  meal_type: unknown;
  food_category: unknown;
  course_type: unknown;
  allergens: unknown;
  allergen_status: string | null;
  ingredients: unknown;
  instructions: unknown;
  import_providers: string | null;
  external_recipe_ids: string | null;
  qualityFlags: ReviewQualityFlags;
}

interface RecipeMetadataReviewResponse {
  recipes: ReviewRecipe[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const numberFormat = (value: number) => new Intl.NumberFormat().format(value || 0);
const canonicalAllergenTypes = [
  "milk", "egg", "fish", "shellfish", "tree nuts", "peanuts",
  "wheat", "soybean", "sesame", "mustard", "celery",
];

const DistributionPanel = ({ title, items }: { title: string; items: Distribution }) => {
  const maximum = Math.max(1, ...items.map((item) => item.count));
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4" aria-label={`${title} distribution`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-bold text-primary">{title}</h3>
        <span className="text-xs text-slate-400">{items.length} values</span>
      </div>
      {items.length ? (
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
          {items.map((item) => (
            <div key={`${title}-${item.value}`} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 text-xs">
              <span className="truncate text-slate-600" title={item.value}>{item.value}</span>
              <span className="text-right font-semibold tabular-nums text-slate-700">{numberFormat(item.count)}</span>
              <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-full rounded-full bg-[#E07B2A]" style={{ width: `${Math.max(2, (item.count / maximum) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-6 text-center text-sm text-slate-400">No recorded values yet.</p>
      )}
    </section>
  );
};

const MetricList = ({ title, items }: { title: string; items: CountRow[] }) => (
  <section className="rounded-lg border border-slate-200 bg-white p-4">
    <h3 className="text-sm font-bold text-primary">{title}</h3>
    {items.length ? (
      <dl className="mt-3 divide-y divide-slate-100">
        {items.map((item) => (
          <div key={`${title}-${item.value}`} className="flex items-center justify-between gap-3 py-2 text-sm">
            <dt className="truncate text-slate-600">{item.value}</dt>
            <dd className="font-bold tabular-nums text-slate-800">{numberFormat(item.count)}</dd>
          </div>
        ))}
      </dl>
    ) : <p className="mt-3 text-sm text-slate-400">No records yet.</p>}
  </section>
);

const Stat = ({ label, value, detail }: { label: string; value: number | string; detail?: string }) => (
  <div className="rounded-lg border border-slate-200 bg-white p-4">
    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p>
    <p className="mt-1 text-xl font-bold text-primary">{typeof value === "number" ? numberFormat(value) : value}</p>
    {detail ? <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p> : null}
  </div>
);

export const RecipeDatasetAnalytics = ({ token }: { token: string | null }) => {
  const [data, setData] = useState<DatasetAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!token) {
      setLoading(false);
      setError("Sign in with an authorized admin account to view dataset analytics.");
      return () => controller.abort();
    }
    setLoading(true);
    setError("");
    fetch(`${API_URL}/api/recipes/dataset/analytics`, { headers: authHeaders(token), signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.message || "Dataset analytics are unavailable.");
        return body as DatasetAnalytics;
      })
      .then(setData)
      .catch((fetchError: unknown) => {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setError(fetchError instanceof Error ? fetchError.message : "Dataset analytics are unavailable.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, retry]);

  if (loading) return <div className="grid gap-4 md:grid-cols-3"><SkeletonBlock className="h-24 rounded-xl" /><SkeletonBlock className="h-24 rounded-xl" /><SkeletonBlock className="h-24 rounded-xl" /><SkeletonBlock className="h-72 rounded-xl md:col-span-3" /></div>;
  if (error) return <div className="rounded-xl border border-amber-200 bg-white p-6" role="alert"><p className="font-semibold text-amber-900">Analytics unavailable</p><p className="mt-1 text-sm text-amber-800">{error}</p><button onClick={() => setRetry((value) => value + 1)} className="mt-3 rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-50">Retry</button></div>;
  if (!data) return null;

  const completeness = Object.entries(data.metadata.completeness.fields);
  const formatLabel: Record<string, string> = { cuisine: "Cuisine", region: "Region", ingredients: "Ingredients", instructions: "Instructions", foodCategory: "Food category", dietaryTags: "Dietary tags", mealType: "Meal type", courseType: "Course type" };
  const declaredAllergenCounts = canonicalAllergenTypes.map((value) => ({
    value,
    count: data.distributions.declaredAllergens?.find((item) => item.value === value)?.count ?? 0,
  }));
  const maximumDeclaredAllergenCount = Math.max(1, ...declaredAllergenCounts.map((item) => item.count));

  return (
    <div className="space-y-5">
      {data.totals.recipes === 0 ? <p className="rounded-lg border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">The database has no recipe records to analyze yet.</p> : null}
      <section aria-label="Recipe totals" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total recipes" value={data.totals.recipes} />
        <Stat label="Imported source links" value={data.totals.imported} detail="Counted from import-provider links; one recipe can have more than one provider link." />
        <Stat label="Import providers" value={data.totals.byImportProvider.length} />
        <Stat label="Analytics generated" value={new Date(data.generatedAt).toLocaleString()} />
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <MetricList title="Recipes by source" items={data.totals.bySource} />
        <MetricList title="Recipes by status" items={data.totals.byStatus} />
      </section>
      {data.totals.byImportProvider.length ? <section className="rounded-lg border border-slate-200 bg-white p-4"><h3 className="text-sm font-bold text-primary">Imported recipes by provider</h3><div className="mt-3 flex flex-wrap gap-2">{data.totals.byImportProvider.map((provider) => <span key={provider.provider} className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700"><strong>{provider.provider}</strong><span className="ml-2 tabular-nums">{numberFormat(provider.count)}</span></span>)}</div></section> : null}

      <section>
        <div className="mb-3"><h3 className="text-sm font-bold text-primary">Recipe metadata distributions</h3><p className="mt-1 text-xs text-slate-500">Counts use the Admin Server’s stored values; multi-value tags may count one recipe in several values.</p></div>
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          <DistributionPanel title="Food category" items={data.distributions.foodCategory} />
          <DistributionPanel title="Dietary tags" items={data.distributions.dietaryTags} />
          <DistributionPanel title="Meal type" items={data.distributions.mealType} />
          <DistributionPanel title="Cuisine" items={data.distributions.cuisine} />
          <DistributionPanel title="Region" items={data.distributions.region} />
          <DistributionPanel title="Course type" items={data.distributions.courseType} />
          {Array.isArray(data.distributions.declaredAllergens) ? (
            <section className="rounded-lg border border-slate-200 bg-white p-4" aria-label="Declared allergen distribution">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-bold text-primary">Declared Allergens</h3>
                <span className="text-xs text-slate-400">11 canonical types</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">Counts are based only on stored allergen declarations. They are not ingredient-inferred and do not indicate verified safety.</p>
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                {declaredAllergenCounts.map(({ value: allergen, count }) => {
                  return (
                    <div key={allergen} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1 text-xs">
                      <span className="capitalize text-slate-600">{allergen}</span>
                      <span className="text-right font-semibold tabular-nums text-slate-700">{numberFormat(count)}</span>
                      <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                        <div className="h-full rounded-full bg-[#E07B2A]" style={{ width: `${count === 0 ? 0 : Math.max(2, (count / maximumDeclaredAllergenCount) * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-amber-200 bg-amber-50 p-4" aria-label="Declared allergen distribution unavailable">
              <h3 className="text-sm font-bold text-amber-950">Declared Allergens</h3>
              <p className="mt-1 text-xs leading-5 text-amber-900">Allergen-type counts will appear when the Admin Server analytics update is deployed. No ingredient-based inference is shown here.</p>
              <p className="mt-4 text-2xl font-bold text-amber-950">{numberFormat(data.metadata.allergens.declarations.recordsWithStoredValues)}</p>
              <p className="text-xs text-amber-900">records with stored allergen declarations; this does not indicate verified safety</p>
            </section>
          )}
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-bold text-primary">Metadata completeness</h3><span className="text-xs text-slate-400">{numberFormat(data.metadata.completeness.total)} recipes</span></div>
          <div className="mt-3 space-y-3">
            {completeness.map(([field, counts]) => {
              const percentage = data.metadata.completeness.total ? Math.round((counts.present / data.metadata.completeness.total) * 100) : 0;
              return <div key={field}><div className="mb-1 flex justify-between gap-3 text-xs"><span className="text-slate-600">{formatLabel[field] || field}</span><span className="tabular-nums text-slate-500">{numberFormat(counts.present)} present · {numberFormat(counts.missing)} missing</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${percentage}%` }} /></div></div>;
            })}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-primary">Canonical taxonomy quality</h3>
          {Object.keys(data.metadata.canonicalTaxonomy).length ? <dl className="mt-3 divide-y divide-slate-100">{Object.entries(data.metadata.canonicalTaxonomy).map(([field, stats]) => <div key={field} className="grid grid-cols-[minmax(0,1fr)_auto] gap-1 py-2 text-xs"><dt className="font-semibold text-slate-700">{formatLabel[field] || field}</dt><dd className="text-right text-slate-500">{numberFormat(stats.canonicalValues)} canonical values · {numberFormat(stats.legacyValues)} noncanonical ({numberFormat(stats.recordsWithLegacyValues)} records)</dd></div>)}</dl> : <p className="mt-3 text-sm text-slate-400">No taxonomy quality data returned.</p>}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-bold text-primary">Allergen review and declarations</h3>
        <p className="mt-1 text-xs text-slate-500">Unknown means not reviewed; it is not a verified safety result. Stored warning declarations are a separate measure.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Review unknown" value={data.metadata.allergens.reviewStatus.unknown} detail="Not reviewed; safety is unknown." />
          <Stat label="Reviewed" value={data.metadata.allergens.reviewStatus.reviewed} detail="Review state recorded by the system." />
          <Stat label="No declarations stored" value={data.metadata.allergens.declarations.recordsWithoutStoredValues} detail="Absence of values alone does not establish allergen-free status." />
          <Stat label="Unknown with stored values" value={data.metadata.allergens.declarations.unknownWithStoredValues} detail="Warnings are present, but review remains unknown." />
          <Stat label="Reviewed without stored declarations" value={data.metadata.allergens.declarations.reviewedWithoutDeclaredAllergens} />
          <Stat label="Invalid review status" value={data.metadata.allergens.reviewStatus.invalid} />
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4"><h3 className="text-sm font-bold text-primary">Ingredient format coverage</h3><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{Object.entries(data.metadata.formats.ingredients).map(([format, count]) => <Stat key={format} label={format} value={count} />)}</div></div>
        <div className="rounded-lg border border-slate-200 bg-white p-4"><h3 className="text-sm font-bold text-primary">Substitution metadata</h3><p className="mt-1 text-xs text-slate-500">{numberFormat(data.metadata.substitutions.recordsWithEitherFormat)} recipes have substitution data; {numberFormat(data.metadata.substitutions.recordsWithoutSubstitutionData)} do not.</p><div className="mt-3 grid gap-3 sm:grid-cols-2">{(["substitution", "substitutions"] as const).map((field) => <div key={field} className="rounded-md bg-slate-50 p-3"><p className="text-xs font-bold text-slate-700">{field}</p><p className="mt-1 text-xs text-slate-500">{Object.entries(data.metadata.formats[field]).map(([format, count]) => `${format}: ${numberFormat(count)}`).join(" · ")}</p></div>)}</div></div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-primary">Pinecone queue health</h3><p className="mt-1 text-xs text-slate-500">Queue health only — this is not total Pinecone index coverage.</p></div><p className="max-w-xl text-right text-xs text-slate-400">{data.pineconeQueueHealth.label}</p></div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">{([ ["Tracked", "tracked"], ["Synced", "synced"], ["Pending", "pending"], ["Retrying", "retrying"], ["Processing", "processing"], ["With errors", "withErrors"], ["Ready", "ready"] ] as const).map(([label, key]) => <Stat key={key} label={label} value={data.pineconeQueueHealth[key]} />)}</div>
      </section>
    </div>
  );
};

const missingFieldOptions = ["cuisine", "region", "dietary_tags", "meal_type", "food_category", "course_type", "ingredients", "instructions", "allergens"];
const noncanonicalOptions = ["dietary_tags", "allergens", "food_category", "meal_type", "course_type"];
const fieldLabel = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const displayMetadata = (value: unknown) => {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? item : JSON.stringify(item)).join(", ") || "—";
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).join(", ") || "—";
  return String(value);
};

export const RecipeMetadataReview = ({ token, onInspect }: { token: string | null; onInspect: (recipeId: string) => void }) => {
  const [data, setData] = useState<RecipeMetadataReviewResponse | null>(null);
  const [search, setSearch] = useState("");
  const [delayedSearch, setDelayedSearch] = useState("");
  const [missing, setMissing] = useState("");
  const [noncanonical, setNoncanonical] = useState("");
  const [unknownAllergens, setUnknownAllergens] = useState(false);
  const [legacyIngredients, setLegacyIngredients] = useState(false);
  const [importedOnly, setImportedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [suggestionRefreshKey, setSuggestionRefreshKey] = useState(0);

  const handleBatchCompleted = useCallback(() => {
    setRetry((value) => value + 1);
    setSuggestionRefreshKey((value) => value + 1);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDelayedSearch(search.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => { setPage(1); }, [delayedSearch, missing, noncanonical, unknownAllergens, legacyIngredients, importedOnly]);

  useEffect(() => {
    const controller = new AbortController();
    if (!token) {
      setLoading(false);
      setError("Sign in with an authorized admin account to review recipe metadata.");
      return () => controller.abort();
    }
    const params = new URLSearchParams({ page: String(page), limit: "25" });
    if (delayedSearch) params.set("search", delayedSearch);
    if (missing) params.set("missing", missing);
    if (noncanonical) params.set("noncanonical", noncanonical);
    if (unknownAllergens) params.set("allergen_status", "unknown");
    if (legacyIngredients) params.set("legacy_ingredients", "true");
    if (importedOnly) params.set("imported", "true");
    setLoading(true);
    setError("");
    fetch(`${API_URL}/api/recipes/metadata-review?${params}`, { headers: authHeaders(token), signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.message || "Metadata review is unavailable.");
        return body as RecipeMetadataReviewResponse;
      })
      .then(setData)
      .catch((fetchError: unknown) => {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setError(fetchError instanceof Error ? fetchError.message : "Metadata review is unavailable.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, delayedSearch, missing, noncanonical, unknownAllergens, legacyIngredients, importedOnly, page, retry]);

  const reviewFiltersActive = Boolean(delayedSearch || missing || noncanonical || unknownAllergens || legacyIngredients || importedOnly);
  const clearFilters = () => { setSearch(""); setMissing(""); setNoncanonical(""); setUnknownAllergens(false); setLegacyIngredients(false); setImportedOnly(false); setPage(1); };

  return (
    <div className="space-y-5">
    <RecipeMetadataEnrichmentBatch token={token} onRunCompleted={handleBatchCompleted} />
    <MetadataSuggestionReview token={token} refreshKey={suggestionRefreshKey} />
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="text-base font-bold text-primary">Metadata Review</h2><p className="mt-1 text-sm text-slate-500">Read-only quality review. Open a recipe to inspect its existing detail record; this panel does not change metadata.</p></div>
      <div className="grid gap-3 border-b border-slate-100 bg-slate-50/70 p-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="xl:col-span-2"><label htmlFor="metadata-review-search" className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Search recipes</label><input id="metadata-review-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Title, recipe ID, source, cuisine..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none" /></div>
        <div><label htmlFor="metadata-review-missing" className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Missing metadata</label><select id="metadata-review-missing" value={missing} onChange={(event) => setMissing(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"><option value="">Any completeness</option>{missingFieldOptions.map((field) => <option key={field} value={field}>{fieldLabel(field)}</option>)}</select></div>
        <div><label htmlFor="metadata-review-noncanonical" className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Noncanonical value</label><select id="metadata-review-noncanonical" value={noncanonical} onChange={(event) => setNoncanonical(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"><option value="">Any taxonomy</option>{noncanonicalOptions.map((field) => <option key={field} value={field}>{fieldLabel(field)}</option>)}</select></div>
        <label className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600"><input type="checkbox" checked={unknownAllergens} onChange={(event) => setUnknownAllergens(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />Allergen review unknown</label>
        <label className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600"><input type="checkbox" checked={legacyIngredients} onChange={(event) => setLegacyIngredients(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />Legacy ingredient format</label>
        <label className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600"><input type="checkbox" checked={importedOnly} onChange={(event) => setImportedOnly(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />Imported recipes only</label>
        <div className="flex items-center justify-end"><button onClick={clearFilters} disabled={!reviewFiltersActive} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">Clear filters</button></div>
      </div>
      {unknownAllergens ? <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">Unknown means allergen safety has not been reviewed. It is not a verified allergen-free result.</p> : null}
      {error ? <div className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-4" role="alert"><p className="text-sm font-semibold text-amber-900">Metadata review unavailable</p><p className="mt-1 text-sm text-amber-800">{error}</p><button onClick={() => setRetry((value) => value + 1)} className="mt-3 rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100">Retry</button></div> : (
        <>
          <div className="overflow-x-auto">
            <table className="min-w-[1050px] w-full text-left text-sm">
              <thead className="bg-white text-[10px] font-bold uppercase tracking-widest text-slate-400"><tr><th className="px-4 py-3">Recipe</th><th className="px-4 py-3">Source</th><th className="px-4 py-3">Current metadata</th><th className="px-4 py-3">Quality flags</th><th className="px-4 py-3 text-right">Inspect</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? Array.from({ length: 6 }, (_, index) => <tr key={`metadata-row-${index}`}>{Array.from({ length: 5 }, (_, cell) => <td key={cell} className="px-4 py-4"><SkeletonBlock className="h-4 w-full max-w-[160px]" /></td>)}</tr>) : data?.recipes.length ? data.recipes.map((recipe) => {
                  const flags: string[] = [];
                  recipe.qualityFlags.missingFields.forEach((field) => flags.push(`Missing ${fieldLabel(field)}`));
                  Object.entries(recipe.qualityFlags.noncanonicalValues).forEach(([field, values]) => values.forEach((value) => flags.push(`Noncanonical ${fieldLabel(field)}: ${value}`)));
                  if (recipe.qualityFlags.allergenReviewStatusUnknown) flags.push("Allergen review unknown");
                  if (recipe.qualityFlags.allergenDeclarationsMissing) flags.push("No allergen declarations stored");
                  if (recipe.qualityFlags.allergenValuesUnverified) flags.push("Declared allergen values unreviewed");
                  if (recipe.qualityFlags.legacyIngredientFormat) flags.push(`Legacy ingredients (${recipe.qualityFlags.ingredientFormat})`);
                  return <tr key={recipe.recipe_id} className="align-top hover:bg-slate-50/60"><td className="px-4 py-4"><p className="font-bold text-primary">{recipe.title || `Recipe ${recipe.recipe_id}`}</p><p className="mt-1 break-all text-[10px] text-slate-400">{recipe.recipe_id}</p><p className="mt-1 text-xs text-slate-500">{recipe.cuisine || "Cuisine missing"} · {recipe.region || "Region missing"}</p></td><td className="px-4 py-4 text-xs text-slate-600"><p>{recipe.source || "Source missing"}</p><p className="mt-1">{recipe.status || "Status missing"}</p>{recipe.import_providers ? <p className="mt-1 text-slate-400">Imported: {recipe.import_providers}</p> : null}{recipe.external_recipe_ids ? <p className="mt-1 break-all text-[10px] text-slate-400">External ID: {recipe.external_recipe_ids}</p> : null}</td><td className="max-w-xs px-4 py-4 text-xs text-slate-600"><p><span className="font-semibold">Food:</span> {displayMetadata(recipe.food_category)}</p><p className="mt-1"><span className="font-semibold">Diet:</span> {displayMetadata(recipe.dietary_tags)}</p><p className="mt-1"><span className="font-semibold">Meal:</span> {displayMetadata(recipe.meal_type)}</p><p className="mt-1"><span className="font-semibold">Allergens:</span> {displayMetadata(recipe.allergens)}</p><p className="mt-1"><span className="font-semibold">Review:</span> {recipe.allergen_status === "reviewed" ? "Reviewed" : "Unknown"}</p></td><td className="max-w-sm px-4 py-4">{flags.length ? <div className="flex flex-wrap gap-1.5">{flags.slice(0, 6).map((flag) => <span key={flag} className={`rounded-md px-2 py-1 text-[10px] font-semibold ${flag.includes("unknown") || flag.includes("unreviewed") || flag.includes("No allergen") ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-600"}`}>{flag}</span>)}{flags.length > 6 ? <span className="px-1 py-1 text-[10px] text-slate-400">+{flags.length - 6} more</span> : null}</div> : <span className="text-xs text-emerald-700">No flags reported</span>}</td><td className="px-4 py-4 text-right"><button onClick={() => onInspect(recipe.recipe_id)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">View details</button></td></tr>;
                }) : <tr><td colSpan={5} className="px-6 py-14 text-center"><p className="text-sm font-semibold text-slate-600">{reviewFiltersActive ? "No recipes match these review filters." : "No recipe metadata records are available."}</p><p className="mt-1 text-xs text-slate-400">Try another search or clear the filters.</p></td></tr>}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={data?.pagination.page || page} totalPages={data?.pagination.totalPages || 1} totalItems={data?.pagination.total || 0} pageSize={data?.pagination.limit || 25} itemLabel="recipes to review" onPageChange={setPage} disabled={loading} />
        </>
      )}
    </section>
    </div>
  );
};
