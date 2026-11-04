import { useState, type CSSProperties } from "react";
import {
  ActionHistory,
  type ReportAction,
  ReportActionsMenu,
  ReportBadge,
  ReportDetailSkeleton,
  ReportStatusBadge,
  reportDetailSectionTitleClass,
  reportDetailTitleClass,
  startReviewButtonClass,
} from "./ReportTableUI";
import { canUndoReportResolution } from "./reportDecision";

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
  author?: ReportUser | null;
  comment_text?: string | null;
  caption?: string | null;
  image_url?: string | null;
  imageUrl?: string | null;
  media_url?: string | null;
  mediaUrl?: string | null;
  attachment_url?: string | null;
  attachmentUrl?: string | null;
  content?: string | null;
  text?: string | null;
  body?: string | null;
  status?: string | null;
  post_id?: string | null;
  recipe_id?: string | null;
  user_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  replies?: CommentTarget[] | null;
  thread?: CommentTarget[] | null;
  [key: string]: unknown;
}

export interface CommentReport {
  report_id: string;
  target_subtype: CommentTargetSubtype | null;
  reason_category: string;
  reason_text: string | null;
  resolution?: string | null;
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

const getStringField = (source: unknown, keys: string[]) => {
  if (!source || typeof source !== "object") return "";
  const record = source as Record<string, unknown>;

  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  return "";
};

const getCommentTextValue = (target: CommentTarget | null | undefined) =>
  getStringField(target, [
    "comment_text",
    "caption",
    "image_caption",
    "imageCaption",
    "media_caption",
    "mediaCaption",
    "content",
    "text",
    "body",
    "message",
  ]);

export const getCommentText = (target: CommentTarget | null | undefined) =>
  getCommentTextValue(target) || "No comment text available.";

const imageFieldKeys = [
  "image_url",
  "imageUrl",
  "comment_image_url",
  "commentImageUrl",
  "photo_url",
  "photoUrl",
  "media_url",
  "mediaUrl",
  "attachment_url",
  "attachmentUrl",
  "file_url",
  "fileUrl",
  "url",
  "src",
];

const imageContainerKeys = [
  "image",
  "images",
  "image_urls",
  "imageUrls",
  "photo",
  "photos",
  "media",
  "media_urls",
  "mediaUrls",
  "attachment",
  "attachments",
];

const isImageLikeUrl = (value: string) =>
  /^https?:\/\//i.test(value) ||
  value.startsWith("data:image/") ||
  /\.(avif|gif|jpe?g|png|webp)(\?|#|$)/i.test(value);

const getImageUrlFromValue = (value: unknown, depth = 0): string => {
  if (depth > 3 || value === null || value === undefined) return "";

  if (typeof value === "string") {
    const trimmed = value.trim();
    return isImageLikeUrl(trimmed) ? trimmed : "";
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const url = getImageUrlFromValue(item, depth + 1);
      if (url) return url;
    }
    return "";
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const directUrl = getStringField(record, imageFieldKeys);
    if (directUrl && isImageLikeUrl(directUrl)) return directUrl;

    for (const key of imageContainerKeys) {
      const url = getImageUrlFromValue(record[key], depth + 1);
      if (url) return url;
    }
  }

  return "";
};

const getCommentImageUrl = (comment: CommentTarget | null | undefined) => {
  if (!comment) return "";
  const directUrl = getStringField(comment, imageFieldKeys);
  if (directUrl && isImageLikeUrl(directUrl)) return directUrl;

  for (const key of imageContainerKeys) {
    const url = getImageUrlFromValue(comment[key]);
    if (url) return url;
  }

  return "";
};

const formatScalar = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") return JSON.stringify(value);
  return "";
};

const getCommentId = (comment: CommentTarget | null | undefined) =>
  comment?.id || comment?.comment_id || "";

const getCommentAuthor = (
  comment: CommentTarget,
  fallback: ReportUser | null | undefined,
) => comment.author || fallback || null;

