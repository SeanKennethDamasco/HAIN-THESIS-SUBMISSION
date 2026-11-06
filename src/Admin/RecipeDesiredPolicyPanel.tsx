import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { loadRecipeTaxonomy, type TaxonomyDimension } from "./recipeTaxonomyUiModel";
import { parseDesiredPolicyResponse, parseSavedDraft } from "./recipeDesiredPolicyUiModel";

const API_URL = import.meta.env.VITE_API_URL;
const dimensions = [
  { key: "cuisine", label: "Cuisine" }, { key: "region", label: "Region" },
  { key: "excludedAllergens", label: "Allergens to exclude" }, { key: "dietaryTags", label: "Dietary tags" },
  { key: "foodCategory", label: "Food category" }, { key: "mealType", label: "Meal type" },
  { key: "courseType", label: "Course type" },
] as const;
type Key = typeof dimensions[number]["key"];
type Criteria = Record<Key, string[]>;
type Stored = { policyId: string; version: number; status: string; criteria: Criteria; createdAt: string; activatedAt: string | null };
type Preview = { provider: string; hints: Array<{ dimension: Key; value: string; targetKeys: string[]; postFetchEvaluation: boolean }>; advisory: string };
const emptyCriteria = (): Criteria => ({ cuisine: [], region: [], excludedAllergens: [], dietaryTags: [], foodCategory: [], mealType: [], courseType: [] });

