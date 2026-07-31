import { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "../DashboardOverview/DashboardMotion";

interface DeletionEntry {
  userId: string;
  username: string;
  displayName: string;
  email: string;
  profileImageUrl: string | null;
  requestDate: string;
  daysRemaining: number;
}

export default function DeletionQueue() {
  const { token } = useAuth();
  const [queue, setQueue] = useState<DeletionEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const limit = 5;

  const fetchQueue = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: limit.toString(),
      });

      const baseUrl = import.meta.env.VITE_API_URL;
      const res = await axios.get(
        `${baseUrl}/api/users/deletion-queue?${params}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      // Mapping para sa flexible response structure
      const fetchedUsers = res.data.users || res.data;
      const fetchedTotal =
        res.data.total ||
        (Array.isArray(fetchedUsers) ? fetchedUsers.length : 0);

      setQueue(Array.isArray(fetchedUsers) ? fetchedUsers : []);
      setTotal(fetchedTotal);
    } catch (err) {
      console.error("Failed to fetch deletion queue:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) fetchQueue();
  }, [token, currentPage]);

  const handleRestore = async (userId: string, username: string) => {
    const confirmRestore = window.confirm(
      `Restore account of @${username}? This cancels the deletion request.`,
    );
    if (!confirmRestore) return;

    try {
      const baseUrl = import.meta.env.VITE_API_URL;
      await axios.patch(
        `${baseUrl}/api/users/${userId}/restore`,
        {},
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      fetchQueue();
    } catch (err) {
      alert("Failed to restore account.");
    }
  };

  const totalPages = Math.ceil(total / limit);
  const skeletonRows = Array.from({ length: 5 }, (_, index) => index);
  const compactEmpty = !loading && queue.length === 0;

  return (
    <MotionPanel
      delayMs={420}
      className={`mt-8 flex w-full flex-col ${compactEmpty ? "" : "h-[600px]"}`}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-slate-400">
            delete_sweep
          </span>
          <h3 className="text-base font-bold text-slate-800">
            30-Day Deletion Queue
          </h3>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wider bg-red-100 text-red-600 px-2.5 py-1 rounded-full border border-red-200">
          {total} Accounts Pending
        </span>
      </div>

      <div className={`bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col ${compactEmpty ? "" : "flex-1"}`}>
        <div className={`${compactEmpty ? "" : "flex-1"} overflow-x-auto overflow-y-auto scrollbar-thin relative bg-white`}>
          <table className="w-full text-left border-separate border-spacing-0">
            <thead>
              <tr className="bg-slate-50">
                {[
                  "User Account",
                  "Request Date",
                  "Grace Period Progress",
                  "Action",
                ].map((header, idx) => (
                  <th
                    key={header}
                    className={`sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 ${
                      idx === 3 ? "text-right" : ""
                    }`}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                skeletonRows.map((row) => (
                  <tr key={`deletion-skeleton-${row}`}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <SkeletonBlock className="h-10 w-10 rounded-full" />
                        <div>
                          <SkeletonBlock className="h-4 w-32" />
                          <SkeletonBlock className="mt-2 h-3 w-44" />
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <SkeletonBlock className="h-4 w-28" />
                      <SkeletonBlock className="mt-2 h-3 w-20" />
                    </td>
                    <td className="px-6 py-4">
                      <SkeletonBlock className="h-4 w-32" />
                      <SkeletonBlock className="mt-2 h-2 w-full rounded-full" />
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex justify-end">
                        <SkeletonBlock className="h-8 w-28" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : queue.length > 0 ? (
                queue.map((entry) => {
                  const daysLeft = Math.max(
                    0,
                    entry.daysRemaining || 0,
                  );
                  const progressPercent = (daysLeft / 30) * 100;

                  let barColor = "bg-green-500";
                  let statusText = "text-green-600";

                  if (daysLeft <= 7) {
                    barColor = "bg-red-500";
                    statusText = "text-red-600";
                  } else if (daysLeft <= 15) {
                    barColor = "bg-amber-500";
                    statusText = "text-amber-600";
                  }

                  return (
                    <tr
                      key={entry.userId}
                      className="hover:bg-slate-50/50 transition-colors"
                      style={{ animation: "dashboardFadeUp 220ms ease-out both" }}
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          {entry.profileImageUrl ? (
                            <img
                              src={entry.profileImageUrl}
                              alt=""
                              className="w-10 h-10 rounded-full object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 font-bold text-sm border border-slate-200 uppercase">
                              {(entry.displayName || entry.username || "?")[0]}
                            </div>
                          )}

                          <div>
                            <p className="text-sm font-bold text-slate-800">
                              {entry.displayName || entry.username}
                            </p>
                            <p className="text-xs text-slate-400">
                              {entry.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-slate-600">
                            {new Date(entry.requestDate).toLocaleDateString(
                              "en-US",
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              },
                            )}
                          </span>
                          <span className="text-[10px] text-slate-400 font-bold uppercase">
                            ID: {entry.userId.substring(0, 8)}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1.5 min-w-[200px]">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase">
                            <span className={statusText}>
                              {daysLeft} Days Left
                            </span>
                            <span className="text-slate-400">
                              {progressPercent.toFixed(0)}%
                            </span>
                          </div>
                          <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`${barColor} h-full rounded-full transition-all duration-700`}
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          onClick={() =>
                            handleRestore(entry.userId, entry.username)
                          }
                          className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 border border-slate-200 rounded transition-colors active:scale-95"
                        >
                          Restore Account
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-slate-400">
                      <span className="material-symbols-outlined text-4xl text-slate-300">
                        delete_sweep
                      </span>
                      <p className="text-sm font-semibold text-slate-500">
                        No deletion requests
                      </p>
                      <p className="text-xs leading-5">
                        Accounts requesting deletion will appear here during the
                        30-day grace period.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {!compactEmpty && (
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-between shrink-0">
          <p className="text-sm text-slate-500 font-medium">
            Showing {queue.length > 0 ? (currentPage - 1) * limit + 1 : 0}–
            {Math.min(currentPage * limit, total)} of {total}
          </p>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
              disabled={currentPage === 1 || loading}
              className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              <span className="material-symbols-outlined text-base">
                chevron_left
              </span>
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                  currentPage === page
                    ? "bg-primary text-white"
                    : "text-slate-600 hover:bg-slate-50 border border-transparent hover:border-slate-200"
                }`}
              >
                {page}
              </button>
            ))}

            <button
              onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
              disabled={
                currentPage === totalPages || totalPages === 0 || loading
              }
              className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              <span className="material-symbols-outlined text-base">
                chevron_right
              </span>
            </button>
          </div>
        </div>
        )}
      </div>
      <div className="mt-2 px-2">
        <p className="text-[11px] text-slate-500 font-medium italic">
          * Accounts are permanently purged after the 30-day grace period.
        </p>
      </div>
    </MotionPanel>
  );
}
