import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  ReportActionButton,
  ReportBadge,
  ReportPagination,
  ReportTableShell,
  reportCellClass,
  reportHeaderCellClass,
  reportRowClass,
} from "./ReportTableUI";

interface ReportUser {
  display_name: string | null;
  email: string | null;
  profile_image_url: string | null;
}

interface ReportTarget {
  id: string;
  title: string | null;
  description: string | null;
  image_url: string | null;
  post_type: string | null;
  status: string | null;
  created_at: string | null;
}

interface PostReport {
  report_id: string;
  reason_category: string;
  reason_text: string | null;
  created_at: string;
  reporter: ReportUser | null;
  target_owner: ReportUser | null;
  target: ReportTarget | null;
}

type PostResolution =
  | "warning_issued"
  | "content_removed"
  | "temporary_suspend_posting"
  | "permanent_ban_posting";

const reasonStyles: Record<string, CSSProperties> = {
  harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  copyright: { backgroundColor: "#f1f5f9", color: "#475569" },
  misinformation: { backgroundColor: "#fef9c3", color: "#854d0e" },
  offensive: { backgroundColor: "#f3e8ff", color: "#7e22ce" },
  default: { backgroundColor: "#e2e8f0", color: "#475569" },
};

const resolutionLabels: Record<PostResolution, string> = {
  warning_issued: "Warn",
  content_removed: "Remove Content",
  temporary_suspend_posting: "Temp. Suspend",
  permanent_ban_posting: "Perm. Ban",
};

const ITEMS_PER_PAGE = 7;

const getDisplayName = (user: ReportUser | null | undefined) =>
  user?.display_name || user?.email || "Unknown user";

const getInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const getReasonStyle = (reason: string) =>
  reasonStyles[reason.trim().toLowerCase()] || reasonStyles.default;

const PostReports = () => {
  const { token } = useAuth();
  const [reports, setReports] = useState<PostReport[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [submittingReportId, setSubmittingReportId] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");
      const params = new URLSearchParams({
        report_type: "post",
        status: "pending",
      });
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports?${params}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) throw new Error("Failed to fetch post reports");

      const data: { reports?: PostReport[] } = await response.json();
      setReports(Array.isArray(data.reports) ? data.reports : []);
    } catch (err) {
      console.error("Post reports fetch failed:", err);
      setError("Unable to load post reports.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    setCurrentPage(1);
  }, [reports.length]);

  const handleResolve = async (report: PostReport, resolution: PostResolution) => {
    if (!token || submittingReportId) return;

    try {
      setSubmittingReportId(report.report_id);
      setActionError("");
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports/${report.report_id}/resolve`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            resolution,
            resolution_notes: `${resolutionLabels[resolution]} from admin post reports queue.`,
          }),
        },
      );

      if (!response.ok) throw new Error("Failed to resolve post report");

      setReports((prev) =>
        prev.filter((item) => item.report_id !== report.report_id),
      );
    } catch (err) {
      console.error("Post report action failed:", err);
      setActionError("Unable to save this admin action. Please try again.");
    } finally {
      setSubmittingReportId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(reports.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = reports.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE,
  );

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 py-20 text-center text-sm font-medium text-slate-500">
        Loading post reports...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 py-20 text-center">
        <p className="text-sm font-semibold text-slate-700">{error}</p>
        <button
          type="button"
          onClick={fetchReports}
          className="mt-3 rounded-md bg-primary px-4 py-2 text-xs font-bold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <>
      {actionError && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {actionError}
        </div>
      )}

      <ReportTableShell
        footer={
          <ReportPagination
            currentPage={safePage}
            totalPages={totalPages}
            visibleCount={paginated.length}
            totalCount={reports.length}
            onPageChange={setCurrentPage}
          />
        }
      >
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200">
            <th className={`${reportHeaderCellClass} w-[20%]`}>Author</th>
            <th className={`${reportHeaderCellClass} w-[30%]`}>Reported Post</th>
            <th className={`${reportHeaderCellClass} w-[15%]`}>Reason</th>
            <th className={`${reportHeaderCellClass} w-[15%]`}>Timestamp</th>
            <th className={`${reportHeaderCellClass} w-[20%] text-right`}>Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {paginated.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-6 py-16 text-center text-sm text-slate-400">
                No pending post reports.
              </td>
            </tr>
          ) : (
            paginated.map((report) => {
              const authorName = getDisplayName(report.target_owner);
              const isSubmitting = submittingReportId === report.report_id;
              const title = report.target?.title || "Deleted or unavailable post";
              const subtitle =
                report.target?.description ||
                (report.target?.post_type
                  ? `${report.target.post_type} post`
                  : `Reported by ${getDisplayName(report.reporter)}`);

              return (
                <tr key={report.report_id} className={reportRowClass}>
                  <td className={reportCellClass}>
                    <div className="flex items-center gap-3">
                      {report.target_owner?.profile_image_url ? (
                        <img
                          src={report.target_owner.profile_image_url}
                          alt={authorName}
                          className="w-8 h-8 rounded-full border border-slate-200 object-cover flex-shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500">
                          {getInitials(authorName)}
                        </div>
                      )}
                      <span className="text-sm font-semibold text-slate-700 truncate">
                        {authorName}
                      </span>
                    </div>
                  </td>

                  <td className={reportCellClass}>
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-md bg-slate-100 flex-shrink-0 overflow-hidden border border-slate-200">
                        {report.target?.image_url ? (
                          <img
                            src={report.target.image_url}
                            alt={title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-400">
                            <span className="material-symbols-outlined text-xl">article</span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{title}</p>
                        <p className="text-xs text-slate-500 truncate">{subtitle}</p>
                      </div>
                    </div>
                  </td>

                  <td className={reportCellClass}>
                    <ReportBadge style={getReasonStyle(report.reason_category)}>
                      {report.reason_category}
                    </ReportBadge>
                  </td>

                  <td className={`${reportCellClass} text-sm text-slate-500 whitespace-nowrap`}>
                    {formatDateTime(report.created_at)}
                  </td>

                  <td className={reportCellClass}>
                    <div className="flex justify-end gap-2 flex-nowrap">
                      <ReportActionButton
                        disabled={isSubmitting}
                        onClick={() => handleResolve(report, "warning_issued")}
                        variant="warn"
                      >
                        Warn
                      </ReportActionButton>
                      <ReportActionButton
                        disabled={isSubmitting}
                        onClick={() => handleResolve(report, "content_removed")}
                        variant="remove"
                      >
                        Remove Content
                      </ReportActionButton>
                      <ReportActionButton
                        disabled={isSubmitting}
                        onClick={() => handleResolve(report, "temporary_suspend_posting")}
                        variant="danger"
                      >
                        Temp. Suspend
                      </ReportActionButton>
                      <ReportActionButton
                        disabled={isSubmitting}
                        onClick={() => handleResolve(report, "permanent_ban_posting")}
                        variant="danger"
                      >
                        Perm. Ban
                      </ReportActionButton>
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </ReportTableShell>
    </>
  );
};

export default PostReports;
