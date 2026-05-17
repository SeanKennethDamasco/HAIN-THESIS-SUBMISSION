import { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { SkeletonBlock } from "../DashboardOverview/DashboardMotion";

interface Author {
  displayName: string;
  email: string;
  profileImageUrl: string | null;
}

interface FlaggedItem {
  id: string;
  content_type: "post" | "comment" | "username";
  content_id: string;
  content_text: string;
  matched_words: string[];
  severity: "mild" | "moderate" | "severe";
  created_at: string;
  image_url: string | null;
  post_title: string | null;
  post_type: string | null;
  author: Author | null;
}

const SEVERITY_STYLES = {
  severe:   "bg-red-50 text-red-700 border-red-200",
  moderate: "bg-amber-50 text-amber-700 border-amber-200",
  mild:     "bg-slate-50 text-slate-600 border-slate-200",
};

const TYPE_ICON: Record<string, string> = {
  post:     "article",
  comment:  "chat_bubble",
  username: "person",
};

const TYPE_FILTERS = [
  { label: "All",       value: "" },
  { label: "Posts",     value: "post" },
  { label: "Comments",  value: "comment" },
  { label: "Usernames", value: "username" },
];

// ── Post Detail Modal ─────────────────────────────────────────────────────────

function PostDetailModal({
  item,
  onClose,
}: {
  item: FlaggedItem;
  onClose: () => void;
}) {
  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <style>{`
        @keyframes flagModalIn {
          from { opacity: 0; transform: translateY(12px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        className="relative z-10 w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden"
        style={{ animation: "flagModalIn 260ms cubic-bezier(0.16,1,0.3,1) both" }}
      >
        {/* Post image */}
        {item.image_url ? (
          <img
            src={item.image_url}
            alt=""
            className="w-full h-52 object-cover"
          />
        ) : (
          <div className="w-full h-32 bg-slate-100 flex items-center justify-center">
            <span className="material-icons text-4xl text-slate-300">image</span>
          </div>
        )}

        <div className="p-6 space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-base font-bold text-slate-900">
                {item.post_title || "Untitled Post"}
              </p>
              {item.post_type && (
                <span className="text-xs text-slate-400 capitalize">{item.post_type} post</span>
              )}
            </div>
            <button
              onClick={onClose}
              className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
            >
              <span className="material-icons text-xl">close</span>
            </button>
          </div>

          {/* Author */}
          {item.author && (
            <div className="flex items-center gap-2">
              {item.author.profileImageUrl ? (
                <img src={item.author.profileImageUrl} alt="" className="w-7 h-7 rounded-full object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">
                  {item.author.displayName?.[0]?.toUpperCase()}
                </div>
              )}
              <div>
                <p className="text-xs font-semibold text-slate-700">@{item.author.displayName}</p>
                <p className="text-[11px] text-slate-400">{item.author.email}</p>
              </div>
            </div>
          )}

          {/* Content preview */}
          <div className="rounded-xl bg-slate-50 px-4 py-3">
            <p className="text-sm text-slate-700 leading-relaxed">
              {item.content_text || <span className="italic text-slate-400">No content</span>}
            </p>
          </div>

          {/* Matched words */}
          <div>
            <p className="text-xs font-semibold text-slate-500 mb-2">Flagged words</p>
            <div className="flex flex-wrap gap-1.5">
              {item.matched_words.map((word) => (
                <span
                  key={word}
                  className="rounded-md bg-red-50 border border-red-100 px-2 py-0.5 text-[11px] font-bold text-red-600"
                >
                  {word}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ── Main Panel ────────────────────────────────────────────────────────────────

export default function FlaggedQueuePanel({ refreshKey }: { refreshKey?: number }) {
  const { token } = useAuth();
  const [items, setItems] = useState<FlaggedItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [viewItem, setViewItem] = useState<FlaggedItem | null>(null);
  const limit = 15;

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (typeFilter) params.set("type", typeFilter);
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/moderation/queue?${params}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setItems(res.data.items);
      setTotal(res.data.total);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [token, page, typeFilter, refreshKey]);

  useEffect(() => { fetchQueue(); }, [fetchQueue]);
  useEffect(() => { setPage(1); }, [typeFilter]);

  const resolve = async (id: string, resolution: "cleared" | "action_taken") => {
    setResolving(id);
    try {
      await axios.post(
        `${import.meta.env.VITE_API_URL}/api/moderation/queue/${id}/resolve`,
        { resolution },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setItems((prev) => prev.filter((i) => i.id !== id));
      setTotal((t) => t - 1);
      if (viewItem?.id === id) setViewItem(null);
    } catch {
      // keep item on failure
    } finally {
      setResolving(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <>
      <div className="space-y-4">
        {/* Filter tabs */}
        <div className="flex items-center gap-2">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setTypeFilter(f.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                typeFilter === f.value
                  ? "bg-primary text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:border-primary hover:text-primary"
              }`}
            >
              {f.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-slate-400">{total} pending</span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl border border-slate-100 p-4 space-y-2">
                <SkeletonBlock className="h-4 w-32" />
                <SkeletonBlock className="h-3 w-full" />
                <SkeletonBlock className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <span className="material-icons text-4xl text-slate-200">check_circle</span>
            <p className="mt-3 text-sm font-medium text-slate-500">Queue is clear</p>
            <p className="mt-1 text-xs text-slate-400">No flagged content pending review.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                {/* Post image banner */}
                {item.image_url && (
                  <img
                    src={item.image_url}
                    alt=""
                    className="w-full h-32 object-cover"
                  />
                )}

                <div className="p-4 space-y-3">
                  {/* Header row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="material-icons text-slate-400 text-base">
                        {TYPE_ICON[item.content_type]}
                      </span>
                      <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                        {item.content_type}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${SEVERITY_STYLES[item.severity]}`}>
                        {item.severity}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0">
                      {new Date(item.created_at).toLocaleDateString("en-US", {
                        month: "short", day: "numeric", year: "numeric",
                      })}
                    </span>
                  </div>

                  {/* Post title */}
                  {item.post_title && (
                    <p className="text-sm font-bold text-slate-800">{item.post_title}</p>
                  )}

                  {/* Author */}
                  {item.author && (
                    <div className="flex items-center gap-2">
                      {item.author.profileImageUrl ? (
                        <img src={item.author.profileImageUrl} alt="" className="w-6 h-6 rounded-full object-cover" />
                      ) : (
                        <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">
                          {item.author.displayName?.[0]?.toUpperCase()}
                        </div>
                      )}
                      <span className="text-xs text-slate-500">@{item.author.displayName}</span>
                    </div>
                  )}

                  {/* Content preview */}
                  <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                    {item.content_text}
                  </p>

                  {/* Matched words */}
                  <div className="flex flex-wrap gap-1.5">
                    {item.matched_words.map((word) => (
                      <span
                        key={word}
                        className="rounded-md bg-red-50 border border-red-100 px-2 py-0.5 text-[11px] font-bold text-red-600"
                      >
                        {word}
                      </span>
                    ))}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {(item.content_type === "post" || item.content_type === "comment") && (
                      <button
                        onClick={() => setViewItem(item)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                      >
                        <span className="material-icons text-sm">open_in_new</span>
                        View Post
                      </button>
                    )}
                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        onClick={() => resolve(item.id, "cleared")}
                        disabled={resolving === item.id}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
                      >
                        <span className="material-icons text-sm">check</span>
                        Clear
                      </button>
                      <button
                        onClick={() => resolve(item.id, "action_taken")}
                        disabled={resolving === item.id}
                        className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                      >
                        <span className="material-icons text-sm">gavel</span>
                        Take Action
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-2">
            <p className="text-xs text-slate-500">Page {page} of {totalPages}</p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                disabled={page === 1}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-slate-50 disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-base">chevron_left</span>
              </button>
              <button
                onClick={() => setPage((p) => Math.min(p + 1, totalPages))}
                disabled={page === totalPages}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-slate-50 disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-base">chevron_right</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {viewItem && (
        <PostDetailModal item={viewItem} onClose={() => setViewItem(null)} />
      )}
    </>
  );
}
