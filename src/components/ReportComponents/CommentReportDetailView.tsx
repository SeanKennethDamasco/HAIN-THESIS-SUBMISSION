import { useState, type CSSProperties } from "react";
import {
  ActionHistory,
  type ReportAction,
  ReportActionButton,
  ReportBadge,
  ReportDetailSkeleton,
  ReportStatusBadge,
} from "./ReportTableUI";

export interface ReportUser {
  display_name: string | null;
  email: string | null;
  profile_image_url: string | null;
}

export type CommentTargetSubtype = "post_comment" | "recipe_comment";

export interface CommentTarget {
  id?: string;
  comment_id?: string;
  target_kind?: CommentTargetSubtype;
  comment_text?: string | null;
  content?: string | null;
  text?: string | null;
  body?: string | null;
  status?: string | null;
  post_id?: string | null;
  recipe_id?: string | null;
  user_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
}

export interface CommentReport {
  report_id: string;
  target_subtype: CommentTargetSubtype | null;
  reason_category: string;
  reason_text: string | null;
  status?: string;
  created_at: string;
  reporter: ReportUser | null;
  target_owner: ReportUser | null;
  target: CommentTarget | null;
}

export interface CommentReportDetailResponse {
  report: CommentReport;
  target: CommentTarget | null;
  actions?: ReportAction[];
}

export type CommentResolution =
  | "warning_issued"
  | "remove_comment"
  | "ban_user_from_commenting"
  | "dismissed";

export const commentResolutionLabels: Record<CommentResolution, string> = {
  warning_issued: "Warn",
  remove_comment: "Remove Comment",
  ban_user_from_commenting: "Ban Commenting",
  dismissed: "Dismiss",
};

const reasonStyles: Record<string, CSSProperties> = {
  harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  inappropriate: { backgroundColor: "#f1f5f9", color: "#475569" },
  copyright: { backgroundColor: "#eff6ff", color: "#1d4ed8" },
  default: { backgroundColor: "#e2e8f0", color: "#475569" },
};

export const getCommentReasonStyle = (reason: string) =>
  reasonStyles[reason.trim().toLowerCase()] || reasonStyles.default;

export const getCommentDisplayName = (user: ReportUser | null | undefined) =>
  user?.display_name || user?.email || "Unknown user";

export const getCommentInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";

export const formatCommentDateTime = (value?: string | null) => {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

export const getCommentText = (target: CommentTarget | null | undefined) =>
  target?.comment_text ||
  target?.content ||
  target?.text ||
  target?.body ||
  "No comment text available.";

const formatScalar = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") return JSON.stringify(value);
  return "";
};

const DetailField = ({ label, value }: { label: string; value: unknown }) => (
  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
      {label}
    </p>
    <p className="mt-1 break-words text-sm font-semibold text-slate-700">
      {value === null || value === undefined || value === "" ? "N/A" : formatScalar(value)}
    </p>
  </div>
);

