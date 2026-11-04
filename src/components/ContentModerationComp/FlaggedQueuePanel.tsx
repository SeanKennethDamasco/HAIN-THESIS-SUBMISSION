import { useCallback, useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { SkeletonBlock } from "../DashboardOverview/DashboardMotion";
import Pagination from "../Pagination";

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
  severe: "bg-red-50 text-red-700 border-red-200",
  moderate: "bg-amber-50 text-amber-700 border-amber-200",
  mild: "bg-slate-50 text-slate-600 border-slate-200",
};

const TYPE_ICON: Record<FlaggedItem["content_type"], string> = {
  post: "article",
  comment: "chat_bubble",
  username: "person",
};

const TYPE_LABEL: Record<FlaggedItem["content_type"], string> = {
  post: "Post",
  comment: "Comment",
  username: "Username",
};

const TYPE_FILTERS = [
  { label: "All", value: "" },
  { label: "Posts", value: "post" },
  { label: "Comments", value: "comment" },
  { label: "Usernames", value: "username" },
];

const formatDate = (value: string) =>
  new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const getActionLabel = (type: FlaggedItem["content_type"]) => {
  if (type === "post") return "Reject Post";
  if (type === "comment") return "Remove Comment";
  return "Suspend Account (7 days)";
};

function DetailModal({
  item,
  resolving,
  error,
  canSuspend,
  onClose,
  onResolve,
}: {
  item: FlaggedItem;
  resolving: boolean;
  error: string;
  canSuspend: boolean;
  onClose: () => void;
  onResolve: (resolution: "cleared" | "action_taken") => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); if (!resolving) onClose(); }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const buttons = Array.from(dialogRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (!first) { event.preventDefault(); dialogRef.current.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [onClose, resolving]);
  const title =
    item.content_type === "username"
      ? "Flagged Username"
      : item.post_title || `Flagged ${TYPE_LABEL[item.content_type]}`;

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <style>{`
        @keyframes flagModalIn {
          from { opacity: 0; transform: translateY(12px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="flag-detail-title" tabIndex={-1}
        className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
        style={{ animation: "flagModalIn 240ms cubic-bezier(0.16,1,0.3,1) both" }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="material-icons text-base text-slate-400">
                {TYPE_ICON[item.content_type]}
              </span>
              <span className="text-xs font-black uppercase tracking-wide text-slate-400">
                {TYPE_LABEL[item.content_type]}
              </span>
              {item.post_type && (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-500">
                  {item.post_type}
                </span>
              )}
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_STYLES[item.severity]}`}>
                {item.severity}
              </span>
            </div>
            <h3 id="flag-detail-title" className="mt-2 truncate text-lg font-bold text-slate-900">
              {title}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Flagged on {formatDate(item.created_at)}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={resolving}
            className="rounded-md px-3 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            Close
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          {item.image_url && (
            <img
              src={item.image_url}
              alt=""
              className="mb-4 h-56 w-full rounded-lg object-cover"
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-black uppercase text-slate-400">
                Flagged Item ID
              </p>
              <p className="mt-1 break-all text-sm font-semibold text-slate-700">
                {item.content_id}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-black uppercase text-slate-400">
                Item Type
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-700">
                {TYPE_LABEL[item.content_type]}
              </p>
            </div>
          </div>

          {item.author && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
              <p className="mb-3 text-xs font-black uppercase tracking-wide text-slate-400">
                Author
              </p>
              <div className="flex items-center gap-3">
                {item.author.profileImageUrl ? (
                  <img
                    src={item.author.profileImageUrl}
                    alt=""
                    className="h-9 w-9 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {item.author.displayName?.[0]?.toUpperCase() || "A"}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-800">
                    {item.author.displayName}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {item.author.email}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
            <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-400">
              {item.content_type === "username" ? "Flagged Name" : "Flagged Content"}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">
              {item.content_text || "No content text available."}
            </p>
          </div>

          <div className="mt-4">
            <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-400">
              Matched Words
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.matched_words.map((word) => (
                <span
                  key={word}
                  className="rounded-md border border-red-100 bg-red-50 px-2 py-1 text-xs font-bold text-red-600"
                >
                  {word}
                </span>
              ))}
            </div>
          </div>
        </div>

        {error && <p role="alert" className="px-5 py-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            onClick={() => onResolve("cleared")}
            disabled={resolving}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Clear
          </button>
          <button
            onClick={() => onResolve("action_taken")}
            disabled={resolving || (item.content_type === "username" && !canSuspend)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {getActionLabel(item.content_type)}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function FlaggedQueuePanel({ refreshKey }: { refreshKey?: number }) {
  const { token, admin } = useAuth();
  const canSuspend = admin?.role === "admin" || admin?.role === "super_admin";
  const pending = useRef(false);
  const [error, setError] = useState("");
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
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [token, page, typeFilter]);

  useEffect(() => { void fetchQueue(); }, [fetchQueue, refreshKey]);
  useEffect(() => { setPage(1); }, [typeFilter]);

  const resolve = async (id: string, resolution: "cleared" | "action_taken") => {
    if (pending.current) return;
    const item = items.find((entry) => entry.id === id);
    if (resolution === "action_taken" && item?.content_type === "username") {
      if (!canSuspend) { setError("Only an administrator can suspend an account."); return; }
      if (!window.confirm("Suspend this entire account for 7 days? Existing active restrictions will not be replaced.")) return;
    }
    pending.current = true;
    setError("");
    setResolving(id);
    try {
      await axios.post(
        `${import.meta.env.VITE_API_URL}/api/moderation/queue/${id}/resolve`,
        { resolution },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setItems((prev) => prev.filter((item) => item.id !== id));
      setTotal((value) => Math.max(0, value - 1));
      if (viewItem?.id === id) setViewItem(null);
    } catch (err) {
      setError(axios.isAxiosError(err) ? err.response?.data?.message || "Unable to resolve this flag. Please retry." : "Unable to resolve this flag. Please retry.");
    } finally {
      pending.current = false;
      setResolving(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-4">
      {error && !viewItem && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-800">Flagged Items</h2>
            <p className="mt-1 text-xs text-slate-500">
              Review all pending flagged posts, comments, and usernames in one table.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TYPE_FILTERS.map((filter) => (
              <button
                key={filter.value}
                onClick={() => setTypeFilter(filter.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  typeFilter === filter.value
                    ? "bg-primary text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-primary hover:text-primary"
                }`}
              >
                {filter.label}
              </button>
            ))}
            <span className="rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-500">
              {total} pending
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full table-fixed divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th className="w-[140px] px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  Type
                </th>
                <th className="w-[110px] px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  Severity
                </th>
                <th className="min-w-[280px] px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  Flagged Content
                </th>
                <th className="w-[210px] px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  Matched Words
                </th>
                <th className="w-[150px] px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  Date
                </th>
                <th className="w-[310px] px-4 py-3 text-right text-xs font-bold uppercase tracking-wide text-slate-400">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                [0, 1, 2, 3].map((row) => (
                  <tr key={row}>
                    <td className="px-4 py-4"><SkeletonBlock className="h-4 w-20" /></td>
                    <td className="px-4 py-4"><SkeletonBlock className="h-5 w-16" /></td>
                    <td className="px-4 py-4"><SkeletonBlock className="h-4 w-full" /></td>
                    <td className="px-4 py-4"><SkeletonBlock className="h-4 w-28" /></td>
                    <td className="px-4 py-4"><SkeletonBlock className="h-4 w-24" /></td>
                    <td className="px-4 py-4"><SkeletonBlock className="ml-auto h-8 w-32" /></td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <span className="material-icons text-4xl text-slate-200">check_circle</span>
                    <p className="mt-3 text-sm font-semibold text-slate-500">
                      No flagged items pending review.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="align-top hover:bg-slate-50/60">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <span className="material-icons text-base text-slate-400">
                          {TYPE_ICON[item.content_type]}
                        </span>
                        <div>
                          <p className="text-sm font-bold text-slate-700">
                            {TYPE_LABEL[item.content_type]}
                          </p>
                          {item.post_type && (
                            <p className="text-xs capitalize text-slate-400">
                              {item.post_type}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_STYLES[item.severity]}`}>
                        {item.severity}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <p className="line-clamp-1 text-sm font-bold text-slate-800">
                        {item.content_type === "username"
                          ? "Flagged username"
                          : item.post_title || `Flagged ${TYPE_LABEL[item.content_type]}`}
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-500">
                        {item.content_text || "No text content available."}
                      </p>
                      {item.author && (
                        <p className="mt-1 truncate text-xs text-slate-400">
                          By {item.author.displayName} | {item.author.email}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex max-h-16 flex-wrap gap-1 overflow-hidden">
                        {item.matched_words.map((word) => (
                          <span
                            key={word}
                            className="rounded-md border border-red-100 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600"
                          >
                            {word}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-slate-500">
                      {formatDate(item.created_at)}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          onClick={() => setViewItem(item)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-primary/20 px-3 text-xs font-bold text-primary hover:bg-primary/5"
                        >
                          Details
                        </button>
                        <button
                          onClick={() => resolve(item.id, "cleared")}
                          disabled={Boolean(resolving)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Clear
                        </button>
                        <button
                          onClick={() => resolve(item.id, "action_taken")}
                          disabled={Boolean(resolving) || (item.content_type === "username" && !canSuspend)}
                          className="inline-flex h-8 items-center gap-1 rounded-md bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {getActionLabel(item.content_type)}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {totalPages > 1 && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={limit}
          itemLabel="flagged items"
          className="rounded-lg border border-slate-200"
          onPageChange={setPage}
        />
      )}

      {viewItem && (
        <DetailModal
          item={viewItem}
          resolving={Boolean(resolving)}
          error={error}
          canSuspend={canSuspend}
          onClose={() => { if (!pending.current) setViewItem(null); }}
          onResolve={(resolution) => resolve(viewItem.id, resolution)}
        />
      )}
    </div>
  );
}
