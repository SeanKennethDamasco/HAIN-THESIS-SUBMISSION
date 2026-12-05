import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { SkeletonBlock } from "../DashboardOverview/DashboardMotion";

interface Suggestion {
  id: string;
  word: string;
  source: "feedback" | "report_threshold";
  occurrence_count: number;
  created_at: string;
}

const SOURCE_STYLES = {
  feedback:          { label: "Admin Feedback",    color: "bg-blue-50 text-blue-700 border-blue-200" },
  report_threshold:  { label: "Report Threshold",  color: "bg-purple-50 text-purple-700 border-purple-200" },
};

const SEVERITY_OPTIONS = ["mild", "moderate", "severe"] as const;

export default function SuggestionsPanel() {
  const { token } = useAuth();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [severity, setSeverity] = useState<Record<string, string>>({});

  const fetchSuggestions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/moderation/suggestions`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setSuggestions(res.data.suggestions);
    } catch {
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchSuggestions(); }, [fetchSuggestions]);

  const review = async (id: string, action: "confirm" | "dismiss") => {
    setReviewing(id);
    try {
      await axios.post(
        `${import.meta.env.VITE_API_URL}/api/moderation/suggestions/${id}/review`,
        { action, severity: severity[id] ?? "moderate" },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setSuggestions((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // keep on failure
    } finally {
      setReviewing(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Words suggested automatically — from admin feedback when flagged content is actioned,
        and from words appearing in 5+ reported posts.
      </p>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-xl border border-slate-100 p-4 flex items-center gap-4">
              <SkeletonBlock className="h-5 w-28" />
              <SkeletonBlock className="h-4 w-20" />
              <div className="ml-auto flex gap-2">
                <SkeletonBlock className="h-8 w-20" />
                <SkeletonBlock className="h-8 w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : suggestions.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center">
          <span className="material-icons text-4xl text-slate-200">auto_awesome</span>
          <p className="mt-3 text-sm font-medium text-slate-500">No suggestions yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Suggestions appear after actioning flagged content or when words appear in many reports.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {suggestions.map((s) => {
            const src = SOURCE_STYLES[s.source] ?? SOURCE_STYLES.feedback;
            return (
              <div
                key={s.id}
                className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3"
              >
                {/* Word */}
                <p className="text-sm font-bold text-slate-800 min-w-[100px]">
                  "{s.word}"
                </p>

                {/* Source badge */}
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide shrink-0 ${src.color}`}>
                  {src.label}
                </span>

                {/* Occurrences */}
                <span className="text-xs text-slate-400 shrink-0">
                  ×{s.occurrence_count}
                </span>

                {/* Severity picker (only shown before confirming) */}
                <select
                  value={severity[s.id] ?? "moderate"}
                  onChange={(e) => setSeverity((prev) => ({ ...prev, [s.id]: e.target.value }))}
                  className="ml-auto rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  {SEVERITY_OPTIONS.map((sv) => (
                    <option key={sv} value={sv}>{sv.charAt(0).toUpperCase() + sv.slice(1)}</option>
                  ))}
                </select>

                {/* Actions */}
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => review(s.id, "dismiss")}
                    disabled={reviewing === s.id}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                  >
                    Dismiss
                  </button>
                  <button
                    onClick={() => review(s.id, "confirm")}
                    disabled={reviewing === s.id}
                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50 transition-colors"
                  >
                    Add to List
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
