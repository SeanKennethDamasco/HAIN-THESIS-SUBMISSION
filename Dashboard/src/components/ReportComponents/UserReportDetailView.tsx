import { useState, type CSSProperties } from "react";
import {
  ActionHistory,
  type ReportAction,
  ReportActionsMenu,
  ReportBadge,
  ReportDetailSkeleton,
  ReportStatusBadge,
  reportDetailLabelClass,
  reportDetailSectionTitleClass,
  reportDetailTitleClass,
  startReviewButtonClass,
} from "./ReportTableUI";
import { canUndoReportResolution } from "./reportDecision";

export interface ReportUser {
  user_id?: string | null;
  display_name: string | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email: string | null;
  profile_image_url: string | null;
}

export interface UserTarget {
  id?: string;
  user_id?: string;
  display_name?: string | null;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  profile_image_url?: string | null;
  subscription_tier?: string | null;
  status?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  last_login_at?: string | null;
  deleted_at?: string | null;
}

export interface UserReport {
  report_id: string;
  reason_category: string;
  reason_text: string | null;
  resolution?: string | null;
  status?: string;
  created_at: string;
  reporter: ReportUser | null;
  target_owner: ReportUser | null;
  target: UserTarget | null;
}

export interface UserReportDetailResponse {
  report: UserReport;
  target: UserTarget | null;
  actions?: ReportAction[];
}

export type UserResolution = "warning_issued" | "restrict_profile" | "ban_user" | "dismissed";

export const userResolutionLabels: Record<UserResolution, string> = {
  warning_issued: "Warn",
  restrict_profile: "Suspend Account",
  ban_user: "Ban Account",
  dismissed: "Dismiss",
};

const reasonStyles: Record<string, CSSProperties> = {
  harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  trolling: { backgroundColor: "#f3f4f6", color: "#4b5563" },
  inappropriate: { backgroundColor: "#f3e8ff", color: "#7e22ce" },
  copyright: { backgroundColor: "#eff6ff", color: "#1d4ed8" },
  default: { backgroundColor: "#e2e8f0", color: "#475569" },
};

export const getUserReasonStyle = (reason: string) =>
  reasonStyles[reason.trim().toLowerCase()] || reasonStyles.default;

