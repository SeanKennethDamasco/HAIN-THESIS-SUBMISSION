import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { clampPage, withSingleFlight } from "./recipeImportUiModel";
import {
  CANDIDATE_STATUS_HELP, DIMENSION_LABELS, EVIDENCE_TO_POLICY, POLICY_TO_EVIDENCE, SINGLE_VALUE, allergenWarnings, buildCorrectionPayload, canReviewCandidate,
  candidateContentProblems, correctionErrors, evidenceSourceLabel, loadCandidateDetail, postCandidateDecision, promoteBlockReason, promotionMessage, reviewableDimensions, safeExternalUrl,
  type CandidateDetailResponse, type EvidenceDimension,
} from "./recipeCandidateReviewUiModel";

const API_URL = import.meta.env.VITE_API_URL;
type CandidateSummary = {
  candidate_id: string; provider: string; external_recipe_id: string; source_target: string;
  policy_id: string; policy_version: number; evaluation_result: string; status: string;
  reason: string; created_at: string; title: string | null; image: string | null;
};
const statuses = ["review_required", "matched", "rejected", "promoted", "duplicate", "dismissed"];
const display = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const resultTone = (result: string) => result === "MATCH" ? "bg-emerald-50 text-emerald-900 border-emerald-200"
  : result === "REJECT" ? "bg-red-50 text-red-900 border-red-200" : "bg-amber-50 text-amber-950 border-amber-200";

