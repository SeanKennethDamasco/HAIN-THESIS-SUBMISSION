import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";
import ConfirmActionModal from "../components/ConfirmActionModal";
import { ADMIN_ROLES, ROLE_ACCESS_SUMMARY, ROLE_LABELS as roleLabels, type AdminRole } from "../constants/adminRoles";

const API_URL = import.meta.env.VITE_API_URL;
const roles = ADMIN_ROLES;

interface AdminAccount {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  middle_name: string | null;
  role: AdminRole;
  profile_picture?: string | null;
  last_login?: string | null;
  is_active: boolean;
  deactivated_at?: string | null;
  deactivated_by?: number | null;
  created_at?: string | null;
}

interface PasswordChangeRequest {
  id: number;
  admin_id: number;
  status: "pending" | "approved" | "denied";
  created_at: string;
  admin: {
    id: number;
    email: string;
    first_name: string | null;
    last_name: string | null;
    middle_name: string | null;
    role: AdminRole;
  };
}

interface AdminEditDraft {
  email: string;
  firstName: string;
  lastName: string;
  middleName: string;
  password: string;
}

interface ConfirmState {
  title?: string;
  message: string;
  details?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

const roleBadgeStyles: Record<AdminRole, string> = {
  super_admin: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  admin: "bg-sky-50 text-sky-700 ring-sky-200",
  moderator: "bg-amber-50 text-amber-700 ring-amber-200",
};

const RoleChangeSummary = ({
  account,
  name,
  nextRole,
}: {
  account: AdminAccount;
  name: string;
  nextRole: AdminRole;
}) => (
  <div className="space-y-3 text-left" data-testid="role-change-summary">
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-sm font-semibold text-slate-800">{name}</p>
      <p className="text-xs text-slate-500">{account.email}</p>
    </div>
    <div className="flex items-center justify-center gap-3">
      <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ring-1 ${roleBadgeStyles[account.role]}`}>
        {roleLabels[account.role]}
      </span>
      <span className="material-icons text-slate-400" aria-hidden="true">arrow_forward</span>
      <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ring-1 ${roleBadgeStyles[nextRole]}`}>
        {roleLabels[nextRole]}
      </span>
      <span className="sr-only">Current role {roleLabels[account.role]}, new role {roleLabels[nextRole]}</span>
    </div>
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-xs font-bold uppercase tracking-wide text-amber-800">New access</p>
      <p className="mt-1 text-xs leading-5 text-amber-900">{ROLE_ACCESS_SUMMARY[nextRole]}</p>
      <p className="mt-2 text-xs leading-5 text-amber-900">
        They will be signed out and must sign in again before the new permissions apply.
      </p>
    </div>
  </div>
);

const emptyForm = {
  email: "",
  firstName: "",
  lastName: "",
  middleName: "",
  initialPassword: "",
  role: "admin" as AdminRole,
};

const toEditDraft = (admin: AdminAccount): AdminEditDraft => ({
  email: admin.email,
  firstName: admin.first_name ?? "",
  lastName: admin.last_name ?? "",
  middleName: admin.middle_name ?? "",
  password: "",
});

const formatDateTime = (value?: string | null) => {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const getAdminName = (admin: AdminAccount) => {
  const middleInitial = admin.middle_name ? ` ${admin.middle_name[0]}.` : "";
  const name = [admin.first_name, admin.last_name].filter(Boolean).join(" ");
  return name ? `${admin.first_name ?? ""}${middleInitial} ${admin.last_name ?? ""}`.trim() : admin.email;
};

const authHeaders = (token: string | null, json = false): HeadersInit => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});