export const getUserDisplayName = (
  user: ReportUser | UserTarget | null | undefined,
) => {
  const firstLast = [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  return user?.display_name || firstLast || user?.username || user?.email || "Unknown user";
};

export const getUserInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";

export const formatUserDateTime = (value?: string | null) => {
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

const formatScalar = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") return JSON.stringify(value);
  return "";
};

const DetailField = ({ label, value }: { label: string; value: unknown }) => (
  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
    <p className={reportDetailLabelClass}>
      {label}
    </p>
    <p className="mt-1 break-words text-sm font-semibold text-slate-700">
      {value === null || value === undefined || value === "" ? "N/A" : formatScalar(value)}
    </p>
  </div>
);

const UserAvatar = ({
  user,
  size = "large",
}: {
  user: ReportUser | UserTarget | null | undefined;
  size?: "small" | "large";
}) => {
  const name = getUserDisplayName(user);
  const [imageFailed, setImageFailed] = useState(false);
  const className =
    size === "large"
      ? "h-24 w-24 text-2xl"
      : "h-10 w-10 text-sm";

  if (user?.profile_image_url && !imageFailed) {
    return (
      <img
        src={user.profile_image_url}
        alt={name}
        onError={() => setImageFailed(true)}
        className={`${className} shrink-0 rounded-full border border-slate-200 object-cover`}
      />
    );
  }

  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 font-bold text-slate-500`}
    >
      {getUserInitials(name)}
    </div>
  );
};

const UserSummary = ({
  label,
  user,
}: {
  label: string;
  user: ReportUser | UserTarget | null | undefined;
}) => {
  const name = getUserDisplayName(user);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className={reportDetailLabelClass}>
        {label}
      </p>
      <div className="mt-3 flex items-center gap-3">
        <UserAvatar user={user} size="small" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{name}</p>
          <p className="truncate text-xs text-slate-500">{user?.email}</p>
        </div>
      </div>
    </div>
  );
};

interface UserReportDetailViewProps {
  detail: UserReportDetailResponse | null;
  error: string;
  isLoading: boolean;
  onStartReview?: () => void;
  isStartingReview?: boolean;
  isSubmitting: boolean;
  actionError: string;
  onBack: () => void;
  onResolve: (resolution: UserResolution) => void;
  onUndoResolution: () => void;
}

const UserReportDetailView = ({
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
}: UserReportDetailViewProps) => {
  const report = detail?.report;
  const target = detail?.target;
  const targetName = getUserDisplayName(target);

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
            Back to user reports
          </button>
          <h3 className={reportDetailTitleClass}>User Report Details</h3>
          <p className="text-sm text-slate-500">
            Review the reported user before choosing an admin action.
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
          <div className="space-y-6">
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div
                style={{
                  alignItems: "stretch",
                  display: "flex",
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: "1.5rem",
                }}
              >
                <div
                  className="flex shrink-0 flex-col items-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-center"
                  style={{
                    flex: "0 0 min(260px, 100%)",
                    maxWidth: "260px",
                  }}
                >
                  <UserAvatar user={target} />
                  <h4 className="mt-4 max-w-full break-words text-lg font-extrabold text-primary">
                    {targetName}
                  </h4>
                  <p className="mt-1 max-w-full break-words text-sm text-slate-500">
                    {target.email || "No email listed"}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <span className="rounded-md bg-slate-200 px-2.5 py-1 text-xs font-bold uppercase text-slate-600">
                      {target.status || "unknown"}
                    </span>
                    <span className="rounded-md bg-primary px-2.5 py-1 text-xs font-bold uppercase text-white">
                      {target.subscription_tier || "free"}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <span className="rounded-md bg-primary px-2.5 py-1 text-xs font-bold uppercase text-white">
                      User Details
                    </span>
                    <span className="text-xs font-semibold text-slate-400">
                      {target.user_id || target.id}
                    </span>
                  </div>

                  <div
                    className="grid gap-4"
                    style={{
                      gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                    }}
                  >
                    <DetailField label="Display Name" value={target.display_name} />
                    <DetailField label="Username" value={target.username} />
                    <DetailField label="First Name" value={target.first_name} />
                    <DetailField label="Last Name" value={target.last_name} />
                    <DetailField label="Email" value={target.email} />
                    <DetailField label="Status" value={target.status} />
                    <DetailField label="Subscription" value={target.subscription_tier} />
                    <DetailField label="Active" value={target.is_active} />
                    <DetailField label="Joined" value={formatUserDateTime(target.created_at)} />
                    <DetailField label="Last Login" value={formatUserDateTime(target.last_login_at)} />
                    <DetailField label="Deleted At" value={formatUserDateTime(target.deleted_at)} />
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className={reportDetailSectionTitleClass}>Report Details</h4>
                  <ReportBadge style={getUserReasonStyle(report.reason_category)}>
                    {report.reason_category}
                  </ReportBadge>
                </div>
                <p className="text-sm text-slate-500">
                  Reporter, reported user, and timeline for this report.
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
                  <UserSummary label="Reported User" user={target} />
                  <UserSummary label="Reported By" user={report.reporter} />
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  }}
                >
                  <DetailField label="Report Date" value={formatUserDateTime(report.created_at)} />
                  <DetailField label="Target User ID" value={target.user_id || target.id} />
                  <DetailField label="Reporter ID" value={report.reporter?.user_id} />
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="py-20 text-center text-sm text-slate-500">
            No user details found.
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
              { label: "Suspend Account", onClick: () => onResolve("restrict_profile"), variant: "remove" },
              { label: "Ban Account", onClick: () => onResolve("ban_user"), variant: "danger" },
              { label: "Dismiss", onClick: () => onResolve("dismissed"), variant: "neutral" },
            ]}
          />
        )}
      </div>
    </section>
  );
};

export default UserReportDetailView;