const RecipeDesiredPolicyPanel = ({ token }: { token: string | null }) => {
  const { admin } = useAuth();
  const canManage = admin?.role === "super_admin";
  const [criteria, setCriteria] = useState<Criteria>(emptyCriteria);
  const [taxonomy, setTaxonomy] = useState<TaxonomyDimension[]>([]);
  const [draft, setDraft] = useState<Stored | null>(null);
  const [active, setActive] = useState<Stored | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [dirty, setDirty] = useState(false);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(`${API_URL}/api/recipe-desired-policy${path}`, {
      ...init, cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message || `Request failed (${response.status}).`);
    return body as T;
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    if (!token) { setLoading(false); setError("Sign in to view desired recipe configuration."); return; }
    void (async () => {
      const [taxonomyResult, policiesResult] = await Promise.allSettled([
        loadRecipeTaxonomy(API_URL, token), request<{ draft: Stored | null; active: Stored | null }>("/"),
      ]);
      if (cancelled) return;
      if (taxonomyResult.status === "fulfilled") setTaxonomy(taxonomyResult.value.dimensions);
      else setError("Recipe taxonomy is unavailable. Selection controls cannot load.");
      if (policiesResult.status === "fulfilled") {
        const policyState = parseDesiredPolicyResponse<Stored>(policiesResult.value);
        if (policyState) {
          setStorageReady(true);
          setDraft(policyState.draft);
          setActive(policyState.active);
          setCriteria(policyState.draft?.criteria ?? policyState.active?.criteria ?? emptyCriteria());
        } else {
          setStorageReady(false);
          setNotice("The policy API returned an empty or invalid response. Policy state is unknown; imports must remain blocked until it can be confirmed.");
        }
      } else {
        setStorageReady(false);
        const reason = policiesResult.reason instanceof Error ? policiesResult.reason.message : "Policy storage is unavailable.";
        setNotice(`${reason} The current policy state is unknown. Selection and discovery preview are temporary; nothing is saved.`);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [token, request]);

  const toggle = (key: Key, value: string) => {
    setCriteria((current) => ({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] }));
    setDirty(true); setPreview(null); setNotice("");
  };
  const runPreview = async () => {
    if (busy) return;
    setBusy(true); setPreviewError(""); setPreview(null);
    try {
      const body = await request<{ preview: Preview }>("/preview", { method: "POST", body: JSON.stringify({ criteria }) });
      setPreview(body.preview);
    } catch (cause) { setPreviewError(cause instanceof Error ? cause.message : "Discovery preview failed."); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (busy || !canManage || !storageReady) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const body = await request<unknown>("/draft", { method: "PUT", body: JSON.stringify({ criteria, expectedDraftVersion: draft?.version ?? null }) });
      const savedDraft = parseSavedDraft<Stored>(body);
      if (!savedDraft) throw new Error("The policy API returned an invalid saved draft. No changes were confirmed.");
      setDraft(savedDraft); setDirty(false); setNotice(`Draft version ${savedDraft.version} saved. Drafts do not affect imports until activated.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save draft."); }
    finally { setBusy(false); }
  };
  const activate = async () => {
    if (busy || !canManage || !storageReady || !draft || dirty) return;
    if (!window.confirm(`Activate draft version ${draft.version}? Manual and scheduled imports will then stage every fetched recipe as a candidate. Nothing is published automatically: even a MATCH needs System Administrator approval.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const body = await request<{ active: Stored }>("/activate", { method: "POST", body: JSON.stringify({ policyId: draft.policyId, version: draft.version }) });
      setActive(body.active); setDraft(null); setNotice(`Version ${body.active.version} activated. Imports now stage fetched recipes as candidates under it; they appear in Review and are not published automatically.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to activate draft."); }
    finally { setBusy(false); }
  };
  const taxonomyById = new Map(taxonomy.map((item) => [item.id, item]));
  const selectedCount = Object.values(criteria).reduce((sum, values) => sum + values.length, 0);

  return <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Desired Recipe Configuration">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-bold text-primary">Desired Recipe Configuration</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Choose HAIN criteria separately from TheMealDB targets. Values within a dimension use OR; selected dimensions use AND. Empty means Any.</p></div>
      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">{loading ? "Loading policy state…" : !storageReady ? "Policy state unknown" : `${active ? `Active policy v${active.version}` : "No active policy"} · ${draft ? `Draft v${draft.version}` : "No saved draft"}`}</div>
    </div>
    <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">{loading || !storageReady ? "Active policy state is not confirmed." : active ? `Imports are staged under policy v${active.version}.` : "Imports are blocked until a policy is active."} Every fetched recipe becomes a candidate, and even a MATCH needs System Administrator approval before it is published. Activating a policy does not start an import. Unknown allergens never mean allergen-free. AI suggestions cannot approve a recipe or confirm allergen safety.</p>
    {loading ? <p className="mt-4 text-sm text-slate-600">Loading taxonomy and policy…</p> : null}
    {error ? <p role="alert" className="mt-4 text-sm text-red-700">{error}</p> : null}
    {notice ? <p role="status" className="mt-4 text-sm text-amber-900">{notice}</p> : null}
    {!loading && !storageReady ? <p role="status" className="mt-3 text-sm font-semibold text-amber-900">Unsaved local selections only. Saving and activation are disabled until the policy API is available.</p> : null}
    <div className="mt-5 grid gap-4 md:grid-cols-2">
      {dimensions.map(({ key, label }) => {
        const taxonomyDimension = taxonomyById.get(key === "excludedAllergens" ? "allergens" : key);
        return <fieldset key={key} className="min-w-0 rounded-lg border border-slate-200 p-4" disabled={loading || !taxonomyDimension || busy}>
          <legend className="px-1 text-sm font-bold text-primary">{label}</legend>
          <p className="mb-3 text-xs text-slate-500">{key === "excludedAllergens" ? "Exclusion · unknown requires review" : criteria[key].length ? "Selected values use OR" : "Any"}</p>
          {key === "region" ? <p className="mb-3 text-xs text-amber-800">Current region vocabulary mixes island groups and administrative regions; review classifications carefully.</p> : null}
          <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
            {(taxonomyDimension?.values ?? []).map((value) => <label key={value} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 has-[:checked]:border-emerald-600 has-[:checked]:bg-emerald-50">
              <input type="checkbox" checked={criteria[key].includes(value)} onChange={() => toggle(key, value)} />{value}
            </label>)}
            {!taxonomyDimension ? <span className="text-xs text-slate-500">Taxonomy unavailable.</span> : null}
          </div>
        </fieldset>;
      })}
    </div>
    <div className="mt-5 flex flex-wrap items-center gap-2">
      <button type="button" disabled={loading || busy || !taxonomy.length} onClick={runPreview} className="rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50">Preview discovery</button>
      {canManage ? <button type="button" disabled={loading || busy || !storageReady || !dirty || !taxonomy.length} onClick={save} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save draft</button> : null}
      {canManage && draft ? <button type="button" disabled={busy || !storageReady || dirty} onClick={activate} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Activate saved draft</button> : null}
      <span className="text-xs text-slate-500">{selectedCount} selected criteria · {canManage ? "System Administrator controls" : "Read-only access"}</span>
    </div>
    <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Discovery Preview">
      <h3 className="text-sm font-bold text-primary">Discovery Preview</h3>
      <p className="mt-1 text-xs text-slate-600">Catalog targets only help find candidates. Every criterion still needs post-fetch evaluation; the preview never starts an import.</p>
      {previewError ? <p role="alert" className="mt-2 text-sm text-red-700">{previewError}</p> : null}
      {preview ? <div className="mt-3 space-y-2 text-sm text-slate-700">{preview.hints.length ? preview.hints.map((hint) => <p key={`${hint.dimension}:${hint.value}`}><strong>{dimensions.find((item) => item.key === hint.dimension)?.label ?? hint.dimension} · {hint.value}:</strong> {hint.targetKeys.length ? hint.targetKeys.join(", ") : "No direct provider target; classify after fetch or review"}</p>) : <p>No restrictions selected; all provider targets remain available.</p>}</div> : null}
    </div>
  </section>;
};

export default RecipeDesiredPolicyPanel;