const AdminManagement = () => {
  const { token, admin: signedInAdmin } = useAuth();
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [requests, setRequests] = useState<PasswordChangeRequest[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editDrafts, setEditDrafts] = useState<Record<number, AdminEditDraft>>({});
  const [requestPasswords, setRequestPasswords] = useState<Record<number, string>>({});
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminAccount | null>(null);
  const [roleEditorOpen, setRoleEditorOpen] = useState(false);
  const [proposedRole, setProposedRole] = useState<AdminRole | null>(null);
  const [roleFeedback, setRoleFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const editingAdminId = editingAdmin?.id;

  // Each Edit Admin session starts with the role editor closed.
  useEffect(() => {
    setRoleEditorOpen(false);
    setProposedRole(null);
    setRoleFeedback(null);
  }, [editingAdminId]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const activeCount = useMemo(
    () => admins.filter((account) => account.is_active).length,
    [admins],
  );

  const loadAdmins = async (options: { silent?: boolean } = {}) => {
    if (!token) {
      setLoading(false);
      return;
    }

    if (!options.silent) {
      setLoading(true);
    }
    setError("");

    try {
      const response = await fetch(`${API_URL}/api/admins`, {
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to load admin accounts");
      }

      setAdmins(Array.isArray(data?.admins) ? data.admins : []);
      setEditDrafts(
        (Array.isArray(data?.admins) ? data.admins : []).reduce(
          (acc: Record<number, AdminEditDraft>, account: AdminAccount) => {
            acc[account.id] = toEditDraft(account);
            return acc;
          },
          {},
        ),
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load admin accounts");
    } finally {
      if (!options.silent) {
        setLoading(false);
      }
    }
  };

  const loadRequests = async () => {
    if (!token) return;

    try {
      const response = await fetch(`${API_URL}/api/admins/requests`, {
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to load password requests");
      }

      setRequests(Array.isArray(data?.requests) ? data.requests : []);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load password requests");
    }
  };

  useEffect(() => {
    loadAdmins();
    loadRequests();
  }, [token]);

  // Guards against a second click landing before the disabled state renders.
  const confirmInFlightRef = useRef(false);
  const runConfirmed = async () => {
    if (!confirmState || confirmInFlightRef.current) return;

    confirmInFlightRef.current = true;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      confirmInFlightRef.current = false;
      setConfirmLoading(false);
    }
  };

  const createAdmin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || saving) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins`, {
        method: "POST",
        headers: authHeaders(token, true),
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to create admin account");
      }

      setMessage(`Created admin account ${data.admin.email}.`);
      setForm(emptyForm);
      setCreateModalOpen(false);
      await loadAdmins({ silent: true });
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create admin account");
    } finally {
      setSaving(false);
    }
  };

  const changeRole = async (account: AdminAccount, nextRole: AdminRole) => {
    if (!token || account.role === nextRole || account.id === signedInAdmin?.id) return;

    const name = [account.first_name, account.last_name].filter(Boolean).join(" ") || account.email;
    setConfirmState({
      title: "Change administrator role",
      message: `${name} will move from ${roleLabels[account.role]} to ${roleLabels[nextRole]}. Their access changes as soon as you confirm.`,
      details: <RoleChangeSummary account={account} name={name} nextRole={nextRole} />,
      confirmLabel: "Change role",
      onConfirm: () => performRoleChange(account, nextRole),
    });
  };

  const performRoleChange = async (account: AdminAccount, nextRole: AdminRole) => {
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins/${account.id}/role`, {
        method: "PATCH",
        headers: authHeaders(token, true),
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to change admin role");
      }

      const success = `Updated ${account.email} to ${roleLabels[nextRole]}.`;
      setMessage(success);
      setRoleFeedback({ kind: "success", text: success });
      setEditingAdmin((current) => (current?.id === account.id ? { ...current, role: nextRole } : current));
      setRoleEditorOpen(false);
      setProposedRole(null);
      await loadAdmins({ silent: true });
    } catch (roleError) {
      const failure = roleError instanceof Error ? roleError.message : "Unable to change admin role";
      setError(failure);
      setRoleFeedback({ kind: "error", text: failure });
    }
  };

  const archiveAdmin = async (account: AdminAccount) => {
    if (!token || account.id === signedInAdmin?.id || !account.is_active) return;

    setConfirmState({
      message: `Archive ${account.email}? They will be signed out and unable to log in.`,
      confirmLabel: "Archive",
      danger: true,
      onConfirm: () => performArchiveAdmin(account),
    });
  };

  const performArchiveAdmin = async (account: AdminAccount) => {
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins/${account.id}`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to deactivate admin account");
      }

      setMessage(`Archived admin account ${account.email}.`);
      await loadAdmins({ silent: true });
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to archive admin account");
    }
  };

  const deleteAdmin = async (account: AdminAccount) => {
    if (!token || account.id === signedInAdmin?.id) return;

    setConfirmState({
      message: `Permanently delete ${account.email}? This removes the admin account record.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => performDeleteAdmin(account),
    });
  };

  const performDeleteAdmin = async (account: AdminAccount) => {
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins/${account.id}/permanent`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to delete admin account");
      }

      setMessage(`Deleted admin account ${account.email}.`);
      setEditingAdmin((current) => (current?.id === account.id ? null : current));
      await loadAdmins({ silent: true });
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to delete admin account");
    }
  };

  const updateDraft = (adminId: number, patch: Partial<AdminEditDraft>) => {
    setEditDrafts((current) => ({
      ...current,
      [adminId]: {
        ...(current[adminId] ?? {
          email: "",
          firstName: "",
          lastName: "",
          middleName: "",
          password: "",
        }),
        ...patch,
      },
    }));
  };

  const saveAdminDetails = async (account: AdminAccount) => {
    if (!token || account.id === signedInAdmin?.id) return;
    const draft = editDrafts[account.id] ?? toEditDraft(account);

    setConfirmState({
      message: `Update account details for ${account.email}?`,
      confirmLabel: "Save Changes",
      onConfirm: () => performSaveAdminDetails(account, draft),
    });
  };

  const performSaveAdminDetails = async (account: AdminAccount, draft: AdminEditDraft) => {
    if (!token) return;

    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins/${account.id}`, {
        method: "PATCH",
        headers: authHeaders(token, true),
        body: JSON.stringify({
          email: draft.email,
          firstName: draft.firstName,
          lastName: draft.lastName,
          middleName: draft.middleName,
          ...(draft.password ? { password: draft.password } : {}),
        }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to update admin account");
      }

      setMessage(`Updated admin account ${data.admin.email}.`);
      setEditingAdmin(null);
      await loadAdmins({ silent: true });
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Unable to update admin account");
    }
  };

  const resolvePasswordRequest = (
    request: PasswordChangeRequest,
    action: "approve" | "deny",
  ) => {
    const password = requestPasswords[request.id] ?? "";

    if (action === "approve" && password.length < 8) {
      setError("Approval password must be at least 8 characters.");
      return;
    }

    setConfirmState({
      message:
        action === "approve"
          ? `Approve password change request for ${request.admin.email}?`
          : `Deny password change request for ${request.admin.email}?`,
      confirmLabel: action === "approve" ? "Approve" : "Deny",
      danger: action === "deny",
      onConfirm: () => performResolvePasswordRequest(request, action, password),
    });
  };

  const performResolvePasswordRequest = async (
    request: PasswordChangeRequest,
    action: "approve" | "deny",
    password: string,
  ) => {
    if (!token) return;

    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/admins/requests/${request.id}`, {
        method: "PATCH",
        headers: authHeaders(token, true),
        body: JSON.stringify({
          action,
          ...(action === "approve" ? { newPassword: password } : {}),
        }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.message || "Unable to resolve password request");
      }

      setMessage(
        `${action === "approve" ? "Approved" : "Denied"} password request for ${request.admin.email}.`,
      );
      setRequests((current) => current.filter((item) => item.id !== request.id));
      setRequestPasswords((current) => {
        const next = { ...current };
        delete next[request.id];
        return next;
      });
      await loadRequests();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to resolve password request");
    }
  };

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />

      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Admin Management</h1>
              <p className="mt-1 text-secondary">
                Manage dashboard administrators, roles, and account access.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Active Admins
                </p>
                <p className="mt-1 text-2xl font-bold text-primary">{activeCount}</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-bold text-white shadow-sm transition-opacity hover:opacity-90"
              >
                Create Admin
              </button>
            </div>
          </div>

          {(message || error) && (
            <div
              className={`mb-5 rounded-lg border px-4 py-3 text-sm ${
                error
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
              }`}
            >
              {error || message}
            </div>
          )}

          <div className="mb-6 rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Pending Requests</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <p className="px-5 py-6 text-sm text-slate-400">
                  No pending password change requests.
                </p>
              ) : (
                requests.map((request) => (
                  <div
                    key={request.id}
                    className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_260px_160px]"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">
                        {getAdminName({
                          id: request.admin.id,
                          email: request.admin.email,
                          first_name: request.admin.first_name,
                          last_name: request.admin.last_name,
                          middle_name: request.admin.middle_name,
                          role: request.admin.role,
                          is_active: true,
                        })}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {request.admin.email} requested on {formatDateTime(request.created_at)}
                      </p>
                    </div>
                    <input
                      type="password"
                      placeholder="New password"
                      value={requestPasswords[request.id] ?? ""}
                      onChange={(event) =>
                        setRequestPasswords((current) => ({
                          ...current,
                          [request.id]: event.target.value,
                        }))
                      }
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => resolvePasswordRequest(request, "approve")}
                        className="flex-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => resolvePasswordRequest(request, "deny")}
                        className="flex-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div>
            <MotionPanel delayMs={70}>
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h2 className="text-base font-bold text-slate-900">Admin Accounts</h2>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1040px] table-fixed text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                        <th className="w-[300px] px-4 py-3">Admin</th>
                        <th className="w-[155px] px-4 py-3">Role</th>
                        <th className="w-[130px] px-4 py-3">Status</th>
                        <th className="w-[170px] px-4 py-3">Last Login</th>
                        <th className="w-[280px] px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {loading ? (
                        Array.from({ length: 5 }, (_, index) => (
                          <tr key={`admin-loading-${index}`}>
                            <td className="px-4 py-4"><div className="h-3 w-40 animate-pulse rounded bg-slate-200" /></td>
                            <td className="px-4 py-4"><div className="h-3 w-24 animate-pulse rounded bg-slate-200" /></td>
                            <td className="px-4 py-4"><div className="h-3 w-20 animate-pulse rounded bg-slate-200" /></td>
                            <td className="px-4 py-4"><div className="h-3 w-28 animate-pulse rounded bg-slate-200" /></td>
                            <td className="px-4 py-4"><div className="h-8 w-28 animate-pulse rounded bg-slate-200" /></td>
                          </tr>
                        ))
                      ) : admins.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-16 text-center text-slate-400">
                            No admin accounts found.
                          </td>
                        </tr>
                      ) : (
                        admins.map((account) => {
                          const isSelf = account.id === signedInAdmin?.id;
                          return (
                            <tr key={account.id} className="align-top hover:bg-slate-50/80">
                              <td className="px-4 py-4">
                                <p className="truncate font-semibold text-slate-800">
                                  {getAdminName(account)}
                                  {isSelf ? <span className="ml-2 text-xs text-slate-400">(You)</span> : null}
                                </p>
                                <p className="mt-1 truncate text-xs text-slate-500">{account.email}</p>
                              </td>
                              <td className="px-4 py-4">
                                {/* Read-only: roles change only through Edit Admin > Change Role. */}
                                <span
                                  data-role={account.role}
                                  className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ${roleBadgeStyles[account.role]}`}
                                >
                                  {roleLabels[account.role]}
                                </span>
                              </td>
                              <td className="px-4 py-4">
                                <span
                                  className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ${
                                    account.is_active
                                      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                      : "bg-slate-100 text-slate-600 ring-slate-200"
                                  }`}
                                >
                                  {account.is_active ? "Active" : "Inactive"}
                                </span>
                              </td>
                              <td className="px-4 py-4 text-slate-500">
                                {formatDateTime(account.last_login)}
                              </td>
                              <td className="px-4 py-4">
                                <div className="flex flex-wrap justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={isSelf || !account.is_active}
                                    onClick={() => setEditingAdmin(account)}
                                    className="inline-flex h-8 items-center justify-center rounded-md border border-slate-200 px-3 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    Edit Admin
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf || !account.is_active}
                                    onClick={() => archiveAdmin(account)}
                                    className="inline-flex h-8 items-center justify-center rounded-md border border-amber-200 px-3 text-xs font-bold text-amber-700 transition-colors hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    Archive
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf}
                                    onClick={() => deleteAdmin(account)}
                                    className="inline-flex h-8 items-center justify-center rounded-md border border-red-200 px-3 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </MotionPanel>
          </div>
        </div>
      </main>

      <Footer />

      {createModalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6">
          <button
            type="button"
            aria-label="Close create admin"
            className="absolute inset-0 bg-black/50"
            onClick={() => setCreateModalOpen(false)}
          />
          <form
            onSubmit={createAdmin}
            className="relative z-10 w-full max-w-xl rounded-lg bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <h2 className="text-base font-bold text-slate-900">Create Admin</h2>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  First Name
                </label>
                <input
                  type="text"
                  required
                  value={form.firstName}
                  onChange={(event) => setForm((current) => ({ ...current, firstName: event.target.value }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Last Name
                </label>
                <input
                  type="text"
                  required
                  value={form.lastName}
                  onChange={(event) => setForm((current) => ({ ...current, lastName: event.target.value }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Middle Name
                </label>
                <input
                  type="text"
                  value={form.middleName}
                  onChange={(event) => setForm((current) => ({ ...current, middleName: event.target.value }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Role
                </label>
                <select
                  value={form.role}
                  onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as AdminRole }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {roleLabels[role]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Initial Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.initialPassword}
                  onChange={(event) => setForm((current) => ({ ...current, initialPassword: event.target.value }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? "Creating..." : "Create Admin"}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingAdmin && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6">
          <button
            type="button"
            aria-label="Close edit admin"
            className="absolute inset-0 bg-black/50"
            onClick={() => setEditingAdmin(null)}
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveAdminDetails(editingAdmin);
            }}
            className="relative z-10 w-full max-w-xl rounded-lg bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <h2 className="text-base font-bold text-slate-900">Edit Admin</h2>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={editDrafts[editingAdmin.id]?.email ?? editingAdmin.email}
                  onChange={(event) => updateDraft(editingAdmin.id, { email: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  First Name
                </label>
                <input
                  type="text"
                  required
                  value={editDrafts[editingAdmin.id]?.firstName ?? editingAdmin.first_name ?? ""}
                  onChange={(event) => updateDraft(editingAdmin.id, { firstName: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Last Name
                </label>
                <input
                  type="text"
                  required
                  value={editDrafts[editingAdmin.id]?.lastName ?? editingAdmin.last_name ?? ""}
                  onChange={(event) => updateDraft(editingAdmin.id, { lastName: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Middle Name
                </label>
                <input
                  type="text"
                  value={editDrafts[editingAdmin.id]?.middleName ?? editingAdmin.middle_name ?? ""}
                  onChange={(event) => updateDraft(editingAdmin.id, { middleName: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  New Password
                </label>
                <input
                  type="password"
                  minLength={8}
                  placeholder="Optional"
                  value={editDrafts[editingAdmin.id]?.password ?? ""}
                  onChange={(event) => updateDraft(editingAdmin.id, { password: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <section className="mt-6 rounded-lg border border-slate-200 p-4" aria-labelledby="edit-admin-role-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 id="edit-admin-role-heading" className="text-xs font-bold uppercase tracking-wide text-slate-500">Role</h3>
                  <span
                    data-testid="edit-admin-current-role"
                    className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ${roleBadgeStyles[editingAdmin.role]}`}
                  >
                    {roleLabels[editingAdmin.role]}
                  </span>
                </div>
                {!roleEditorOpen && editingAdmin.id !== signedInAdmin?.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRoleEditorOpen(true);
                      setProposedRole(null);
                      setRoleFeedback(null);
                    }}
                    className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Change Role
                  </button>
                ) : null}
              </div>

              {roleEditorOpen ? (
                <div className="mt-4 space-y-3">
                  <fieldset>
                    <legend className="text-xs font-semibold text-slate-600">Select the new role</legend>
                    <div className="mt-2 grid gap-2">
                      {roles.map((role) => (
                        <label
                          key={role}
                          className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-sm ${
                            proposedRole === role ? "border-primary bg-primary/5" : "border-slate-200"
                          } ${role === editingAdmin.role ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                        >
                          <input
                            type="radio"
                            name="proposed-role"
                            value={role}
                            disabled={role === editingAdmin.role || confirmLoading}
                            checked={proposedRole === role}
                            onChange={() => setProposedRole(role)}
                            className="mt-1"
                          />
                          <span>
                            <span className="font-semibold text-slate-800">
                              {roleLabels[role]}
                              {role === editingAdmin.role ? " (current)" : ""}
                            </span>
                            <span className="block text-xs text-slate-500">{ROLE_ACCESS_SUMMARY[role]}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRoleEditorOpen(false);
                        setProposedRole(null);
                      }}
                      className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel role change
                    </button>
                    <button
                      type="button"
                      disabled={!proposedRole || proposedRole === editingAdmin.role || confirmLoading}
                      onClick={() => proposedRole && changeRole(editingAdmin, proposedRole)}
                      className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Review change
                    </button>
                  </div>
                </div>
              ) : null}

              {roleFeedback ? (
                <p
                  role={roleFeedback.kind === "error" ? "alert" : "status"}
                  className={`mt-3 rounded-md px-3 py-2 text-xs font-semibold ${
                    roleFeedback.kind === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {roleFeedback.text}
                </p>
              ) : null}
            </section>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-bold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message ?? ""}
        details={confirmState?.details}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger}
        loading={confirmLoading}
        onCancel={() => setConfirmState(null)}
        onConfirm={runConfirmed}
      />
    </section>
  );
};

export default AdminManagement;
