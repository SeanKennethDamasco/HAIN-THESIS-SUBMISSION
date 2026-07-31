import { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import ConfirmationModal from "./Modals/ConfirmationModal";
import { MotionPanel, SkeletonBlock } from "../DashboardOverview/DashboardMotion";
import UserProfileDrawer from "./UserProfileDrawer";

type UserStatus =
  | "active"
  | "suspended"
  | "banned"
  | "inactive"
  | "pending_deletion"
  | "archived";

interface User {
  user_id: string;
  first_name: string;
  last_name: string | null;
  display_name: string;
  email: string;
  profile_image_url: string | null;
  subscription_tier: string;
  created_at: string;
  status: UserStatus;
  suspended_until: string | null;
  ban_type: string | null;
}

interface UsersTableProps {
  filters: {
    search: string;
    status: string;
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
  };

  const currentStyle = styles[status] || styles.inactive;

  return (
    <span className={`text-xs uppercase tracking-tight ${currentStyle}`}>
      {status.replace("_", " ")}
    </span>
  );
}

function tierBadgeClass(tier: string) {
  const normalizedTier = tier?.toLowerCase();

  if (normalizedTier === "premium") {
    return "border-[#16A34A] bg-[#F0FDF4] text-[#15803D]";
  }

  if (normalizedTier === "basic") {
    return "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]";
  }

  if (normalizedTier === "free") {
    return "border-[#94A3B8] bg-white text-[#475569]";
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
  onAction: (type: "suspend" | "ban" | "unban", user: User) => void;
}) {
  const isBanned = status === "banned";
  const isSuspended = status === "suspended";

  return (
    <div className="flex justify-end gap-2">
      {isBanned ? (
        <button
          onClick={() => onAction("unban", user)}
          className="px-3 py-1.5 text-xs font-bold text-[#1FA76A] hover:bg-[#E7F7EF] border border-[#9AD8C3] rounded transition-colors"
        >
          Unban
        </button>
      ) : (
        <>
          <button
            onClick={() => onAction(isSuspended ? "unban" : "suspend", user)}
            className="px-3 py-1.5 text-xs font-bold text-[#D97706] hover:bg-orange-50 border border-[#D97706]/20 rounded transition-colors"
          >
            {isSuspended ? "Unsuspend" : "Suspend"}
          </button>
          <button
            onClick={() => onAction("ban", user)}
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
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const limit = 10;

  const [modal, setModal] = useState<{
    isOpen: boolean;
    type: "suspend" | "ban" | "unban";
    user: { name: string; id: string; image?: string };
  }>({
    isOpen: false,
    type: "suspend",
    user: { name: "", id: "" },
  });

  const openModal = (type: "suspend" | "ban" | "unban", user: User) => {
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

  const handleAction = async (userId: string, action: string) => {
    try {
      const res = await axios.post(
        `${import.meta.env.VITE_API_URL}/api/users/${userId}/moderate`,
        { action },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const statusMap: Record<string, UserStatus> = {
        ban: "banned",
        suspend: "suspended",
        unban: "active",
      };
      const nextStatus = res.data.user?.status || statusMap[action] || action;

      setUsers((prev) =>
        prev.map((u) =>
          u.user_id === userId
            ? { ...u, status: nextStatus as UserStatus }
            : u,
        ),
      );

      if (onActionSuccess) {
        onActionSuccess();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleConfirm = async (userId: string) => {
    const actionMap = {
      suspend: "suspend", // Backend expects "suspend", then the backend updates DB to "suspended"
      ban: "ban", // Backend expects "ban", then updates DB to "banned"
      unban: "unban", // Backend expects "unban", then updates DB to "active"
    };

    try {
      setActionSubmitting(true);
      await handleAction(userId, actionMap[modal.type]);
      setModal((prev) => ({ ...prev, isOpen: false }));
    } finally {
      setActionSubmitting(false);
    }
  };

  const { search, status, dateFrom, dateTo } = filters;

  useEffect(() => {
    setCurrentPage(1);
  }, [search, status, dateFrom, dateTo]);

  useEffect(() => {
    const fetchUsers = async () => {
      try {
        setLoading(true);
        const params = new URLSearchParams({
          page: currentPage.toString(),
          limit: limit.toString(),
          ...(search && { search }),
          ...(status && { status }),
          ...(dateFrom && { dateFrom }),
          ...(dateTo && { dateTo }),
        });

        const res = await axios.get(
          `${import.meta.env.VITE_API_URL}/api/stats/users-list?${params}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const fetchedUsers = Array.isArray(res.data.users)
          ? res.data.users
          : [];
        const fetchedTotal = Number(res.data.total);
        const unfilteredTotal = Number(res.data.counts?.total);
        const hasActiveFilters = Boolean(search || status || dateFrom || dateTo);
        const resolvedTotal =
          Number.isFinite(fetchedTotal) && fetchedTotal >= 0
            ? fetchedTotal
            : fetchedUsers.length;

        setUsers(fetchedUsers);
        setTotal(
          !hasActiveFilters &&
            Number.isFinite(unfilteredTotal) &&
            unfilteredTotal > resolvedTotal
            ? unfilteredTotal
            : resolvedTotal,
        );
      } catch (err) {
        console.error("API Error:", err);
      } finally {
        setLoading(false);
      }
    };
    if (token) fetchUsers();
  }, [token, search, status, dateFrom, dateTo, currentPage]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const skeletonRows = Array.from({ length: 8 }, (_, index) => index);

  return (
    <MotionPanel
      delayMs={340}
      className="bg-white rounded-xl border border-slate-200 mt-4 shadow-sm overflow-hidden flex flex-col h-[min(750px,calc(100vh-220px))] min-h-[560px]"
    >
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
                          {user.display_name?.[0]?.toUpperCase()}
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
                    {new Date(user.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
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
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="gap-3 px-6 py-4 bg-white border-t border-slate-200 flex flex-col items-start justify-between shrink-0 mt-auto sm:flex-row sm:items-center">
        <p className="text-sm text-slate-500 font-medium">
          Showing {users.length > 0 ? (currentPage - 1) * limit + 1 : 0}-
          {Math.min(currentPage * limit, total)} of {total} users
        </p>

        <div className="flex max-w-full items-center gap-2 overflow-x-auto hide-scrollbar">
          <button
            onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
            disabled={currentPage === 1}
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
            disabled={currentPage === totalPages || total === 0}
            className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <span className="material-symbols-outlined text-base">
              chevron_right
            </span>
          </button>
        </div>
      </div>
      <ConfirmationModal
        isOpen={modal.isOpen}
        type={modal.type}
        user={modal.user}
        isSubmitting={actionSubmitting}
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
