import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import ConfirmationModal, { type ModerationDecision } from "./Modals/ConfirmationModal";
import { MotionPanel, SkeletonBlock } from "../DashboardOverview/DashboardMotion";
import UserProfileDrawer from "./UserProfileDrawer";
import Pagination from "../Pagination";
import { createModerationSubmitter, restorationAction, type ModerationAction } from "./userModeration";
import { formatUserCreatedAt, formatUserStatus, parseUserListResponse, type UserListRecord, type UserListStatus } from "./userListData";

type UserStatus = UserListStatus;
type User = UserListRecord;

interface UsersTableProps {
  filters: {
    search: string;
    status: string;
    tier: string;
    tierSort: string;
    dateFrom: string;
    dateTo: string;
  };
  onActionSuccess?: () => void;
}

function StatusBadge({ status }: { status: UserStatus }) {
  const styles = {
    active: "text-[#1FA76A] font-bold",
    suspended: "text-slate-900 font-bold",
    banned: "text-red-600 font-semibold",
    inactive: "text-slate-400",
    pending_deletion: "text-slate-900 font-bold",
    archived: "text-slate-500",
    unknown: "text-slate-500",
  };

  const currentStyle = styles[status] || styles.inactive;

  return (
    <span className={`text-xs uppercase tracking-tight ${currentStyle}`}>
      {formatUserStatus(status)}
    </span>
  );
}

function tierBadgeClass(tier: string) {
  const normalizedTier = tier?.toLowerCase();

  if (normalizedTier === "premium") {
    return "border-orange-300 bg-orange-50 text-orange-700";
  }

  if (normalizedTier === "basic") {
    return "border-green-300 bg-green-50 text-green-700";
  }

  if (normalizedTier === "free") {
    return "border-slate-300 bg-slate-50 text-slate-600";
  }

  return "border-slate-300 bg-white text-slate-500";
}

function ActionButtons({
  status,
  user,
  onAction,
}: {
  status: UserStatus;
  user: User;
  onAction: (type: ModerationAction, user: User) => void;
}) {
  if (status === "unknown") {
    return <span className="text-xs text-slate-400">Actions unavailable</span>;
  }
  const isBanned = status === "banned";
  const isSuspended = status === "suspended";

  return (
    <div className="flex justify-end gap-2">
      {isBanned ? (
        <button
          onClick={() => onAction("unban", user)}
          aria-label={`Restore access for ${user.display_name}`}
          className="px-3 py-1.5 text-xs font-bold text-[#1FA76A] hover:bg-[#E7F7EF] border border-[#9AD8C3] rounded transition-colors"
        >
          Unban
        </button>
      ) : (
        <>
          <button
            onClick={() => onAction(isSuspended ? restorationAction(status) : "suspend", user)}
            aria-label={`${isSuspended ? "Restore access for" : "Suspend"} ${user.display_name}`}
            className="px-3 py-1.5 text-xs font-bold text-[#D97706] hover:bg-orange-50 border border-[#D97706]/20 rounded transition-colors"
          >
            {isSuspended ? "Unsuspend" : "Suspend"}
          </button>
          <button
            onClick={() => onAction("ban", user)}
            aria-label={`Ban ${user.display_name}`}
            className="px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 border border-red-200 rounded transition-colors"
          >
            Ban
          </button>
        </>
      )}
    </div>
  );
}

