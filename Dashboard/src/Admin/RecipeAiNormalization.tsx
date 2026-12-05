import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { SYSTEM_ADMIN_LABEL } from "../constants/adminRoles";

const API_URL = import.meta.env.VITE_API_URL;

interface Ingredient { name?: string; quantity?: number | string | null; amount?: number | string | null; size?: string | null; unit?: string | null; preparation?: string | null }
interface Substitution { name?: string; substitutions?: string[]; substitution?: string }
interface ContentValues { ingredients?: unknown; instructions?: unknown; cooking_time?: string | null; servings?: string | null; substitutions?: unknown }
interface Normalization {
  normalization_id: string;
  recipe_id: string;
  original_values: ContentValues;
  proposed_values: ContentValues;
  changes: string[];
  warnings: string[];
  metadata_suggestion_id: string | null;
  allergen_suggestion_id?: string | null;
  metadata_suggestions?: Record<string, string | string[]> | null;
  metadata_expected_values?: Record<string, unknown> | null;
  metadata_evidence?: Record<string, { reasoning?: string }> | null;
  allergen_suggestions?: Record<string, string[]> | null;
  allergen_evidence?: Record<string, { reasoning?: string }> | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at?: string | null;
  review_note?: string | null;
}

const authHeaders = (token: string | null, json = false): HeadersInit => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});

const asArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : [value]; } catch { return value.trim() ? [value] : []; } }
  return [];
};
const ingredientLines = (value: unknown) => asArray(value).map((item) => {
  if (!item || typeof item !== "object") return String(item ?? "");
  const ingredient = item as Ingredient;
  const line = [ingredient.quantity ?? ingredient.amount, ingredient.size, ingredient.unit, ingredient.name].filter((part) => part !== null && part !== undefined && String(part).trim()).join(" ");
  return ingredient.preparation ? `${line}, ${ingredient.preparation}` : line;
}).filter(Boolean);
const instructionLines = (value: unknown) => asArray(value).map((item) => String(item ?? "").trim()).filter(Boolean);
const substitutionLines = (value: unknown) => asArray(value).map((item) => {
  const entry = item as Substitution;
  const options = entry?.substitutions?.length ? entry.substitutions.join(", ") : entry?.substitution;
  return entry?.name ? `${entry.name} → ${options || "—"}` : JSON.stringify(item);
});
const metadataLabels: Record<string, string> = {
  cuisine: "Cuisine", region: "Region", dietary_tags: "Dietary tags", meal_type: "Meal type",
  course_type: "Course type", food_category: "Food category", allergens: "Possible allergens",
};
const listValue = (value: unknown) => {
  if (value === null || value === undefined || value === "") return "Not set";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  return String(value);
};
const scalar = (value: unknown, suffix = "") => (value === null || value === undefined || value === "" ? "Not set" : `${value}${suffix}`);

const statusStyles: Record<string, string> = {
  pending: "bg-amber-100 text-amber-900", approved: "bg-emerald-100 text-emerald-800", rejected: "bg-slate-100 text-slate-600",
};

const CompareList = ({ label, before, after, ordered = false }: { label: string; before: string[]; after: string[]; ordered?: boolean }) => {
  const List = ordered ? "ol" : "ul";
  const listClass = `mt-2 space-y-1.5 pl-4 text-xs leading-5 ${ordered ? "list-decimal" : "list-disc"}`;
  return <div className="grid gap-3 md:grid-cols-2">
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label} · current</p>{before.length ? <List className={`${listClass} text-slate-500`}>{before.map((item, index) => <li key={`before-${index}`}>{item}</li>)}</List> : <p className="mt-2 text-xs text-slate-400">Not set</p>}</div>
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">{label} · proposed</p>{after.length ? <List className={`${listClass} text-slate-800`}>{after.map((item, index) => <li key={`after-${index}`}>{item}</li>)}</List> : <p className="mt-2 text-xs text-slate-400">Not set</p>}</div>
  </div>;
};

interface Props { token: string | null; recipeId: string; canNormalize: boolean; onGenerated?: () => void; onApplied?: () => void }

