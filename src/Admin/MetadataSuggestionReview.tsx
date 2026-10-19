import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";

const API_URL = import.meta.env.VITE_API_URL;
const fieldLabels: Record<string, string> = {
  cuisine: "Cuisine", region: "Region", dietary_tags: "Dietary tags", meal_type: "Meal type",
  food_category: "Food category", allergens: "Possible allergens",
};

interface SuggestionEvidence { reasoning?: string; evidence?: string[] }
interface MetadataSuggestion {
  suggestion_id: string;
  recipe_id: string;
  title?: string | null;
  suggestions: Record<string, string | string[]>;
  expected_values: Record<string, unknown>;
  evidence?: Record<string, SuggestionEvidence>;
  source: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at?: string | null;
  review_note?: string | null;
}
interface SuggestionHistory { action: string; created_at: string; details?: unknown }

const authHeaders = (token: string | null, json = false): HeadersInit => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});

const displayValue = (value: unknown) => {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) return "Not set";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

const statusStyles: Record<string, string> = {
  pending: "bg-amber-100 text-amber-900", approved: "bg-emerald-100 text-emerald-800", rejected: "bg-slate-100 text-slate-600",
};

interface Props { token: string | null; recipeId?: string; currentValues?: Record<string, unknown>; onReviewed?: () => void; refreshKey?: number }

