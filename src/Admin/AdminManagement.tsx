import { useEffect, useMemo, useState, type FormEvent } from "react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";

const API_URL = import.meta.env.VITE_API_URL;
const roles = ["super_admin", "admin", "moderator"] as const;

type AdminRole = (typeof roles)[number];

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

const roleLabels: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  moderator: "Moderator",
};

const roleBadgeStyles: Record<AdminRole, string> = {
  super_admin: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  admin: "bg-sky-50 text-sky-700 ring-sky-200",
  moderator: "bg-amber-50 text-amber-700 ring-amber-200",
};

const emptyForm = {
  email: "",
  firstName: "",
  lastName: "",
  middleName: "",
  initialPassword: "",
  role: "admin" as AdminRole,
};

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
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const activeCount = useMemo(
    () => admins.filter((account) => account.is_active).length,
    [admins],
  );

  const loadAdmins = async () => {
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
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
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load admin accounts");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, [token]);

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
      await loadAdmins();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create admin account");
    } finally {
      setSaving(false);
    }
  };

  const changeRole = async (account: AdminAccount, nextRole: AdminRole) => {
    if (!token || account.role === nextRole || account.id === signedInAdmin?.id) return;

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

      setMessage(`Updated ${account.email} to ${roleLabels[nextRole]}.`);
      setAdmins((current) =>
        current.map((item) => (item.id === account.id ? data.admin : item)),
      );
    } catch (roleError) {
      setError(roleError instanceof Error ? roleError.message : "Unable to change admin role");
    }
  };

  const deactivateAdmin = async (account: AdminAccount) => {
    if (!token || account.id === signedInAdmin?.id || !account.is_active) return;

    const confirmed = window.confirm(`Deactivate ${account.email}? They will be signed out and unable to log in.`);
    if (!confirmed) return;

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

      setMessage(`Deactivated admin account ${account.email}.`);
      setAdmins((current) =>
        current.map((item) => (item.id === account.id ? data.admin : item)),
      );
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to deactivate admin account");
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

            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Active Admins
              </p>
              <p className="mt-1 text-2xl font-bold text-primary">{activeCount}</p>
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

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <MotionPanel delayMs={70}>
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-5 py-4">
                  <h2 className="text-base font-bold text-slate-900">Admin Accounts</h2>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[850px] table-fixed text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-500">
                        <th className="w-[240px] px-4 py-3">Admin</th>
                        <th className="w-[155px] px-4 py-3">Role</th>
                        <th className="w-[130px] px-4 py-3">Status</th>
                        <th className="w-[170px] px-4 py-3">Last Login</th>
                        <th className="w-[180px] px-4 py-3">Actions</th>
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
                                {account.is_active && !isSelf ? (
                                  <select
                                    value={account.role}
                                    onChange={(event) =>
                                      changeRole(account, event.target.value as AdminRole)
                                    }
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                                  >
                                    {roles.map((role) => (
                                      <option key={role} value={role}>
                                        {roleLabels[role]}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ring-1 ${roleBadgeStyles[account.role]}`}>
                                    {roleLabels[account.role]}
                                  </span>
                                )}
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
                                <button
                                  type="button"
                                  disabled={isSelf || !account.is_active}
                                  onClick={() => deactivateAdmin(account)}
                                  className="inline-flex items-center justify-center rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Deactivate
                                </button>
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

            <MotionPanel delayMs={110}>
              <form
                onSubmit={createAdmin}
                className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h2 className="text-base font-bold text-slate-900">Create Admin</h2>

                <div className="mt-5 space-y-4">
                  <div>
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

                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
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
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? "Creating..." : "Create Admin"}
                </button>
              </form>
            </MotionPanel>
          </div>
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default AdminManagement;