export const RecipeAiNormalization = ({ token, recipeId, canNormalize, onGenerated, onApplied }: Props) => {
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "super_admin";
  const [normalizations, setNormalizations] = useState<Normalization[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    if (!token) { setLoading(false); return; }
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/recipes/${encodeURIComponent(recipeId)}/normalizations`, { headers: authHeaders(token) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "AI normalizations are unavailable.");
      setNormalizations(Array.isArray(body?.normalizations) ? body.normalizations : []);
      setEnabled(body?.enabled === true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "AI normalizations are unavailable.");
    } finally { setLoading(false); }
  }, [token, recipeId]);

  useEffect(() => { setLoading(true); setNotice(""); void load(); }, [load]);

  const pending = normalizations.find((item) => item.status === "pending");
  const reviewed = normalizations.filter((item) => item.status !== "pending");

  const generate = async () => {
    setGenerating(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API_URL}/api/recipes/${encodeURIComponent(recipeId)}/normalizations/generate`, { method: "POST", headers: authHeaders(token, true), body: JSON.stringify({}) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Unable to normalize this recipe.");
      setNotice(body?.normalization ? "AI agent finished. Review the proposed content and metadata below." : (body?.message || "The AI agent found nothing to change."));
      await load();
      if (body?.normalization) onGenerated?.();
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "Unable to normalize this recipe.");
    } finally { setGenerating(false); }
  };

  const decide = async (decision: "approve" | "reject") => {
    if (!pending) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API_URL}/api/recipes/normalizations/${encodeURIComponent(pending.normalization_id)}/${decision}`, { method: "POST", headers: authHeaders(token, true), body: JSON.stringify({}) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || `Unable to ${decision} this normalization.`);
      if (decision === "reject") setNotice("Normalization rejected. The recipe was not changed.");
      else {
        const metadataNote = Array.isArray(body?.metadataFields) && body.metadataFields.length ? ` Filled ${body.metadataFields.map((field: string) => metadataLabels[field] || field).join(", ")}.` : "";
        const staleNote = Array.isArray(body?.skippedMetadata) && body.skippedMetadata.length ? ` Skipped ${body.skippedMetadata.join(", ")} because it changed meanwhile.` : "";
        const allergenNote = body?.allergensPending ? ` Possible allergens are waiting for ${SYSTEM_ADMIN_LABEL} approval in Metadata Suggestions.` : "";
        setNotice(`Normalized recipe applied.${metadataNote}${staleNote}${allergenNote}`);
      }
      await load();
      if (decision === "approve") onApplied?.();
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : `Unable to ${decision} this normalization.`);
    } finally { setBusy(false); }
  };

  const original = pending?.original_values ?? {};
  const proposed = pending?.proposed_values ?? {};

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="AI recipe normalization">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h2 className="text-base font-bold text-primary">AI Recipe Normalization</h2><p className="mt-1 text-sm text-slate-500">The Mistral agent cleans up ingredients and instructions and fills missing details. Nothing changes until a reviewer approves it.</p></div>
        <button type="button" onClick={() => void generate()} disabled={generating || loading || !token || !enabled || !canNormalize || !!pending} className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50">{generating ? "Agent working…" : "Normalize with AI Agent"}</button>
      </div>
      {!canNormalize ? <p className="border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs text-slate-600">Only official recipes can be normalized. User-authored content stays read-only.</p> : null}
      {canNormalize && !loading && !enabled && !error ? <p className="border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs text-slate-600">AI normalization is turned off on the Admin Server (METADATA_AI_ENABLED / MISTRAL_NORMALIZER_AGENT_ID).</p> : null}
      {error ? <p className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-900" role="alert">{error}</p> : null}
      {notice ? <p className="border-b border-emerald-100 bg-emerald-50 px-5 py-2 text-xs text-emerald-800" role="status">{notice}</p> : null}
      {loading ? <div className="px-5 py-6 text-sm text-slate-400">Loading AI normalizations…</div> : pending ? <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Generated {new Date(pending.created_at).toLocaleString()}</p><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${statusStyles.pending}`}>pending</span></div>
        {pending.warnings?.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-amber-800">Check before approving</p><ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-900">{pending.warnings.map((warning, index) => <li key={`warning-${index}`}>{warning}</li>)}</ul></div> : null}
        {pending.changes?.length ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">What the agent changed</p><ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">{pending.changes.map((change, index) => <li key={`change-${index}`}>{change}</li>)}</ul></div> : null}
        <CompareList label="Ingredients" before={ingredientLines(original.ingredients)} after={ingredientLines(proposed.ingredients)} />
        <CompareList label="Instructions" before={instructionLines(original.instructions)} after={instructionLines(proposed.instructions)} ordered />
        <div className="grid gap-3 md:grid-cols-3">
          {([["Cooking time", scalar(original.cooking_time, " min"), scalar(proposed.cooking_time, " min")], ["Servings", scalar(original.servings), scalar(proposed.servings)]] as Array<[string, string, string]>).map(([label, before, after]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p><p className="mt-2 text-xs text-slate-500">Current: {before}</p><p className="mt-1 text-sm font-semibold text-slate-800">Proposed: {after}</p></div>)}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Substitutions</p>{substitutionLines(proposed.substitutions).length ? <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700">{substitutionLines(proposed.substitutions).map((line, index) => <li key={`sub-${index}`}>{line}</li>)}</ul> : <p className="mt-2 text-xs text-slate-400">Not set</p>}</div>
        </div>
        {(() => {
          const metadata = { ...(pending.metadata_suggestions ?? {}), ...(pending.allergen_suggestions ?? {}) };
          const evidence = { ...(pending.metadata_evidence ?? {}), ...(pending.allergen_evidence ?? {}) };
          const fields = Object.keys(metadata);
          if (!fields.length) return null;
          return <div><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Metadata to fill</p><div className="mt-2 grid gap-3 md:grid-cols-2">
            {fields.map((field) => <div key={field} className={`rounded-lg border p-3 ${field === "allergens" ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/50"}`}>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{metadataLabels[field] || field}</p>
              <p className="mt-1 text-xs text-slate-500">Current: {listValue(pending.metadata_expected_values?.[field])}</p>
              <p className="mt-1 text-sm font-semibold text-slate-800">Proposed: {listValue(metadata[field])}</p>
              {evidence[field]?.reasoning ? <p className="mt-1 text-xs leading-5 text-slate-600">{evidence[field]?.reasoning}</p> : null}
              {field === "allergens" ? <p className="mt-1 text-xs font-semibold text-amber-900">{isSuperAdmin ? "Possible warning only. Applied with your approval." : `Needs ${SYSTEM_ADMIN_LABEL} approval. Stays pending in Metadata Suggestions after you approve.`}</p> : null}
            </div>)}
          </div></div>;
        })()}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3"><p className="text-xs text-slate-500">Approving applies the ingredients, instructions, filled details, and metadata above in one step.</p><div className="flex gap-2"><button type="button" onClick={() => void decide("reject")} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{busy ? "Saving…" : "Reject"}</button><button type="button" onClick={() => void decide("approve")} disabled={busy} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-emerald-950 disabled:opacity-50">Approve &amp; apply</button></div></div>
      </div> : <p className="px-5 py-6 text-center text-sm text-slate-500">No pending AI normalization for this recipe.</p>}
      {reviewed.length ? <div className="border-t border-slate-100 px-5 py-3"><button type="button" onClick={() => setShowHistory((value) => !value)} className="text-xs font-bold text-primary hover:underline">{showHistory ? "Hide history" : `View history (${reviewed.length})`}</button>{showHistory ? <ol className="mt-2 space-y-1">{reviewed.map((item) => <li key={item.normalization_id} className="text-xs text-slate-600"><span className={`mr-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${statusStyles[item.status]}`}>{item.status}</span>{new Date(item.created_at).toLocaleString()}{item.review_note ? ` · ${item.review_note}` : ""}</li>)}</ol> : null}</div> : null}
    </section>
  );
};
