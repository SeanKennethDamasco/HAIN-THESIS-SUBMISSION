import { isAccountSanctionResolution, verifyReportSanctionResponse } from "./reportDecision";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import UserReportDetailView, {
  formatUserDateTime,
  getUserDisplayName,
  getUserInitials,
  getUserReasonStyle,
  userResolutionLabels,
  type UserReport,
  type UserReportDetailResponse,
  type UserResolution,
} from "./UserReportDetailView";
import {
  ReportActionButton,
  ReportBadge,
  ReportConfirmationModal,
  ReportPagination,
  ReportTableSkeleton,
  ReportTableShell,
  ReportToast,
  reportCellClass,
  reportHeaderCellClass,
  reportRowClass,
  type ActionVariant,
} from "./ReportTableUI";
import {
  ReportRefreshNotice,
  useReportRefreshNotice,
} from "./ReportRefreshNotice";

const ITEMS_PER_PAGE = 7;

interface PendingConfirmation {
  title: string;
  message: string;
  confirmText: string;
  variant: ActionVariant;
  requireReason?: boolean;
  requireDuration?: boolean;
  onConfirm: (decision?: { reason?: string; durationDays?: number }) => void;
}

const UserReports = ({
  initialReportId,
  navigationKey = 0,
}: {
  initialReportId?: string;
  navigationKey?: number;
}) => {
  const { token } = useAuth();
  const openedInitialReportId = useRef<string | undefined>(undefined);
  const [reports, setReports] = useState<UserReport[]>([]);
  const [totalReports, setTotalReports] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const resolvePending = useRef(false);
  const [submittingReportId, setSubmittingReportId] = useState<string | null>(null);
  const [selectedReport, setSelectedReport] = useState<UserReport | null>(null);
  const [detail, setDetail] = useState<UserReportDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending");
  const [search, setSearch] = useState("");
  const [isStartingReview, setIsStartingReview] = useState(false);

  const fetchReports = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError("");
      const params = new URLSearchParams({ report_type: "user", page: String(currentPage), limit: String(ITEMS_PER_PAGE) });
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports?${params}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) throw new Error("Failed to fetch user reports");

      const data: { reports?: UserReport[]; pagination?: { total?: number } } = await response.json();
      const pageReports = Array.isArray(data.reports) ? data.reports : [];
      if (!pageReports.length && currentPage > 1) { setCurrentPage((page) => Math.max(1, page - 1)); return; }
      setReports(pageReports);
      setTotalReports(Number(data.pagination?.total ?? pageReports.length));
    } catch (err) {
      console.error("User reports fetch failed:", err);
      setError("Unable to load user reports.");
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter, search, currentPage]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const handleStartReview = async () => {
    if (!token || !selectedReport) return;
    setIsStartingReview(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports/${selectedReport.report_id}/review`,
        { method: "PATCH", headers: { Authorization: `Bearer ${token}` } },
      );
      if (!response.ok) throw new Error("Unable to start report review. Please retry.");
      setDetail((prev) =>
        prev ? { ...prev, report: { ...prev.report, status: "under_review" } } : prev,
      );
      setReports((prev) =>
        prev.map((r) =>
          r.report_id === selectedReport.report_id ? { ...r, status: "under_review" } : r,
        ),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to start report review. Please retry.");
    } finally {
      setIsStartingReview(false);
    }
  };

  const reportRefresh = useReportRefreshNotice<UserReport>({
    token,
    reportType: "user",
    reports,
    enabled: !loading && !error && !selectedReport,
    onRefresh: fetchReports,
  });

  const openDetail = useCallback(async (report: UserReport) => {
    if (!token) return;

    setSelectedReport(report);
    setDetail(null);
    setDetailError("");
    setActionError("");
    setActionSuccess("");
    setDetailLoading(true);

    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports/${report.report_id}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) throw new Error("Failed to fetch user report details");

      const data: UserReportDetailResponse = await response.json();
      setDetail(data);
    } catch (err) {
      console.error("User report detail fetch failed:", err);
      setDetailError("Unable to load this user report.");
    } finally {
      setDetailLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (
      !initialReportId ||
      !token ||
      openedInitialReportId.current === `${navigationKey}:${initialReportId}`
    ) {
      return;
    }

    openedInitialReportId.current = `${navigationKey}:${initialReportId}`;
    const report =
      reports.find((item) => item.report_id === initialReportId) ??
      ({ report_id: initialReportId } as UserReport);
    openDetail(report);
  }, [initialReportId, navigationKey, openDetail, reports, token]);

  const closeDetail = () => {
    if (submittingReportId) return;
    setSelectedReport(null);
    setDetail(null);
    setDetailError("");
    setActionError("");
  };

  const handleResolve = async (report: UserReport, resolution: UserResolution) => {
    if (!token || submittingReportId) return;

    const label = userResolutionLabels[resolution];
    setPendingConfirmation({
      title: isAccountSanctionResolution(resolution) ? label : `${label} Report`,
      confirmText: label,
      variant:
        resolution === "warning_issued"
          ? "warn"
          : resolution === "restrict_profile"
            ? "remove"
            : resolution === "dismissed"
              ? "neutral"
              : "danger",
      requireReason: true,
      requireDuration: resolution === "restrict_profile",
      message: resolution === "restrict_profile"
        ? "This suspends access to the entire account for the selected duration. Enter the case reason below."
        : resolution === "ban_user"
          ? "This bans access to the entire account until an administrator unbans it. Enter the case reason below."
          : `Apply "${label}" to this user report? Enter the case reason below.`,
      onConfirm: (decision) => { if (decision?.reason) void executeResolve(report, resolution, label, decision.reason, decision.durationDays); },
    });
  };

  const executeResolve = async (
    report: UserReport,
    resolution: UserResolution,
    label: string,
    reason: string,
    durationDays?: number,
  ) => {
    if (!token || submittingReportId || resolvePending.current) return;
    resolvePending.current = true;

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
            resolution_notes: reason,
            ...(isAccountSanctionResolution(resolution) ? { sanction_scope: "account" } : {}),
            ...(durationDays ? { durationDays } : {}),
          }),
        },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "Failed to resolve user report");
      }

      verifyReportSanctionResponse(resolution, await response.json());

      setSelectedReport(null);
      setDetail(null);
      setDetailError("");
      setActionError("");
      setPendingConfirmation(null);
      await fetchReports();
      setActionSuccess(`${label} completed. The user notification was recorded.`);
    } catch (err) {
      console.error("User report action failed:", err);
      setActionError(err instanceof Error ? err.message : "Unable to save this admin action. Please try again.");
    } finally {
      resolvePending.current = false;
      setSubmittingReportId(null);
    }
  };

  const handleUndoResolution = async (report: UserReport) => {
    if (!token || submittingReportId) return;

    setPendingConfirmation({
      title: "Undo Action",
      message: "Undo the admin action for this user report and return it for review?",
      confirmText: "Undo Action",
      variant: "neutral",
      onConfirm: () => executeUndoResolution(report),
    });
  };

  const executeUndoResolution = async (report: UserReport) => {
    if (!token || submittingReportId) return;

    try {
      setSubmittingReportId(report.report_id);
      setActionError("");
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports/${report.report_id}/undo-resolution`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "Failed to undo user report action");
      }

      setSelectedReport(null);
      setDetail(null);
      setDetailError("");
      setActionError("");
      setPendingConfirmation(null);
      await fetchReports();
      setActionSuccess("Admin action undone. The report was returned for review.");
    } catch (err) {
      console.error("User report undo failed:", err);
      setActionError(err instanceof Error ? err.message : "Unable to undo this admin action. Please try again.");
    } finally {
      setSubmittingReportId(null);
    }
  };

  if (selectedReport) {
    return (
      <>
        <UserReportDetailView
          detail={detail}
          error={detailError}
          isLoading={detailLoading}
          isSubmitting={Boolean(submittingReportId)}
          actionError={actionError}
          onBack={closeDetail}
          onResolve={(resolution) => handleResolve(selectedReport, resolution)}
          onUndoResolution={() => handleUndoResolution(selectedReport)}
          onStartReview={handleStartReview}
          isStartingReview={isStartingReview}
        />
        <ReportConfirmationModal
          isOpen={Boolean(pendingConfirmation)}
          title={pendingConfirmation?.title ?? ""}
          message={pendingConfirmation?.message ?? ""}
          confirmText={pendingConfirmation?.confirmText ?? "Confirm"}
          variant={pendingConfirmation?.variant}
          isSubmitting={Boolean(submittingReportId)}
          onCancel={() => setPendingConfirmation(null)}
          requireReason={pendingConfirmation?.requireReason}
          requireDuration={pendingConfirmation?.requireDuration}
          error={actionError}
          onConfirm={(decision) => pendingConfirmation?.onConfirm(decision)}
        />
      </>
    );
  }

  const totalPages = Math.max(1, Math.ceil(totalReports / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = reports;

  if (loading) return <ReportTableSkeleton withThumbnail={false} firstColumnAvatar />;

  if (error) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 py-20 text-center">
        <p className="text-sm font-semibold text-slate-700">{error}</p>
        <button type="button" onClick={fetchReports} className="mt-3 rounded-md bg-primary px-4 py-2 text-xs font-bold text-white">Retry</button>
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {["pending", "under_review", "resolved", "dismissed"].map((s) => (
          <button key={s} onClick={() => { setStatusFilter(s); setCurrentPage(1); }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${statusFilter === s ? "bg-primary text-white" : "border border-slate-200 bg-white text-slate-600 hover:border-primary/50 hover:bg-[#E1ECE7] hover:text-primary"}`}>
            {s.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}
          </button>
        ))}
        <input type="text" placeholder="Search reports..." value={search}
          onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
          className="ml-auto rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 placeholder-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
      </div>

      {actionError && (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {actionError}
        </div>
      )}

      <ReportToast message={actionSuccess} onClose={() => setActionSuccess("")} />

      {reportRefresh.hasNewReports && (
        <ReportRefreshNotice
          count={reportRefresh.newReportCount}
          isChecking={reportRefresh.isChecking}
          onRefresh={reportRefresh.refreshNow}
        />
      )}

      <ReportTableShell
        footer={
          <ReportPagination
            currentPage={safePage}
            totalPages={totalPages}
            visibleCount={paginated.length}
            totalCount={totalReports}
            onPageChange={setCurrentPage}
          />
        }
      >
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200">
            <th className={`${reportHeaderCellClass} w-[24%]`}>Reported By</th>
            <th className={`${reportHeaderCellClass} w-[30%]`}>Reported User</th>
            <th className={`${reportHeaderCellClass} w-[16%]`}>Reason</th>
            <th className={`${reportHeaderCellClass} w-[20%]`}>Timestamp</th>
            <th className={`${reportHeaderCellClass} w-[10%] text-right`}>Actions</th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100">
          {paginated.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-6 py-16 text-center text-gray-400 text-sm">
                No pending user reports.
              </td>
            </tr>
          ) : (
            paginated.map((report) => {
              const reporterName = getUserDisplayName(report.reporter);
              const targetName = getUserDisplayName(report.target || report.target_owner);
              const isSubmitting = submittingReportId === report.report_id;

              return (
                <tr key={report.report_id} className={reportRowClass}>
                  <td className={reportCellClass}>
                    <div className="flex items-center gap-3">
                      {report.reporter?.profile_image_url ? (
                        <img
                          src={report.reporter.profile_image_url}
                          alt={reporterName}
                          className="w-8 h-8 rounded-full object-cover border border-slate-200 flex-shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500">
                          {getUserInitials(reporterName)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-700 truncate">
                          {reporterName}
                        </p>
                        <p className="text-xs text-slate-400 truncate">
                          {report.reporter?.email || "No email listed"}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className={reportCellClass}>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-700 truncate">
                        {targetName}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {report.target?.email || report.target_owner?.email || "No email listed"}
                      </p>
                    </div>
                  </td>

                  <td className={reportCellClass}>
                    <ReportBadge style={getUserReasonStyle(report.reason_category)}>
                      {report.reason_category}
                    </ReportBadge>
                  </td>

                  <td className={`${reportCellClass} text-sm text-slate-500 whitespace-nowrap`}>
                    {formatUserDateTime(report.created_at)}
                  </td>

                  <td className={reportCellClass}>
                    <div className="flex justify-end">
                      <ReportActionButton
                        disabled={isSubmitting}
                        onClick={() => openDetail(report)}
                        variant="neutral"
                      >
                        View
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

export default UserReports;