export default function UsersTable({
  filters,
  onActionSuccess,
}: UsersTableProps) {
  const { token } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const submitModeration = useRef(createModerationSubmitter()).current;
  const listRequestVersion = useRef(0);
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [listError, setListError] = useState("");
  const successRef = useRef<HTMLDivElement>(null);
  const [refreshUsers, setRefreshUsers] = useState(0);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const limit = 10;

  const [modal, setModal] = useState<{
    isOpen: boolean;
    type: ModerationAction;
    user: { name: string; id: string; image?: string };
  }>({
    isOpen: false,
    type: "suspend",
    user: { name: "", id: "" },
  });

  const openModal = (type: ModerationAction, user: User) => {
    setActionError("");
    setSuccessMessage("");
    setModal({
      isOpen: true,
      type,
      user: {
        name: `@${user.display_name}`,
        id: user.user_id,
        image: user.profile_image_url ?? undefined,
      },
    });
  };

  const handleConfirm = async (userId: string, decision: ModerationDecision) => {
    setActionSubmitting(true);
    setActionError("");
    let result;
    try {
      result = await submitModeration(modal.type, async (action) => {
        const res = await axios.post(
          `${import.meta.env.VITE_API_URL}/api/users/${userId}/moderate`,
          { action, reason: decision.reason, ...(decision.durationDays ? { durationDays: decision.durationDays } : {}) },
          { headers: { Authorization: `Bearer ${token}` } },
        );
        return res.data?.user?.status;
      });
    } catch (err) {
      const message = axios.isAxiosError(err)
        ? (typeof err.response?.data?.message === "string"
            ? err.response.data.message
            : "Could not confirm the update. Refresh the user list before retrying.")
        : err instanceof Error ? err.message : "Could not update this account.";
      setActionError(message);
      setActionSubmitting(false);
      return;
    }
    if (result.kind === "busy") {
      setActionSubmitting(false);
      return;
    }
    listRequestVersion.current += 1;
    setUsers((prev) => prev.map((user) =>
      user.user_id === userId ? { ...user, status: result.status } : user,
    ));
    setModal((prev) => ({ ...prev, isOpen: false }));
    setSuccessMessage(`Account status updated for ${modal.user.name}.`);
    setActionSubmitting(false);
    setRefreshUsers((prev) => prev + 1);
    onActionSuccess?.();
  };

  useEffect(() => {
    if (!successMessage) return;
    const timer = window.setTimeout(() => successRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  const { search, status, tier, tierSort, dateFrom, dateTo } = filters;

  useEffect(() => {
    setCurrentPage(1);
  }, [search, status, tier, tierSort, dateFrom, dateTo]);

  useEffect(() => {
    const requestVersion = ++listRequestVersion.current;
    const fetchUsers = async () => {
      try {
        setLoading(true);
        const params = new URLSearchParams({
          page: currentPage.toString(),
          limit: limit.toString(),
          ...(search && { search }),
          ...(status && { status }),
          ...(tier && { tier }),
          ...(tierSort && { tierSort }),
          ...(dateFrom && { dateFrom }),
          ...(dateTo && { dateTo }),
        });

        const res = await axios.get(
          `${import.meta.env.VITE_API_URL}/api/stats/users-list?${params}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const parsed = parseUserListResponse(res.data);
        const hasActiveFilters = Boolean(
          search || status || tier || tierSort || dateFrom || dateTo,
        );
        const resolvedTotal = parsed.total ?? parsed.users.length;

        if (requestVersion !== listRequestVersion.current) return;
        setUsers(parsed.users);
        setListError("");
        setTotal(
          !hasActiveFilters &&
            parsed.unfilteredTotal !== null &&
            parsed.unfilteredTotal > resolvedTotal
            ? parsed.unfilteredTotal
            : resolvedTotal,
        );
      } catch (err) {
        console.error("API Error:", err);
        if (requestVersion === listRequestVersion.current) {
          setListError("Could not refresh users. Previously loaded rows are retained; retry to get current account data.");
        }
      } finally {
        if (requestVersion === listRequestVersion.current) setLoading(false);
      }
    };
    if (token) fetchUsers();
    return () => { listRequestVersion.current += 1; };
  }, [token, search, status, tier, tierSort, dateFrom, dateTo, currentPage, refreshUsers]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const skeletonRows = Array.from({ length: 8 }, (_, index) => index);

  return (
    <MotionPanel
      delayMs={340}
      className="bg-white rounded-xl border border-slate-200 mt-4 shadow-sm overflow-hidden flex flex-col h-[min(750px,calc(100vh-220px))] min-h-[560px]"
    >
      {successMessage && (
        <div ref={successRef} tabIndex={-1} role="status" className="border-b border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">
          {successMessage}
          <button type="button" className="ml-3 underline" onClick={() => setSuccessMessage("")}>Dismiss</button>
        </div>
      )}
      {listError && (
        <div role="alert" className="flex items-center justify-between gap-4 border-b border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{listError}</span>
          <button type="button" className="shrink-0 font-semibold underline" onClick={() => setRefreshUsers((prev) => prev + 1)}>Retry</button>
        </div>
      )}
      <div className="flex-1 overflow-x-auto overflow-y-auto hide-scrollbar relative bg-white">
        <table className="w-full min-w-[820px] text-left border-separate border-spacing-0">
          <thead>
            <tr className="bg-slate-50">
              {[
                "User",
                "Status",
                "Tier",
                "Joined Date",
                "Action Controls",
              ].map((header, idx) => (
                <th
                  key={header}
                  className={`sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 ${
                    idx === 4 ? "text-right" : ""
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
                <tr key={`user-skeleton-${row}`}>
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
                    <SkeletonBlock className="h-5 w-20 rounded-full" />
                  </td>
                  <td className="px-6 py-4">
                    <SkeletonBlock className="h-5 w-16 rounded-full" />
                  </td>
                  <td className="px-6 py-4">
                    <SkeletonBlock className="h-4 w-24" />
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex justify-end gap-2">
                      <SkeletonBlock className="h-8 w-20" />
                      <SkeletonBlock className="h-8 w-14" />
                    </div>
                  </td>
                </tr>
              ))
            ) : users.length > 0 ? (
              users.map((user) => (
                <tr
                  key={user.user_id}
                  onClick={() => setProfileUserId(user.user_id)}
                  className="cursor-pointer hover:bg-slate-50/50 transition-colors"
                  style={{ animation: "dashboardFadeUp 220ms ease-out both" }}
                >
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      {user.profile_image_url ? (
                        <img
                          src={user.profile_image_url}
                          alt=""
                          className="w-10 h-10 rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                          {user.display_name[0]?.toUpperCase() ?? "?"}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800">
                          @{user.display_name}
                        </p>
                        <p className="truncate text-xs text-slate-500">{user.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <StatusBadge status={user.status} />
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-2.5 py-1 rounded-full border text-[10px] font-black uppercase tracking-widest ${tierBadgeClass(user.subscription_tier)}`}
                    >
                      {user.subscription_tier}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-xs text-slate-500 font-medium">
                    {formatUserCreatedAt(user.created_at)}
                  </td>
                  <td className="px-6 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <ActionButtons
                      status={user.status}
                      user={user}
                      onAction={openModal}
                    />
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={5}
                  className="px-6 py-32 text-center text-slate-400 text-sm"
                >
                  No users match these filters. Clear or adjust a filter to expand the results.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={total}
        pageSize={limit}
        itemLabel="users"
        disabled={loading}
        onPageChange={setCurrentPage}
      />
      <ConfirmationModal
        isOpen={modal.isOpen}
        type={modal.type}
        user={modal.user}
        isSubmitting={actionSubmitting}
        error={actionError}
        onClose={() => {
          if (actionSubmitting) return;
          setModal((prev) => ({ ...prev, isOpen: false }));
        }}
        onConfirm={handleConfirm}
      />

      <UserProfileDrawer
        userId={profileUserId}
        onClose={() => setProfileUserId(null)}
      />
    </MotionPanel>
  );
}