export const MetadataSuggestionReview = ({ token, recipeId, currentValues, onReviewed, refreshKey = 0 }: Props) => {
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "super_admin";
  const [suggestions, setSuggestions] = useState<MetadataSuggestion[]>([]);
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected" | "all">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, SuggestionHistory[]>>({});
  const [historyErrors, setHistoryErrors] = useState<Record<string, string>>({});
  const [staleFields, setStaleFields] = useState<string[]>([]);

  const loadSuggestions = useCallback(async (quiet = false) => {
    if (!token) { setLoading(false); setError("Sign in with an authorized admin account to review metadata suggestions."); return; }
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/recipes/metadata-suggestions?status=all`, { headers: authHeaders(token) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Metadata suggestions are unavailable.");
      setSuggestions(Array.isArray(body?.suggestions) ? body.suggestions : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Metadata suggestions are unavailable.");
    } finally { setLoading(false); setRefreshing(false); }
  }, [token]);

  useEffect(() => { void loadSuggestions(); }, [loadSuggestions, refreshKey]);

  const visibleSuggestions = useMemo(() => suggestions
    .filter((item) => !recipeId || item.recipe_id === recipeId)
    .filter((item) => filter === "all" || item.status === filter), [suggestions, recipeId, filter]);

  const generate = async () => {
    if (!token || !recipeId) return;
    setGenerating(true); setError(""); setNotice(""); setStaleFields([]);
    try {
      const response = await fetch(`${API_URL}/api/recipes/${encodeURIComponent(recipeId)}/metadata-suggestions/generate-rule-based`, {
        method: "POST", headers: authHeaders(token, true), body: JSON.stringify({}),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Unable to generate free metadata suggestions.");
      setNotice(body?.suggestion ? "Free suggestions were added to the pending review history." : (body?.message || "No suggestions were supported by clear recipe evidence."));
      await loadSuggestions(true);
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "Unable to generate free metadata suggestions.");
    } finally { setGenerating(false); }
  };

  const decide = async (suggestion: MetadataSuggestion, decision: "approve" | "reject") => {
    setBusyId(suggestion.suggestion_id); setError(""); setNotice(""); setStaleFields([]);
    try {
      const response = await fetch(`${API_URL}/api/recipes/metadata-suggestions/${encodeURIComponent(suggestion.suggestion_id)}/${decision}`, {
        method: "POST", headers: authHeaders(token, true), body: JSON.stringify({}),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 409 && Array.isArray(body?.staleFields)) setStaleFields(body.staleFields);
        throw new Error(body?.message || `Unable to ${decision} this suggestion.`);
      }
      setNotice(`Suggestion ${decision === "approve" ? "approved" : "rejected"}.`);
      await loadSuggestions(true);
      if (decision === "approve") onReviewed?.();
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : `Unable to ${decision} this suggestion.`);
    } finally { setBusyId(null); }
  };

  const toggleHistory = async (suggestionId: string) => {
    if (expandedHistory === suggestionId) { setExpandedHistory(null); return; }
    setExpandedHistory(suggestionId);
    if (history[suggestionId]) return;
    try {
      const response = await fetch(`${API_URL}/api/recipes/metadata-suggestions/${encodeURIComponent(suggestionId)}/history`, { headers: authHeaders(token) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Suggestion history is unavailable.");
      setHistory((current) => ({ ...current, [suggestionId]: Array.isArray(body?.history) ? body.history : [] }));
    } catch (historyError) {
      setHistoryErrors((current) => ({ ...current, [suggestionId]: historyError instanceof Error ? historyError.message : "Suggestion history is unavailable." }));
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Metadata suggestions">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h2 className="text-base font-bold text-primary">Metadata Suggestions</h2><p className="mt-1 text-sm text-slate-500">Rule-based suggestions remain unverified until a reviewer approves them.</p>{!recipeId && !loading ? <p className="mt-1 text-xs font-semibold text-amber-800">Pending among latest {suggestions.length} loaded suggestions: {suggestions.filter((item) => item.status === "pending").length}</p> : null}</div>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor={recipeId ? "recipe-suggestion-status" : "suggestion-status-filter"}>Filter suggestions by status</label>
          <select id={recipeId ? "recipe-suggestion-status" : "suggestion-status-filter"} value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
            <option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
          </select>
          <button type="button" onClick={() => void loadSuggestions(true)} disabled={refreshing || loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        </div>
      </div>
      {recipeId ? <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3"><p className="text-xs text-slate-600">Uses recipe ingredients and local taxonomy rules. No external AI service is called.</p><button type="button" onClick={() => void generate()} disabled={generating || !token} className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50">{generating ? "Generating…" : "Generate Free Suggestions"}</button></div> : null}
      {recipeId && currentValues?.allergen_status !== undefined ? <p className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900">Allergen status: {currentValues.allergen_status === "reviewed" ? "Reviewed" : "Unknown — not verified allergen-free."}</p> : null}
      {error ? <div className="m-4 rounded-lg border border-amber-200 bg-amber-50 p-4" role="alert"><p className="text-sm font-semibold text-amber-900">{error}</p>{staleFields.length ? <p className="mt-1 text-xs text-amber-800">Changed since suggestion: {staleFields.map((field) => fieldLabels[field] || field).join(", ")}. Refresh recipe data and generate a new suggestion if needed.</p> : null}<button type="button" onClick={() => void loadSuggestions(true)} className="mt-2 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100">Retry</button></div> : null}
      {notice ? <p className="border-b border-emerald-100 bg-emerald-50 px-5 py-2 text-xs text-emerald-800" role="status">{notice}</p> : null}
      {loading ? <div className="px-5 py-8 text-sm text-slate-400">Loading metadata suggestions…</div> : visibleSuggestions.length ? <div className="divide-y divide-slate-100">
        {visibleSuggestions.map((suggestion) => {
          const fields = Object.keys(suggestion.suggestions || {});
          const hasAllergenSuggestion = fields.includes("allergens");
          return <article key={suggestion.suggestion_id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold text-primary">{suggestion.title || `Recipe ${suggestion.recipe_id}`}</p><p className="mt-1 break-all text-[10px] text-slate-400">{suggestion.recipe_id} · {suggestion.source === "rule_based" ? "Rule-based" : suggestion.source} · {new Date(suggestion.created_at).toLocaleString()}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${statusStyles[suggestion.status] || statusStyles.pending}`}>{suggestion.status}</span></div>
            <p className="mt-3 text-xs font-semibold text-slate-500">{suggestion.status === "pending" ? "Unverified suggestion" : `Review status: ${suggestion.status}`}{hasAllergenSuggestion ? " · Allergen warnings require Super Admin approval" : ""}</p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {fields.map((field) => {
                const details = suggestion.evidence?.[field];
                return <div key={field} className={`rounded-lg border p-3 ${field === "allergens" ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-slate-50"}`}>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{fieldLabels[field] || field.replaceAll("_", " ")}</p>
                  <p className="mt-2 text-xs text-slate-500"><span className="font-semibold">Current when suggested:</span> {displayValue(suggestion.expected_values?.[field])}</p>
                  {recipeId && currentValues && <p className="mt-1 text-xs text-slate-500"><span className="font-semibold">Current recipe value:</span> {displayValue(currentValues[field])}</p>}
                  <p className="mt-1 text-sm font-semibold text-slate-800"><span className="font-semibold text-slate-500">Suggested:</span> {displayValue(suggestion.suggestions[field])}</p>
                  {details?.reasoning ? <p className="mt-2 text-xs leading-5 text-slate-600"><span className="font-semibold">Reasoning:</span> {details.reasoning}</p> : null}
                  {details?.evidence?.length ? <div className="mt-2"><p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Evidence</p><ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-600">{details.evidence.map((item, index) => <li key={`${field}-evidence-${index}`}>{item}</li>)}</ul></div> : null}
                  {field === "allergens" ? <p className="mt-2 text-xs font-semibold text-amber-900">Possible warning only. This does not establish allergen-free status or verified safety.</p> : null}
                </div>;
              })}
            </div>
            {suggestion.review_note ? <p className="mt-3 text-xs text-slate-500">Review note: {suggestion.review_note}</p> : null}
            {suggestion.status === "pending" ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3"><p className="text-xs text-slate-500">Approval applies every listed field together; field-level approval is not supported by the Admin Server.</p><div className="flex gap-2"><button type="button" onClick={() => void decide(suggestion, "reject")} disabled={busyId === suggestion.suggestion_id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">{busyId === suggestion.suggestion_id ? "Saving…" : "Reject all"}</button>{(!hasAllergenSuggestion || isSuperAdmin) ? <button type="button" onClick={() => void decide(suggestion, "approve")} disabled={busyId === suggestion.suggestion_id} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-emerald-950 disabled:opacity-50">Approve all</button> : <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Super Admin approval required</span>}</div></div> : null}
            <div className="mt-3"><button type="button" onClick={() => void toggleHistory(suggestion.suggestion_id)} className="text-xs font-bold text-primary hover:underline">{expandedHistory === suggestion.suggestion_id ? "Hide history" : "View history"}</button>{expandedHistory === suggestion.suggestion_id ? <div className="mt-2 rounded-lg bg-slate-50 p-3">{historyErrors[suggestion.suggestion_id] ? <p className="text-xs text-amber-800" role="alert">{historyErrors[suggestion.suggestion_id]}</p> : history[suggestion.suggestion_id]?.length ? <ol className="space-y-2">{history[suggestion.suggestion_id].map((event, index) => <li key={`${suggestion.suggestion_id}-${index}`} className="text-xs text-slate-600"><span className="font-semibold capitalize">{event.action.replaceAll("_", " ")}</span> · {new Date(event.created_at).toLocaleString()}<p className="mt-1 text-[10px] text-slate-400">{displayValue(event.details)}</p></li>)}</ol> : <p className="text-xs text-slate-400">Loading history…</p>}</div> : null}</div>
          </article>;
        })}
      </div> : <p className="px-5 py-10 text-center text-sm text-slate-500">{recipeId ? "No suggestions match this recipe and status filter." : "No suggestions match this status filter."}</p>}
      {!recipeId && !loading ? <p className="border-t border-slate-100 px-5 py-2 text-[10px] text-slate-400">The Admin Server returns at most the latest 100 suggestions.</p> : null}
    </section>
  );
};