export const RecipeImportCandidateReview = ({ token }: { token: string | null }) => {
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "super_admin";
  const [status, setStatus] = useState("review_required");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<CandidateSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [detail,setDetail] = useState<CandidateDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [retry, setRetry] = useState(0);
  const [edits, setEdits] = useState<Partial<Record<EvidenceDimension, string[]>>>({});
  const [note, setNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState<"" | "corrections" | "reject" | "promote">("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const detailPanelRef = useRef<HTMLElement | null>(null);
  const limit = 10;

  useEffect(() => {
    if (detailLoading || detailError || detail) detailPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [detailLoading, detailError, detail]);

  useEffect(() => {
    const controller = new AbortController();
    if (!token) { setLoading(false); setError("Sign in to review import candidates."); return () => controller.abort(); }
    setLoading(true); setError("");
    const params = new URLSearchParams({ status, limit: String(limit), offset: String((page - 1) * limit) });
    void fetch(`${API_URL}/api/recipe-import-candidates?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Import candidates are unavailable.");
      return body as { candidates: CandidateSummary[]; pagination: { total: number }; statusCounts?: Record<string, number> };
    }).then((body) => {
      const count = body.pagination?.total ?? 0;
      setRows(body.candidates ?? []); setTotal(count); setStatusCounts(body.statusCounts ?? null);
      // Closing the last candidate on a page must not strand the reviewer on an empty one.
      setPage((current) => clampPage(current, count, limit));
    })
      .catch((cause) => { if (cause instanceof DOMException && cause.name === "AbortError") return; setRows([]); setTotal(0); setStatusCounts(null); setError(cause instanceof Error ? cause.message : "Import candidates are unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, status, page, retry]);

  const loadDetail = useCallback(async (id: string) => {
    if (!token) return;
    setDetailLoading(true); setDetailError("");
    try {
      setDetail(await loadCandidateDetail(API_URL, token, id));
      setEdits({}); setNote(""); setRejectReason("");
    } catch (cause) { setDetailError(cause instanceof Error ? cause.message : "Candidate details are unavailable."); }
    finally { setDetailLoading(false); }
  }, [token]);

  const inspect = (id: string) => {
    if (detailLoading || busy) return;
    setDetail(null); setNotice(""); setActionError("");
    void loadDetail(id);
  };

  const act = (action: "corrections" | "reject" | "promote", body: Record<string, unknown>, confirmText: string | null, success: (result: Record<string, unknown>) => string) => {
    if (!token || !detail) return;
    if (confirmText && !window.confirm(confirmText)) return;
    const id = detail.candidate.candidate_id;
    void withSingleFlight(lock, async () => {
      setBusy(action); setActionError(""); setNotice("");
      try {
        const result = await postCandidateDecision(API_URL, token, id, action, { revision: detail.candidate.revision, ...body });
        setNotice(success(result));
        await loadDetail(id);
        setRetry((value) => value + 1);
      } catch (cause) { setActionError(cause instanceof Error ? cause.message : "The decision could not be saved."); }
      finally { setBusy(""); }
    });
  };

  const candidate = detail?.candidate;
  const reviewable = candidate ? canReviewCandidate(candidate.status) : false;
  const dimensions = candidate ? reviewableDimensions(candidate.policy_snapshot) : [];
  const correction = candidate ? buildCorrectionPayload(edits, candidate.candidate_evidence, note) : null;
  const correctionProblems = correction ? correctionErrors(correction, isSuperAdmin) : [];
  const blockReason = candidate ? promoteBlockReason(candidate, detail?.promotable ?? false, isSuperAdmin) ?? candidateContentProblems(candidate.normalized_candidate)[0] ?? null : null;
  const sourceHref = safeExternalUrl(candidate?.normalized_candidate?.sourceUrl);
  const toggle = (dimension: EvidenceDimension, value: string, current: string[]) => {
    const base = edits[dimension] ?? current;
    const next = SINGLE_VALUE.has(dimension) ? (base.includes(value) ? [] : [value]) : base.includes(value) ? base.filter((item) => item !== value) : [...base, value];
    setEdits((previous) => ({ ...previous, [dimension]: next }));
  };

  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Import candidates">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
      <div><h2 className="text-base font-bold text-primary">Import Candidates</h2><p className="mt-1 max-w-2xl text-sm text-slate-600">All new candidates stay outside official recipes, including policy matches. Reviewer corrections are re-evaluated against the candidate's policy; only a System Administrator can approve and promote a MATCH.</p></div>
      <button type="button" onClick={() => setRetry((value) => value + 1)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-primary">Refresh</button>
    </div>
    <div className="p-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter candidates by status">
        {statuses.map((value) => <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); setDetail(null); setNotice(""); setActionError(""); setDetailError(""); }} className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs font-semibold ${status === value ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
          {display(value)}{statusCounts ? ` (${statusCounts[value] ?? 0})` : ""}
        </button>)}
      </div>
      <p className="mt-2 text-xs text-slate-600">{CANDIDATE_STATUS_HELP[status]}</p>
      {loading ? <p role="status" className="mt-4 text-sm text-slate-600">Loading candidates…</p> : null}
      {error ? <div role="alert" className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"><span>{error}</span><button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-10 shrink-0 rounded-lg border border-amber-300 px-3 font-semibold hover:bg-amber-100">Retry</button></div> : null}
      {!loading && !error && !rows.length && total === 0 ? <p className="mt-4 text-sm text-slate-600">No {display(status).toLowerCase()} candidates recorded.</p> : null}
      {!loading && !error && rows.length ? <div className="mt-4 space-y-2">{rows.map((row) => <article key={row.candidate_id} className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 ${candidate?.candidate_id === row.candidate_id ? "border-primary" : "border-slate-200"}`}>
        <div className="flex min-w-0 flex-1 gap-3">
          {row.image ? <img src={row.image} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" loading="lazy" /> : null}
          <div className="min-w-0"><p className="break-words text-sm font-semibold text-primary">{row.title || row.external_recipe_id}</p><p className="mt-1 break-all text-xs text-slate-600">{row.provider} · {row.source_target} · Policy v{row.policy_version} · {display(row.evaluation_result)}</p><p className="mt-1 text-xs text-slate-600">{row.reason}</p></div>
        </div>
        <button type="button" disabled={detailLoading || Boolean(busy)} onClick={() => inspect(row.candidate_id)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50">Inspect</button>
      </article>)}</div> : null}
      {total > limit ? <div className="mt-4 flex items-center justify-between gap-3 text-sm"><button type="button" disabled={page === 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-50">Previous</button><span>Page {page} of {Math.ceil(total / limit)}</span><button type="button" disabled={page * limit >= total || loading} onClick={() => setPage((value) => value + 1)} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-50">Next</button></div> : null}
      {detailLoading ? <p ref={(node) => { detailPanelRef.current = node; }} className="mt-4 text-sm text-slate-600" role="status">Loading candidate…</p> : null}
      {detailError ? <p ref={(node) => { detailPanelRef.current = node; }} role="alert" className="mt-4 text-sm text-red-700">{detailError}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}
      {candidate && detail ? <div ref={(node) => { detailPanelRef.current = node; }} className="mt-5 scroll-mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Candidate detail">
        <div className="flex flex-wrap items-start gap-4">
          {candidate.normalized_candidate?.foodImage ? <img src={candidate.normalized_candidate.foodImage} alt={candidate.normalized_candidate.title || "Candidate recipe"} className="h-24 w-24 shrink-0 rounded-lg object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-base font-bold text-primary">{candidate.normalized_candidate?.title || candidate.external_recipe_id}</h3>
            <p className="mt-1 break-all text-xs text-slate-600">{candidate.provider} #{candidate.external_recipe_id} · target {candidate.source_target}</p>
            <p className="mt-1 break-all text-xs text-slate-600">Policy v{candidate.policy_version}{candidate.policy_current ? " (active)" : " (no longer active)"} · Status {display(candidate.status)}</p>
            <p className={`mt-2 inline-block rounded-md border px-2 py-1 text-xs font-bold ${resultTone(candidate.evaluation_result)}`}>Evaluation: {display(candidate.evaluation_result)}</p>
            <p className="mt-2 text-sm text-slate-700">{candidate.reason}</p>
            <p className="mt-2 break-all text-xs text-slate-600">Source: {sourceHref ? <a href={sourceHref} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{sourceHref}</a> : candidate.normalized_candidate?.sourceUrl || `No source link recorded by ${candidate.provider}`}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <h4 className="text-sm font-bold text-primary">Normalized ingredients</h4>
            {candidate.normalized_candidate?.ingredients?.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {candidate.normalized_candidate.ingredients.map((ingredient, index) => <li key={`${ingredient.name ?? "ingredient"}-${index}`}>
                {[ingredient.amount, ingredient.unit, ingredient.name].filter(Boolean).join(" ")}
              </li>)}
            </ul> : <p className="mt-2 text-sm text-amber-800">No ingredients available; promotion is blocked.</p>}
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <h4 className="text-sm font-bold text-primary">Instructions</h4>
            {candidate.normalized_candidate?.instructions?.length ? <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">
              {candidate.normalized_candidate.instructions.map((step, index) => <li key={index}>{step}</li>)}
            </ol> : <p className="mt-2 text-sm text-amber-800">No instructions available; promotion is blocked.</p>}
            {(candidate.normalized_candidate?.instructions?.length ?? 0) === 1 ? <p className="mt-2 text-xs text-amber-800">At least two instruction steps are required for promotion.</p> : null}
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950" aria-label="Allergen warnings">
          <p className="font-bold">Allergen safety</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">{allergenWarnings(candidate).map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>

        <h4 className="mt-4 text-sm font-bold text-primary">Required configuration vs observed</h4>
        {!(candidate.decision_details ?? []).length ? <p className="mt-1 text-xs text-slate-600">The policy selected no criteria for this candidate.</p> : null}
        <div className="mt-2 grid gap-3 md:grid-cols-2">{(candidate.decision_details ?? []).map((decision) => {
          const observation = candidate.candidate_evidence?.[POLICY_TO_EVIDENCE[decision.dimension]];
          return <div key={decision.dimension} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
            <p className="font-bold text-primary">{DIMENSION_LABELS[POLICY_TO_EVIDENCE[decision.dimension]]} · <span className={decision.result === "MATCH" ? "text-emerald-800" : decision.result === "REJECT" ? "text-red-800" : "text-amber-800"}>{display(decision.result)}</span></p>
            <p className="mt-1">{decision.dimension === "excludedAllergens" ? "Excluded" : "Required"}: {(decision.required ?? []).join(", ") || "Any"}</p>
            <p>Observed: {(decision.observed ?? []).join(", ") || <span className="text-amber-800">Missing</span>}</p>
            {observation?.conflicting ? <p className="text-red-800">Conflicting evidence</p> : null}
            <p className="mt-1">{decision.reason}</p>
            <p className="mt-1 text-slate-500">Source: {evidenceSourceLabel(observation)}</p>
            {(decision.evidence ?? []).length ? <p className="mt-1 break-words text-slate-500">Evidence: {decision.evidence.join("; ")}</p> : <p className="mt-1 text-amber-800">No supporting evidence recorded.</p>}
            {observation?.provenance?.supersedes ? <p className="mt-1 break-words text-slate-500">Replaced: {evidenceSourceLabel(observation.provenance.supersedes)} — {observation.provenance.supersedes.values.join(", ") || "none"}</p> : null}
          </div>;
        })}</div>

        {actionError ? <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{actionError}</p> : null}

        {reviewable && dimensions.length ? <fieldset className="mt-5 rounded-lg border border-slate-200 bg-white p-4" disabled={Boolean(busy)} aria-label="Reviewer corrections">
          <legend className="px-1 text-sm font-bold text-primary">Reviewed metadata</legend>
          <p className="text-xs text-slate-600">Confirm or correct the values this policy needs. Saving runs the evaluator again; it can MATCH, stay held, or reject the candidate.</p>
          <div className="mt-3 space-y-3">{dimensions.map((dimension) => {
            const observed = candidate.candidate_evidence?.[dimension]?.values ?? [];
            const selected = edits[dimension] ?? observed;
            const lockedAllergen = dimension === "allergens" && !isSuperAdmin;
            return <div key={dimension} className="min-w-0">
              <p className="text-xs font-bold text-slate-700">{DIMENSION_LABELS[dimension]}{SINGLE_VALUE.has(dimension) ? " (one value)" : ""}{dimension === "allergens" ? " — declared allergens; leave none checked only when confirmed absent" : ""}</p>
              {lockedAllergen ? <p className="mt-1 text-xs text-amber-800">Only a System Administrator can make an allergen determination.</p> : null}
              <div className="mt-1 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">{(detail.vocabulary[EVIDENCE_TO_POLICY[dimension]] ?? []).map((value) =>
                <label key={value} className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs has-[:checked]:border-emerald-600 has-[:checked]:bg-emerald-50">
                  <input type="checkbox" disabled={lockedAllergen} checked={selected.includes(value)} onChange={() => toggle(dimension, value, observed)} />{value}
                </label>)}</div>
              {dimension === "allergens" && isSuperAdmin && edits.allergens === undefined ? <button type="button" onClick={() => setEdits((previous) => ({ ...previous, allergens: observed }))} className="mt-1 text-xs font-semibold text-primary underline">Record a determination with the current selection</button> : null}
            </div>;
          })}</div>
          <label className="mt-3 block text-xs font-bold text-slate-700" htmlFor="candidate-review-note">Review note{edits.allergens !== undefined ? " (required for allergen determinations)" : " (optional)"}
            <textarea id="candidate-review-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm font-normal" />
          </label>
          {Object.keys(correction?.corrections ?? {}).length && correctionProblems.length ? <ul className="mt-2 list-disc pl-4 text-xs text-amber-800">{correctionProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(busy) || correctionProblems.length > 0} onClick={() => correction && act("corrections", correction, null, (result) => `Saved. Re-evaluation: ${display(String(result.result))}.`)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy === "corrections" ? "Saving…" : "Save reviewed metadata"}</button>
            {Object.keys(edits).length ? <button type="button" disabled={Boolean(busy)} onClick={() => { setEdits({}); setNote(""); }} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">Discard changes</button> : null}
          </div>
        </fieldset> : null}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {reviewable ? <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm font-bold text-primary">Reject</p>
            <p className="mt-1 text-xs text-slate-600">Rejected candidates are closed and can never be promoted.</p>
            <label className="mt-2 block text-xs font-bold text-slate-700" htmlFor="candidate-reject-reason">Reason
              <input id="candidate-reject-reason" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} maxLength={500} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm font-normal" />
            </label>
            <button type="button" disabled={Boolean(busy) || rejectReason.trim().length < 5} onClick={() => act("reject", { reason: rejectReason.trim() }, "Reject this candidate? It will never become an official recipe.", () => "Candidate rejected.")} className="mt-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-800 disabled:opacity-50">{busy === "reject" ? "Rejecting…" : "Reject candidate"}</button>
          </div> : null}
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm font-bold text-primary">Approve and promote</p>
            <p className="mt-1 text-xs text-slate-600">Creates the official recipe through the existing deduplication path, transfers reviewed metadata, and queues vector sync only after the recipe exists.</p>
            {blockReason ? <p className="mt-2 text-xs text-amber-800">{blockReason}</p> : null}
            {candidate.promoted_recipe_id ? <p className="mt-2 break-all text-xs text-emerald-800">Official recipe {candidate.promoted_recipe_id}</p> : null}
            <button type="button" disabled={Boolean(busy) || Boolean(blockReason)} onClick={() => act("promote", {}, `Promote "${candidate.normalized_candidate?.title || candidate.external_recipe_id}" to an official recipe? This cannot be undone from this screen.`, promotionMessage)} className="mt-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy === "promote" ? "Promoting…" : "Approve & promote"}</button>
          </div>
        </div>

        <div className="mt-5" aria-label="Decision history">
          <h4 className="text-sm font-bold text-primary">Status and decision history</h4>
          <ol className="mt-2 space-y-2 text-xs text-slate-600">
            <li>Recorded by import · {new Date(candidate.created_at).toLocaleString()}</li>
            {detail.history.map((event, index) => <li key={`${event.action}-${index}`} className="break-words"><span className="font-semibold">{display(event.action.replace(/_recipe_import_candidate$/, ""))}</span> · {event.admin ? `${[event.admin.first_name, event.admin.last_name].filter(Boolean).join(" ") || "Admin"} (${event.admin.role ?? "admin"})` : "System"} · {new Date(event.created_at).toLocaleString()}<p className="text-slate-500">{event.description}{typeof event.metadata?.note === "string" && event.metadata.note ? ` Note: ${event.metadata.note}` : ""}{typeof event.metadata?.reason === "string" ? ` Reason: ${event.metadata.reason}` : ""}</p></li>)}
            {candidate.review_action === "auto_match" ? <li>Matched automatically during import · {candidate.reviewed_at ? new Date(candidate.reviewed_at).toLocaleString() : ""}</li> : null}
          </ol>
        </div>
      </div> : null}
    </div>
  </section>;
};