const UserSummary = ({
  label,
  user,
}: {
  label: string;
  user: ReportUser | null | undefined;
}) => {
  const name = getCommentDisplayName(user);
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <div className="mt-3 flex items-center gap-3">
        {user?.profile_image_url && !imageFailed ? (
          <img
            src={user.profile_image_url}
            alt={name}
            onError={() => setImageFailed(true)}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-500">
            {getCommentInitials(name)}
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{name}</p>
          <p className="truncate text-xs text-slate-500">{user?.email}</p>
        </div>
      </div>
    </div>
  );
};

interface CommentReportDetailViewProps {
  detail: CommentReportDetailResponse | null;
  error: string;
  isLoading: boolean;
  isSubmitting: boolean;
  actionError: string;
  onBack: () => void;
  onResolve: (resolution: CommentResolution) => void;
  onStartReview?: () => void;
  isStartingReview?: boolean;
}

const CommentReportDetailView = ({
  detail,
  error,
  isLoading,
  isSubmitting,
  actionError,
  onBack,
  onResolve,
  onStartReview,
  isStartingReview,
}: CommentReportDetailViewProps) => {
  const report = detail?.report;
  const target = detail?.target;
  const commentText = getCommentText(target);
  const targetType = report?.target_subtype || target?.target_kind || "comment";

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            disabled={isSubmitting}
            className="mb-3 inline-flex items-center gap-2 rounded-md px-0 text-sm font-semibold text-slate-500 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-lg">arrow_back</span>
            Back to comment reports
          </button>
          <h3 className="text-xl font-bold text-primary">Comment Report Details</h3>
          <p className="text-sm text-slate-500">
            Review the reported comment before choosing an admin action.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <ReportStatusBadge status={report?.status} />
          {report?.status === "pending" && onStartReview && (
            <button
              type="button"
              onClick={onStartReview}
              disabled={isStartingReview || isSubmitting}
              className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50"
            >
              <span className="material-icons text-sm">rate_review</span>
              {isStartingReview ? "Starting..." : "Start Review"}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mx-6 mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {actionError}
        </div>
      )}

      <div className="p-6">
        {isLoading ? (
          <ReportDetailSkeleton />
        ) : error ? (
          <div className="py-20 text-center text-sm font-semibold text-red-600">
            {error}
          </div>
        ) : report && target ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "1.5rem",
            }}
          >
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-primary px-2.5 py-1 text-xs font-bold uppercase text-white">
                  Comment Details
                </span>
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase text-slate-600">
                  {String(targetType).replace("_", " ")}
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                  marginTop: "1rem",
                }}
              >
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Comment Content
                  </p>
                  <p className="mt-3 break-words text-base font-semibold leading-7 text-slate-800">
                    {commentText}
                  </p>
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  }}
                >
                  <DetailField label="Status" value={target.status} />
                  <DetailField label="Post ID" value={target.post_id} />
                  <DetailField label="Recipe ID" value={target.recipe_id} />
                  <DetailField label="Commented At" value={formatCommentDateTime(target.created_at)} />
                  <DetailField label="Updated At" value={formatCommentDateTime(target.updated_at)} />
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className="text-base font-bold text-primary">Report Details</h4>
                  <ReportBadge style={getCommentReasonStyle(report.reason_category)}>
                    {report.reason_category}
                  </ReportBadge>
                </div>
                <p className="text-sm text-slate-500">
                  Reporter, comment author, and timeline for this reported comment.
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                  marginTop: "1rem",
                }}
              >
                {report.reason_text && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="text-xs font-bold uppercase text-amber-700">
                      Report Note
                    </p>
                    <p className="mt-1 break-words text-sm text-amber-800">
                      {report.reason_text}
                    </p>
                  </div>
                )}

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  }}
                >
                  <UserSummary label="Comment Author" user={report.target_owner} />
                  <UserSummary label="Reported By" user={report.reporter} />
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  }}
                >
                  <DetailField label="Report Date" value={formatCommentDateTime(report.created_at)} />
                  <DetailField label="Target Type" value={report.target_subtype} />
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="py-20 text-center text-sm text-slate-500">
            No comment details found.
          </div>
        )}
      </div>

      {detail?.actions && detail.actions.length > 0 && (
        <div className="px-6 pb-4">
          <ActionHistory actions={detail.actions} />
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-6 py-4">
        {report?.status === "resolved" ? (
          <p className="text-sm text-slate-400 italic">This report has already been resolved.</p>
        ) : (
          <>
            <ReportActionButton disabled={!detail || isSubmitting} onClick={() => onResolve("warning_issued")} variant="warn">Warn</ReportActionButton>
            <ReportActionButton disabled={!detail || isSubmitting} onClick={() => onResolve("remove_comment")} variant="remove">Remove Comment</ReportActionButton>
            <ReportActionButton disabled={!detail || isSubmitting} onClick={() => onResolve("ban_user_from_commenting")} variant="danger">Ban Commenting</ReportActionButton>
            <ReportActionButton disabled={!detail || isSubmitting} onClick={() => onResolve("dismissed")} variant="neutral">Dismiss</ReportActionButton>
          </>
        )}
      </div>
    </section>
  );
};

export default CommentReportDetailView;