const CommentAvatar = ({
  user,
  sizeClassName = "h-12 w-12",
}: {
  user: ReportUser | null | undefined;
  sizeClassName?: string;
}) => {
  const name = getCommentDisplayName(user);
  const [imageFailed, setImageFailed] = useState(false);

  if (user?.profile_image_url && !imageFailed) {
    return (
      <img
        src={user.profile_image_url}
        alt={name}
        onError={() => setImageFailed(true)}
        className={`${sizeClassName} shrink-0 rounded-full object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClassName} flex shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-500`}
    >
      {getCommentInitials(name)}
    </div>
  );
};

const CommentBubble = ({
  comment,
  fallbackAuthor,
  highlighted = false,
  nested = false,
}: {
  comment: CommentTarget;
  fallbackAuthor: ReportUser | null | undefined;
  highlighted?: boolean;
  nested?: boolean;
}) => {
  const author = getCommentAuthor(comment, fallbackAuthor);
  const name = getCommentDisplayName(author);
  const commentText = getCommentTextValue(comment);
  const imageUrl = getCommentImageUrl(comment);
  const [attachmentFailed, setAttachmentFailed] = useState(false);

  return (
    <div
      className={`flex gap-4 ${nested ? "ml-12 border-l border-slate-200 pl-6" : ""}`}
    >
      <CommentAvatar
        user={author}
        sizeClassName={nested ? "h-10 w-10" : "h-12 w-12"}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-4">
          <p className="truncate text-base font-bold text-slate-900">{name}</p>
          {highlighted && (
            <span className="shrink-0 rounded-full bg-red-100 px-2.5 py-1 text-[11px] font-black uppercase text-red-700">
              Reported
            </span>
          )}
        </div>
        {imageUrl && !attachmentFailed && (
          <div
            className={`mt-2 w-fit max-w-full overflow-hidden rounded-2xl border ${
              highlighted
                ? "border-red-200 bg-red-50 shadow-sm"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <img
              src={imageUrl}
              alt={highlighted ? "Reported comment attachment" : "Comment attachment"}
              onError={() => setAttachmentFailed(true)}
              className="max-h-80 w-full max-w-md object-cover"
            />
          </div>
        )}
        {(commentText || !imageUrl || attachmentFailed) && (
          <div
            className={`mt-2 inline-block max-w-full rounded-2xl px-4 py-3 text-sm leading-6 ${
              highlighted
                ? "border border-red-200 bg-red-50 text-red-900 shadow-sm"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            {commentText || "No comment text available."}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-400">
          <span>{formatCommentDateTime(comment.created_at)}</span>
          <span>Reply</span>
        </div>
      </div>
    </div>
  );
};

const DetailTable = ({
  rows,
}: {
  rows: Array<[string, unknown]>;
}) => (
  <div className="overflow-hidden rounded-lg border border-slate-200">
    <table className="w-full text-left text-sm">
      <tbody className="divide-y divide-slate-100">
        {rows.map(([label, value]) => (
          <tr key={label} className="align-top">
            <th className="w-48 bg-slate-50 px-4 py-3 text-xs font-black uppercase tracking-wide text-slate-500">
              {label}
            </th>
            <td className="break-words px-4 py-3 font-semibold text-slate-700">
              {value === null || value === undefined || value === ""
                ? "N/A"
                : formatScalar(value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

interface CommentReportDetailViewProps {
  detail: CommentReportDetailResponse | null;
  error: string;
  isLoading: boolean;
  isSubmitting: boolean;
  actionError: string;
  onBack: () => void;
  onResolve: (resolution: CommentResolution) => void;
  onUndoResolution: () => void;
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
  onUndoResolution,
  onStartReview,
  isStartingReview,
}: CommentReportDetailViewProps) => {
  const report = detail?.report;
  const target = detail?.target;
  const commentText = getCommentText(target);
  const targetType = report?.target_subtype || target?.target_kind || "comment";
  const targetId = getCommentId(target);
  const rawThread = target
    ? [
        ...(Array.isArray(target.thread) ? target.thread : []),
        ...(Array.isArray(target.replies) ? target.replies : []),
      ]
    : [];
  const threadComments = target
    ? [
        target,
        ...rawThread.filter((comment) => getCommentId(comment) !== targetId),
      ]
    : [];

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
          <h3 className={reportDetailTitleClass}>Comment Report Details</h3>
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
              className={startReviewButtonClass}
            >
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
          <div className="flex flex-col gap-6">
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h4 className={reportDetailSectionTitleClass}>
                      Comment Section
                    </h4>
                    <p className="mt-1 text-sm text-slate-400">
                      {String(targetType).replace("_", " ")}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-400">
                    {Math.max(threadComments.length, 1)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-8 px-5 py-6">
                {threadComments.length > 0 ? (
                  threadComments.map((comment, index) => (
                    <CommentBubble
                      key={getCommentId(comment) || `${report.report_id}-${index}`}
                      comment={comment}
                      fallbackAuthor={report.target_owner}
                      highlighted={
                        getCommentId(comment) === targetId ||
                        getCommentText(comment) === commentText
                      }
                      nested={index > 0}
                    />
                  ))
                ) : (
                  <CommentBubble
                    comment={target}
                    fallbackAuthor={report.target_owner}
                    highlighted
                  />
                )}

                {threadComments.length <= 1 && (
                  <p className="ml-16 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-400">
                    No replies were returned for this report yet.
                  </p>
                )}
              </div>
            </section>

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

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h4 className={reportDetailSectionTitleClass}>Report Details</h4>
                <ReportBadge style={getCommentReasonStyle(report.reason_category)}>
                  {report.reason_category}
                </ReportBadge>
              </div>

              <DetailTable
                rows={[
                  ["Report ID", report.report_id],
                  ["Status", report.status],
                  ["Reason", report.reason_category],
                  ["Reported At", formatCommentDateTime(report.created_at)],
                  ["Target Type", report.target_subtype],
                  ["Comment Status", target.status],
                  ["Post ID", target.post_id],
                  ["Recipe ID", target.recipe_id],
                  ["Commented At", formatCommentDateTime(target.created_at)],
                  ["Updated At", formatCommentDateTime(target.updated_at)],
                  ["Comment Author", getCommentDisplayName(report.target_owner)],
                  ["Author Email", report.target_owner?.email],
                  ["Reporter", getCommentDisplayName(report.reporter)],
                  ["Reporter Email", report.reporter?.email],
                ]}
              />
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
        {report?.status === "resolved" || report?.status === "dismissed" ? (
          <>
            <p className="mr-auto text-sm text-slate-400 italic">
              {report.status === "dismissed" ? "This report was dismissed." : "This report has already been resolved."}
              {report.status === "resolved" && !canUndoReportResolution(report.resolution) ? " Account restrictions can only be lifted from User Management." : ""}
            </p>
            {report.status === "resolved" && canUndoReportResolution(report.resolution) && <ReportActionsMenu
              disabled={!detail || isSubmitting}
              items={[{ label: "Undo Action", onClick: onUndoResolution, variant: "neutral" }]}
            />}
          </>
        ) : (
          <ReportActionsMenu
            disabled={!detail || isSubmitting}
            items={[
              { label: "Warn", onClick: () => onResolve("warning_issued"), variant: "warn" },
              { label: "Remove Comment", onClick: () => onResolve("remove_comment"), variant: "remove" },
              { label: "Ban Commenting", onClick: () => onResolve("ban_user_from_commenting"), variant: "danger" },
              { label: "Dismiss", onClick: () => onResolve("dismissed"), variant: "neutral" },
            ]}
          />
        )}
      </div>
    </section>
  );
};

export default CommentReportDetailView;
