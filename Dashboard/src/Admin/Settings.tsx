import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Bell,
  Camera,
  ChevronRight,
  FileText,
  Globe,
  Info,
  KeyRound,
  Lock,
  Save,
  Shield,
  Upload,
} from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import hainLogo from "../assets/hain_logo.png";
import Footer from "../components/Footer";
import Pagination from "../components/Pagination";
import ReportExportMonthModal from "../components/ReportExportMonthModal";
import ConfirmActionModal from "../components/ConfirmActionModal";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";
import { getRoleLabel } from "../constants/adminRoles";
import { DEFAULT_PAGE_SIZE, DEFAULT_STATUS_OPTIONS, toBackupHealth, toSettingsOverview, type BackupHealthView } from "./settingsOverview";

const API_URL = import.meta.env.VITE_API_URL;

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("token") || sessionStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function formatDateTime(raw: string): string {
  if (!raw) return "-";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

const formatReportDate = (value?: string | number | Date | null) =>
  new Date(value ?? Date.now()).toLocaleString("en-PH", {
    year: "numeric",
    month: "long",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const formatReportMonth = (value: string): string => {
  if (value.includes("..")) {
    const [startMonth, endMonth] = value.split("..");
    return `${formatReportMonth(startMonth)} to ${formatReportMonth(endMonth)}`;
  }

  const date = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const month = date.toLocaleString("en-PH", { month: "long" });
  return `${month}, ${date.getFullYear()}`;
};

const getReportPeriodDateRange = (value: string) => {
  const [startValue, endValue = startValue] = value.split("..");
  const [startYear, startMonth] = startValue.split("-").map(Number);
  const [endYear, endMonth] = endValue.split("-").map(Number);
  const start = new Date(startYear, startMonth - 1, 1);
  const end = new Date(endYear, endMonth, 0);

  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
};

const loadImageDataUrl = async (url: string) => {
  const response = await fetch(url);
  const blob = await response.blob();

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

const drawReportFooter = (doc: jsPDF, exportedAt: string) => {
  const pageCount = doc.getNumberOfPages();

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setDrawColor(229, 231, 235);
    doc.line(14, 285, pageWidth - 14, 285);
    doc.setFontSize(7);
    doc.setTextColor(107, 114, 128);
    doc.text("HAIN Admin Dashboard", 14, 291);
    doc.text(`Generated ${formatReportDate(exportedAt)}`, pageWidth / 2, 291, {
      align: "center",
    });
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, 291, {
      align: "right",
    });
  }
};

const drawReportHeader = (doc: jsPDF, logoDataUrl: string | null) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const headerY = 9;
  const logoSize = 10;
  const gap = logoDataUrl ? 4 : 0;

  doc.setFontSize(11);
  doc.setTextColor(18, 48, 38);
  const title = "HAIN Admin Dashboard";
  const titleWidth = doc.getTextWidth(title);
  const groupWidth = (logoDataUrl ? logoSize + gap : 0) + titleWidth;
  const startX = (pageWidth - groupWidth) / 2;

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", startX, headerY, logoSize, logoSize);
  }

  doc.text(title, startX + (logoDataUrl ? logoSize + gap : 0), headerY + 7.5);
  doc.setDrawColor(18, 48, 38);
  doc.setLineWidth(0.8);
  doc.line(14, 27, pageWidth - 14, 27);
};

const getLastAutoTableFinalY = (doc: jsPDF, fallback: number) =>
  (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable
    ?.finalY ?? fallback;

function toFirstOfMonth(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1)
    .toISOString()
    .slice(0, 10);
}

function toLastOfMonth(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 0)
    .toISOString()
    .slice(0, 10);
}

function headerToKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

type DiagnosticStatus = "CRITICAL" | "WARNING" | "INFO";
type SettingsModule =
  | "hub"
  | "account"
  | "about"
  | "content"
  | "notifications"
  | "privacy"
  | "access"
  | "copy"
  | "system";

interface BackupStatus {
  started_at: string;
  completed_at?: string | null;
  status?: string;
  notes?: string | null;
  triggered_by?: string | null;
}

interface SettingsReportType {
  key: string;
  label: string;
  description: string;
  exportColumns: string[];
}

interface SettingsStatusOption {
  value: string;
  label: string;
}

interface SettingsOverview {
  backupHealth?: BackupHealthView;
  reportTypes: SettingsReportType[];
  filters: {
    statuses: SettingsStatusOption[];
    defaultStatus: string;
    defaultStartDate: string | null;
    defaultEndDate: string | null;
    pageSize: number;
  };
  backup: BackupStatus | null;
}

interface DiagnosticRow {
  diagnostic_id: number | string;
  error_message: string;
  diagnostics: string;
  status: DiagnosticStatus;
  logged_at: string;
}

interface ReportMonthOption {
  value: string;
  label: string;
  count?: number;
}

const settingsModules: Array<{
  id: Exclude<SettingsModule, "hub">;
  title: string;
  description: string;
  icon: React.ReactNode;
  meta: string;
  badgeClassName: string;
}> = [
  {
    id: "account",
    title: "Account Settings",
    description: "Manage profile picture and password-change requests.",
    icon: <Shield size={20} />,
    meta: "Profile and security",
    badgeClassName: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  },
  {
    id: "about",
    title: "About HAIN",
    description: "Planned: app description, support copy, mission text, and public identity notes. Nothing here is editable yet.",
    icon: <Info size={20} />,
    meta: "Not available yet",
    badgeClassName: "bg-teal-100 text-teal-700 ring-teal-200",
  },
  {
    id: "content",
    title: "Content Guidelines",
    description: "Manage posting rules, recipe submission rules, and moderation policy copy.",
    icon: <Shield size={20} />,
    meta: "Policy copy",
    badgeClassName: "bg-orange-100 text-orange-700 ring-orange-200",
  },
  {
    id: "notifications",
    title: "Notifications",
    description: "Planned: notification copy for reports, approvals, password events, and announcements. Nothing here is editable yet.",
    icon: <Bell size={20} />,
    meta: "Not available yet",
    badgeClassName: "bg-cyan-100 text-cyan-700 ring-cyan-200",
  },
  {
    id: "privacy",
    title: "Privacy and Terms",
    description: "Manage privacy policy, terms, account deletion notes, and data request copy.",
    icon: <FileText size={20} />,
    meta: "Legal copy",
    badgeClassName: "bg-lime-100 text-lime-800 ring-lime-200",
  },
  {
    id: "access",
    title: "Access Rules",
    description: "Manage persisted access and automation toggles based on admin role.",
    icon: <Lock size={20} />,
    meta: "Role-gated toggles",
    badgeClassName: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  {
    id: "copy",
    title: "System Copy",
    description: "Planned: reusable labels, empty states, support text, and operational copy. Nothing here is editable yet.",
    icon: <Globe size={20} />,
    meta: "Not available yet",
    badgeClassName: "bg-sky-100 text-sky-700 ring-sky-200",
  },
  {
    id: "system",
    title: "System Status",
    description: "Review diagnostics, backup status, and system export reports.",
    icon: <Activity size={20} />,
    meta: "Health and reports",
    badgeClassName: "bg-slate-200 text-slate-700 ring-slate-300",
  },
];

const ModuleHeader = ({
  title,
  description,
  onBack,
}: {
  title: string;
  description: string;
  onBack: () => void;
}) => (
  <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
      >
        <ArrowLeft size={16} />
        Back
      </button>
      <h1 className="text-2xl font-bold text-primary">{title}</h1>
      <p className="mt-1 max-w-3xl text-secondary">{description}</p>
    </div>
  </div>
);

const SettingsHub = ({
  onOpenModule,
  modules,
}: {
  onOpenModule: (module: Exclude<SettingsModule, "hub">) => void;
  modules: typeof settingsModules;
}) => (
  <MotionPanel delayMs={70}>
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      {modules.map((module) => (
        <button
          key={module.id}
          type="button"
          onClick={() => onOpenModule(module.id)}
          className="group flex w-full items-center gap-5 border-b border-slate-100 px-6 py-5 text-left transition-colors last:border-b-0 hover:bg-[#F7FBF9]"
        >
          <span
            className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full ring-1 ${module.badgeClassName}`}
          >
            {module.icon}
          </span>

          <span className="min-w-0 flex-1 py-1">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-base font-bold text-slate-800">
                {module.title}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                {module.meta}
              </span>
            </span>
            <span className="mt-1.5 block max-w-4xl text-sm leading-6 text-slate-500">
              {module.description}
            </span>
          </span>

          <ChevronRight
            size={20}
            className="flex-shrink-0 text-slate-300 transition-colors group-hover:text-primary"
          />
        </button>
      ))}
    </div>
  </MotionPanel>
);

const StaticSettingsModule = ({
  title,
  description,
}: {
  title: string;
  description: string;
}) => (
  <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
    <h2 className="text-base font-bold text-slate-800">{title}</h2>
    <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-500">
      {description}
    </p>
    <span className="mt-5 inline-flex rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">
      Not available yet
    </span>
  </div>
);

const PolicyReference = ({ legal }: { legal: boolean }) => {
  const items = legal
    ? ["Admin access is role-based; administrative actions may be recorded in audit logs.", "Use user data only for moderation, support, security, testing, or HAIN administration.", "Account deletion has a 30-day cancellation period; private data is then deleted or scrubbed."]
    : ["Immediately remove serious safety, privacy, copyright, spam, fraud, or community-rule violations.", "Do not allow dangerous food instructions, harassment, private information, or unrelated advertising.", "Public recipe details and photos may support suggestions; deleted recipes must leave future suggestions and the dataset."];
  return <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><h2 className="text-base font-bold text-slate-800">{legal ? "Current legal reference" : "Current moderation reference"}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Effective September 14, 2026. This reference is read-only; policy revisions require HAIN Techminds approval.</p></div>{legal ? <div className="flex gap-2"><Link to="/privacy" className="rounded-md border border-slate-200 px-3 py-2 text-sm font-bold text-primary hover:bg-primary/5">Privacy notice</Link><Link to="/terms" className="rounded-md border border-slate-200 px-3 py-2 text-sm font-bold text-primary hover:bg-primary/5">Admin terms</Link></div> : null}</div><ul className="mt-5 space-y-3">{items.map((item) => <li key={item} className="border-l-2 border-primary/30 pl-3 text-sm leading-6 text-slate-600">{item}</li>)}</ul><p className="mt-5 text-sm text-slate-500">Questions or data requests: <a className="font-bold text-primary hover:underline" href="mailto:hainadmin@gmail.com">hainadmin@gmail.com</a></p></div>;
};

interface SettingsToggle {
  key: string;
  label: string;
  value: boolean;
  updated_at: string;
  updated_by: number | null;
  canEdit: boolean;
}

const AccessRulesSettings = () => {
  const [toggles, setToggles] = useState<SettingsToggle[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [status, setStatus] = useState("");
  const [confirmToggle, setConfirmToggle] = useState<{
    toggle: SettingsToggle;
    nextValue: boolean;
  } | null>(null);

  const fetchToggles = async () => {
    setLoading(true);
    setStatus("");
    try {
      const res = await fetch(`${API_URL}/api/settings/toggles`, {
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "Unable to load access rules.");
      setToggles(Array.isArray(data?.toggles) ? data.toggles : []);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to load access rules.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchToggles();
  }, []);

  const saveToggle = async () => {
    if (!confirmToggle) return;

    const { toggle, nextValue } = confirmToggle;
    setSavingKey(toggle.key);
    setStatus("");

    try {
      const res = await fetch(`${API_URL}/api/settings/toggles/${toggle.key}`, {
        method: "PATCH",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ value: nextValue }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "Unable to update access rule.");

      setToggles((current) =>
        current.map((item) => (item.key === toggle.key ? data.toggle : item)),
      );
      setStatus(`${toggle.label} ${nextValue ? "enabled" : "disabled"}.`);
      setConfirmToggle(null);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to update access rule.");
    } finally {
      setSavingKey("");
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-5">
        <h2 className="text-base font-bold text-slate-800">Access Rules</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          Toggles are filtered by your role on the server. Hidden rules are not
          available to your account.
        </p>
      </div>

      <div className="space-y-3">
        {loading ? (
          Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-20 animate-pulse rounded-lg bg-slate-100" />
          ))
        ) : toggles.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-400">
            No access rules are available for your role.
          </p>
        ) : (
          toggles.map((toggle) => (
            <div
              key={toggle.key}
              className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <p className="text-sm font-bold text-slate-800">{toggle.label}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Last updated {formatDateTime(toggle.updated_at)}
                </p>
                {TOGGLE_HINTS[toggle.key] ? <p className="mt-1 text-xs text-slate-500">{TOGGLE_HINTS[toggle.key]}</p> : null}
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfirmToggle({ toggle, nextValue: !toggle.value })
                }
                disabled={!toggle.canEdit || savingKey === toggle.key}
                className={`relative h-7 w-12 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  toggle.value ? "bg-primary" : "bg-slate-300"
                }`}
                aria-label={toggle.label}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform ${
                    toggle.value ? "translate-x-5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          ))
        )}
      </div>

      {status ? <p className="mt-4 text-sm text-slate-500">{status}</p> : null}

      <ConfirmActionModal
        open={Boolean(confirmToggle)}
        message={
          confirmToggle
            ? `${confirmToggle.nextValue ? "Enable" : "Disable"} ${confirmToggle.toggle.label}?`
            : ""
        }
        confirmLabel={confirmToggle?.nextValue ? "Enable" : "Disable"}
        loading={Boolean(savingKey)}
        onCancel={() => setConfirmToggle(null)}
        onConfirm={saveToggle}
      />
    </div>
  );
};

const AUTOMATION_HINT = "Clean text can be approved and violations rejected automatically. Posts with images, videos, or unreadable media always go to human review.";
const TOGGLE_HINTS: Record<string, string> = {
  auto_moderate_posts: AUTOMATION_HINT,
  auto_approve_recipe_submissions: AUTOMATION_HINT,
};

const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Unable to read file"));
    reader.readAsDataURL(file);
  });

const AccountSettingsCard = () => {
  const { admin, refreshSession } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [profilePicture, setProfilePicture] = useState(admin?.profile_picture ?? "");
  const [profileStatus, setProfileStatus] = useState("");
  const [passwordStatus, setPasswordStatus] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [requestingPassword, setRequestingPassword] = useState(false);

  useEffect(() => {
    setProfilePicture(admin?.profile_picture ?? "");
  }, [admin?.profile_picture]);

  const fullName = admin
    ? [admin.first_name, admin.middle_name, admin.last_name].filter(Boolean).join(" ")
    : "Admin";

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setProfileStatus("Please choose an image file.");
      return;
    }

    if (file.size > 1_200_000) {
      setProfileStatus("Image must be 1.2 MB or smaller.");
      return;
    }

    try {
      setProfilePicture(await fileToDataUrl(file));
      setProfileStatus("");
    } catch {
      setProfileStatus("Unable to load the selected image.");
    }
  };

  const saveProfile = async () => {
    setSavingProfile(true);
    setProfileStatus("");

    try {
      const res = await fetch(`${API_URL}/api/me`, {
        method: "PATCH",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ profile_picture: profilePicture || null }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || typeof data?.token !== "string") {
        throw new Error(data?.message || "Unable to update profile.");
      }

      refreshSession(data.token);
      setProfileStatus("Profile picture updated.");
    } catch (error) {
      setProfileStatus(error instanceof Error ? error.message : "Unable to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const requestPasswordChange = async () => {
    setPasswordStatus("");

    setRequestingPassword(true);

    try {
      const res = await fetch(`${API_URL}/api/admins/me/request-password-change`, {
        method: "POST",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
        },
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.message || "Unable to submit password change request.");
      }

      setPasswordStatus(
        data?.existing
          ? "You already have a pending password change request."
          : "Password change request submitted.",
      );
    } catch (error) {
      setPasswordStatus(error instanceof Error ? error.message : "Unable to submit password change request.");
    } finally {
      setRequestingPassword(false);
    }
  };

  return (
    <div className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Camera size={18} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">Admin Profile</h2>
            <p className="text-sm text-slate-500">{admin?.email}</p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="h-24 w-24 overflow-hidden rounded-full border-4 border-[#EEF8F5] bg-slate-100">
            {profilePicture ? (
              <img src={profilePicture} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-primary">
                {fullName.charAt(0).toUpperCase()}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-800">{fullName}</p>
            <p className="mt-1 text-sm text-slate-500">{getRoleLabel(admin?.role)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
              >
                <Upload size={16} />
                Upload
              </button>
              <button
                type="button"
                onClick={() => setProfilePicture("")}
                className="rounded-md border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                Remove
              </button>
            </div>
          </div>
        </div>

        <label className="mt-5 block text-xs font-bold uppercase tracking-wide text-slate-500">
          Image URL
        </label>
        <input
          type="url"
          value={profilePicture.startsWith("data:") ? "" : profilePicture}
          onChange={(event) => setProfilePicture(event.target.value)}
          placeholder="https://example.com/admin-photo.jpg"
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
        />

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm text-slate-500">{profileStatus}</p>
          <button
            type="button"
            onClick={saveProfile}
            disabled={savingProfile}
            className="inline-flex items-center gap-2 rounded-md bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save size={16} />
            {savingProfile ? "Saving..." : "Save"}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-[#E07B2A]">
            <KeyRound size={18} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">Password</h2>
            <p className="text-sm text-slate-500">
              Request a password reset from a System Administrator.
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-lg border border-amber-100 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
          A pending request lets System Administrators review the account and set a new
          password from Admin Management. You will not enter the new password here.
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm text-slate-500">{passwordStatus}</p>
          <button
            type="button"
            onClick={requestPasswordChange}
            disabled={requestingPassword}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Save size={16} />
            {requestingPassword ? "Submitting..." : "Request Password Change"}
          </button>
        </div>
      </div>
    </div>
  );
};

const STATUS_META: Record<
  DiagnosticStatus,
  {
    badgeClassName: string;
    icon: React.ReactNode;
  }
> = {
  CRITICAL: {
    badgeClassName: "border-red-200 bg-red-50 text-red-700",
    icon: (
      <span
        style={{
          flexShrink: 0,
          width: "20px",
          height: "20px",
          borderRadius: "50%",
          border: "2px solid #EF4444",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#EF4444",
          fontWeight: 700,
          fontSize: "11px",
        }}
      >
        !
      </span>
    ),
  },
  WARNING: {
    badgeClassName: "border-amber-200 bg-amber-50 text-amber-700",
    icon: (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
      >
        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
  },
  INFO: {
    badgeClassName: "border-blue-200 bg-blue-50 text-blue-700",
    icon: (
      <span
        style={{
          flexShrink: 0,
          width: "20px",
          height: "20px",
          borderRadius: "50%",
          border: "2px solid #3B82F6",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#3B82F6",
          fontWeight: 700,
          fontSize: "11px",
        }}
      >
        i
      </span>
    ),
  },
};

const BACKUP_INDICATOR: Record<BackupHealthView["state"], { color: string; symbol: string }> = {
  healthy: { color: "#22C55E", symbol: "✓" },
  warning: { color: "#F59E0B", symbol: "!" },
  critical: { color: "#DC2626", symbol: "!" },
  unknown: { color: "#64748B", symbol: "?" },
};

const BackupCard = ({ initialStatus, initialHealth }: { initialStatus: BackupStatus | null; initialHealth?: BackupHealthView }) => {
  const [status, setStatus] = useState<BackupStatus | null>(initialStatus);
  const [health, setHealth] = useState<BackupHealthView>(initialHealth ?? toBackupHealth(null));
  const [loading, setLoading] = useState(!initialStatus);
  const [backupError, setBackupError] = useState("");

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/settings/backup-status`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        setStatus(toSettingsOverview({ backup: data?.backup }).backup);
        setHealth(toBackupHealth(data?.backupHealth));
        setBackupError("");
      } else {
        setBackupError("Backup status could not be loaded.");
      }
    } catch {
      setBackupError("Backup status could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setStatus(initialStatus);
    if (initialHealth) setHealth(initialHealth);
    setLoading(false);
  }, [initialStatus, initialHealth]);

  useEffect(() => {
    if (!initialStatus) {
      fetchStatus();
    }
  }, [initialStatus]);

  const indicator = BACKUP_INDICATOR[health.state];

  return (
    <div
      style={{
        backgroundColor: "#1D3C2F",
        borderRadius: "1rem",
        padding: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "20px",
        color: "white",
        flex: 1,
        minWidth: 0,
      }}
    >
      <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0 }}>
        System Backup Status
      </h2>

      <div
        style={{
          backgroundColor: "#2D5240",
          borderRadius: "0.75rem",
          padding: "14px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            minWidth: 0,
          }}
        >
          <span
            style={{
              flexShrink: 0,
              width: "36px",
              height: "36px",
              borderRadius: "50%",
              backgroundColor: "rgba(255,255,255,0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg
              width="18"
              height="18"
              fill="none"
              viewBox="0 0 24 24"
              stroke="#9CA3AF"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 15a4 4 0 004 4h10a4 4 0 001-7.874A5 5 0 006.07 9.13 4.002 4.002 0 003 15z"
              />
            </svg>
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.875rem", fontWeight: 500, color: "white" }}>
              <span data-testid="backup-health-state">Backup health: {health.label}</span>
            </div>
            <div style={{ fontSize: "0.75rem", color: "#C8D5CE", marginTop: "4px" }}>
              {health.reason}
            </div>
          </div>
        </div>

        <span
          style={{
            flexShrink: 0,
            width: "24px",
            height: "24px",
            borderRadius: "50%",
            backgroundColor: indicator.color,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          aria-hidden="true"
        >
          <span style={{ color: "white", fontSize: "13px", fontWeight: 700 }}>{indicator.symbol}</span>
        </span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 2px",
        }}
      >
        <span
          style={{
            fontSize: "0.75rem",
            color: "#9CA3AF",
            textTransform: "uppercase",
            letterSpacing: "0.05em",
          }}
        >
          Last verified
        </span>
        {loading ? (
          <div
            style={{
              height: "16px",
              width: "160px",
              borderRadius: "4px",
              backgroundColor: "rgba(255,255,255,0.15)",
              animation: "pulse 1.5s ease-in-out infinite",
            }}
          />
        ) : (
          <span style={{ fontSize: "0.875rem", fontWeight: 700, color: "white" }}>
            {health.verifiedAt ? formatDateTime(health.verifiedAt) : "None"}
          </span>
        )}
      </div>

      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
        <p data-testid="backup-note" style={{ fontSize: "0.75rem", color: "#C8D5CE", margin: 0, textAlign: "center" }}>
          {status ? "Older backup log entries are not proof of a usable backup. " : ""}Backups cannot be started from this dashboard. Confirm restore points with the database provider.
        </p>
        {backupError && (
          <p role="alert" style={{ fontSize: "0.75rem", color: "#FCA5A5", margin: 0 }}>
            {backupError}
          </p>
        )}
      </div>
    </div>
  );
};

const ExportCard = ({
  reportTypes,
  defaultStartDate,
  defaultEndDate,
}: {
  reportTypes: SettingsReportType[];
  defaultStartDate: string;
  defaultEndDate: string;
}) => {
  const { admin } = useAuth();
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [reportType, setReportType] = useState(reportTypes[0]?.label ?? "");
  const [exporting, setExporting] = useState<"pdf" | "csv" | null>(null);
  const [exportError, setExportError] = useState("");
  const [pendingExportType, setPendingExportType] = useState<"pdf" | "csv" | null>(null);
  const [loadingExportMonths, setLoadingExportMonths] = useState(false);
  const [availableExportMonths, setAvailableExportMonths] = useState<ReportMonthOption[]>([]);

  useEffect(() => {
    setStartDate(defaultStartDate);
  }, [defaultStartDate]);

  useEffect(() => {
    setEndDate(defaultEndDate);
  }, [defaultEndDate]);

  useEffect(() => {
    setReportType((current) => {
      if (reportTypes.some((type) => type.label === current)) return current;
      return reportTypes[0]?.label ?? "";
    });
  }, [reportTypes]);

  const buildUrl = (periodRange?: { startDate: string; endDate: string }) =>
    `${API_URL}/api/settings/export?startDate=${periodRange?.startDate ?? startDate}&endDate=${periodRange?.endDate ?? endDate}&reportType=${encodeURIComponent(reportType)}`;

  const openExportMonthModal = async (exportType: "pdf" | "csv") => {
    if (!reportType || exporting !== null) return;

    setPendingExportType(exportType);
    setLoadingExportMonths(true);
    try {
      const res = await fetch(
        `${API_URL}/api/settings/export-months?reportType=${encodeURIComponent(reportType)}`,
        { headers: authHeaders() },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "Export months could not be loaded.");
      setExportError("");
      setAvailableExportMonths(Array.isArray(data?.months) ? data.months : []);
    } catch (error) {
      console.error(error);
      setExportError("Export months could not be loaded. Please try again.");
      setAvailableExportMonths([]);
    } finally {
      setLoadingExportMonths(false);
    }
  };

  const extractHeaders = (rows: Record<string, unknown>[]) => {
    const configuredHeaders =
      reportTypes.find((type) => type.label === reportType)?.exportColumns ?? [];
    if (configuredHeaders.length > 0) return configuredHeaders;
    return Object.keys(rows[0] ?? {}).map((key) =>
      key
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
    );
  };

  const extractCellValue = (row: Record<string, unknown>, header: string) => {
    const key = headerToKey(header);
    const value = row[key];
    if (key.includes("timestamp") || key.endsWith("_at")) {
      return value ? new Date(String(value)).toLocaleString() : "-";
    }
    if (key === "status") {
      return String(value ?? "").toUpperCase();
    }
    return String(value ?? "");
  };

  const fetchExportRows = async (periodRange?: { startDate: string; endDate: string }) => {
    const res = await fetch(buildUrl(periodRange), { headers: authHeaders() });
    // A failed request must stop the export, not produce a report that looks empty.
    if (!res.ok) throw new Error(`Export request failed (${res.status}).`);
    const data = await res.json().catch(() => null);
    const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
    return {
      rows: rows as Record<string, unknown>[],
      exportedAt: typeof data?.exportedAt === "string" ? data.exportedAt : new Date().toISOString(),
    };
  };

  const handleExportPDF = async (reportMonth: string) => {
    setExporting("pdf");
    try {
      const periodRange = getReportPeriodDateRange(reportMonth);
      const { rows, exportedAt } = await fetchExportRows(periodRange);
      const headers = extractHeaders(rows);
      const exportedBy =
        [admin?.first_name, admin?.last_name].filter(Boolean).join(" ") ||
        admin?.email ||
        "Current Admin";
      const logoDataUrl = await loadImageDataUrl(hainLogo).catch(() => null);
      const doc = new jsPDF();

      drawReportHeader(doc, logoDataUrl);

      doc.setFontSize(19);
      doc.setTextColor(17, 24, 39);
      doc.text(reportType || "System Report", 14, 35);

      doc.setFontSize(9);
      doc.setTextColor(107, 114, 128);
      doc.text("System status export for diagnostics, alerts, source modules, and timestamps.", 14, 42);

      autoTable(doc, {
        startY: 49,
        theme: "plain",
        styles: {
          cellPadding: 1.6,
          fontSize: 8,
          overflow: "linebreak",
          textColor: [55, 65, 81],
        },
        body: [
          ["Date Generated", formatReportDate(exportedAt), "Module", "Settings / System Status"],
          ["Report Period", formatReportMonth(reportMonth), "Date Scope", "Selected Period"],
          ["Exported By", exportedBy, "Role", getRoleLabel(admin?.role)],
          ["Date Range", `${periodRange.startDate} to ${periodRange.endDate}`, "Records", String(rows.length)],
          ["Report Format", "PDF", "Application", "HAIN"],
        ],
        columnStyles: {
          0: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 30 },
          1: { cellWidth: 66 },
          2: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 29 },
          3: { cellWidth: 55 },
        },
      });

      const detailsTitleY = getLastAutoTableFinalY(doc, 71) + 12;
      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      doc.text("Report Details", 14, detailsTitleY);

      autoTable(doc, {
        startY: detailsTitleY + 6,
        head: [headers],
        body: rows.length
          ? rows.map((row) => headers.map((header) => extractCellValue(row, header)))
          : [headers.map((_, index) => index === 0 ? "No system diagnostics found" : "-")],
        margin: { left: 14, right: 14, bottom: 17 },
        headStyles: { fillColor: [18, 48, 38], fontSize: 7, textColor: 255 },
        bodyStyles: {
          cellPadding: 1.4,
          fontSize: 7,
          minCellHeight: 8,
          overflow: "linebreak",
          textColor: [55, 65, 81],
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 42 },
          1: { cellWidth: 74 },
          2: { cellWidth: 18 },
          3: { cellWidth: 24 },
          4: { cellWidth: 24 },
        },
      });

      drawReportFooter(doc, exportedAt);
      doc.save(`${reportType.replace(/\s+/g, "_")}_${startDate}_${endDate}.pdf`);
    } finally {
      setExporting(null);
    }
  };

  const handleExportCSV = async (reportMonth: string) => {
    setExporting("csv");
    try {
      const periodRange = getReportPeriodDateRange(reportMonth);
      const { rows, exportedAt } = await fetchExportRows(periodRange);

      const headers = extractHeaders(rows);
      const csv = [
        `HAIN Admin Dashboard - ${reportType}`,
        `Date Generated,${formatReportDate(exportedAt)}`,
        `Report Period,${formatReportMonth(reportMonth)}`,
        `Date Range,${periodRange.startDate} to ${periodRange.endDate}`,
        `Exported By,${[admin?.first_name, admin?.last_name].filter(Boolean).join(" ") || admin?.email || "Current Admin"}`,
        "",
        headers.join(","),
        ...(rows.length
          ? rows.map((row) =>
              headers
                .map((header) => {
                  const val = extractCellValue(row, header);
                  return val.includes(",") || val.includes('"')
                    ? `"${val.replace(/"/g, '""')}"`
                    : val;
                })
                .join(","),
            )
          : [headers.map((_, index) => index === 0 ? "No system diagnostics found" : "-").join(",")]),
      ].join("\n");

      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${reportType.replace(/\s+/g, "_")}_${startDate}_${endDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(null);
    }
  };

  const confirmExport = async (reportMonth: string) => {
    try {
      if (pendingExportType === "pdf") {
        await handleExportPDF(reportMonth);
        setExportError("");
        return;
      }

      if (pendingExportType === "csv") {
        await handleExportCSV(reportMonth);
      }
      setExportError("");
    } catch (error) {
      console.error(error);
      setExportError("The export failed, so no file was created. Please try again.");
    } finally {
      setPendingExportType(null);
    }
  };

  return (
    <div
      style={{
        backgroundColor: "white",
        borderRadius: "1rem",
        padding: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "18px",
        flex: "1 1 0%",
        minWidth: 0,
        boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
      }}
    >
      <h2 style={{ fontSize: "1.1rem", fontWeight: 700, color: "#1F2937", margin: 0 }}>
        System Status
      </h2>

      <div style={{ display: "flex", gap: "16px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
          <label
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              color: "#6B7280",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            Start Date
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            style={{
              border: "1px solid #D1D5DB",
              borderRadius: "0.5rem",
              padding: "8px 12px",
              fontSize: "0.875rem",
              color: "#374151",
              outline: "none",
              width: "100%",
              boxSizing: "border-box",
            }}
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
          <label
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              color: "#6B7280",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            End Date
          </label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            style={{
              border: "1px solid #D1D5DB",
              borderRadius: "0.5rem",
              padding: "8px 12px",
              fontSize: "0.875rem",
              color: "#374151",
              outline: "none",
              width: "100%",
              boxSizing: "border-box",
            }}
          />
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label
          style={{
            fontSize: "0.7rem",
            fontWeight: 700,
            color: "#6B7280",
            textTransform: "uppercase",
            letterSpacing: "0.06em",
          }}
        >
          Report Type
        </label>
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value)}
          style={{
            border: "1px solid #D1D5DB",
            borderRadius: "0.5rem",
            padding: "8px 12px",
            fontSize: "0.875rem",
            color: "#374151",
            backgroundColor: "white",
            outline: "none",
            width: "100%",
            appearance: "auto",
          }}
        >
          {reportTypes.map((type) => (
            <option key={type.key} value={type.label}>
              {type.label}
            </option>
          ))}
        </select>
        <span style={{ fontSize: "0.78rem", color: "#6B7280" }}>
          {reportTypes.find((type) => type.label === reportType)?.description ?? ""}
        </span>
      </div>

      <div style={{ display: "flex", gap: "12px", marginTop: "auto" }}>
        <button
          onClick={() => openExportMonthModal("pdf")}
          disabled={exporting !== null || !reportType}
          style={{
            flex: 1,
            padding: "6px 0",
            borderRadius: "0.5rem",
            border: "1px solid #D1D5DB",
            backgroundColor: "white",
            color: "#374151",
            fontWeight: 700,
            cursor: exporting !== null ? "not-allowed" : "pointer",
            opacity: exporting !== null ? 0.6 : 1,
            transition: "background-color 0.15s",
          }}
        >
          {exporting === "pdf" ? "Exporting..." : "Export PDF"}
        </button>
        <button
          onClick={() => openExportMonthModal("csv")}
          disabled={exporting !== null || !reportType}
          style={{
            flex: 1,
            padding: "6px 0",
            borderRadius: "0.5rem",
            border: "none",
            backgroundColor: "#E07B2A",
            color: "white",
            fontWeight: 700,
            cursor: exporting !== null ? "not-allowed" : "pointer",
            opacity: exporting !== null ? 0.6 : 1,
            transition: "opacity 0.15s",
          }}
        >
          {exporting === "csv" ? "Exporting..." : "Export CSV"}
        </button>
      </div>
      {exportError ? <p role="alert" className="mt-3 text-sm font-medium text-red-700">{exportError}</p> : null}
      <ReportExportMonthModal
        open={pendingExportType !== null}
        title={`Export ${reportType || "System Report"}`}
        confirmLabel={pendingExportType === "csv" ? "Export CSV" : "Export PDF"}
        loading={exporting !== null}
        loadingMonths={loadingExportMonths}
        availableMonths={availableExportMonths}
        onClose={() => setPendingExportType(null)}
        onConfirm={confirmExport}
      />
    </div>
  );
};

const DiagnosticsTable = ({
  filterOptions,
  defaultFilter,
  pageSize,
}: {
  filterOptions: SettingsStatusOption[];
  defaultFilter: string;
  pageSize: number;
}) => {
  const [rows, setRows] = useState<DiagnosticRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(defaultFilter);
  const [page, setPage] = useState(1);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    setFilter(defaultFilter);
  }, [defaultFilter]);

  const fetchDiagnostics = async (statusFilter: string) => {
    setLoading(true);
    try {
      const query =
        statusFilter === "All" ? "" : `?status=${statusFilter.toLowerCase()}`;
      const res = await fetch(`${API_URL}/api/settings/diagnostics${query}`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`Diagnostics request failed (${res.status}).`);
      const data = await res.json().catch(() => null);
      setRows(Array.isArray(data) ? data : Array.isArray(data?.diagnostics) ? data.diagnostics : []);
      setLoadError("");
    } catch (error) {
      console.error(error);
      setRows([]);
      setLoadError("Diagnostics could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics(filter);
    setPage(1);
  }, [filter]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const paginated = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800">
          System Status Diagnostic
        </h2>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-1.5 pr-8 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500 bg-white"
          style={{ width: "auto", minWidth: "100px", appearance: "auto" }}
        >
          {filterOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
              <th className="text-left px-6 py-3 font-semibold">Error Message</th>
              <th className="text-left px-6 py-3 font-semibold">Diagnostics</th>
              <th className="text-left px-6 py-3 font-semibold">Status</th>
              <th className="text-left px-6 py-3 font-semibold">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              Array.from({ length: pageSize }).map((_, i) => (
                <tr key={i}>
                  {[...Array(4)].map((__, j) => (
                    <td key={j} className="px-6 py-4">
                      <div className="h-3 rounded bg-gray-200 animate-pulse w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : loadError ? (
              <tr>
                <td colSpan={4} role="alert" className="px-6 py-16 text-center text-gray-700">
                  {loadError}{" "}
                  <button type="button" onClick={() => void fetchDiagnostics(filter)} className="font-semibold text-primary underline">Retry</button>
                </td>
              </tr>
            ) : paginated.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-6 py-16 text-center text-gray-400">
                  No diagnostics found.
                </td>
              </tr>
            ) : (
              paginated.map((row) => {
                const normalizedStatus = (row.status ?? "").toUpperCase() as DiagnosticStatus;
                const meta = STATUS_META[normalizedStatus] ?? STATUS_META.INFO;
                return (
                  <tr key={row.diagnostic_id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        {meta.icon}
                        <span className="text-gray-800 font-medium">{row.error_message}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-gray-600 max-w-xs truncate">
                      {row.diagnostics}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex min-w-[5.75rem] justify-center rounded-full border px-2.5 py-1 text-xs font-black uppercase tracking-wide ${meta.badgeClassName}`}
                      >
                        {normalizedStatus}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-gray-500 whitespace-nowrap">
                      {formatDateTime(row.logged_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        totalItems={rows.length}
        pageSize={pageSize}
        itemLabel="entries"
        onPageChange={setPage}
      />
    </div>
  );
};

const Settings = () => {
  const { admin } = useAuth();
  const [overview, setOverview] = useState<SettingsOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewUnavailable, setOverviewUnavailable] = useState(false);
  const [activeModule, setActiveModule] = useState<SettingsModule>("hub");
  const isSuperAdmin = admin?.role === "super_admin";

  useEffect(() => {
    const fetchOverview = async () => {
      if (!isSuperAdmin) {
        setLoadingOverview(false);
        return;
      }

      setLoadingOverview(true);
      setOverviewUnavailable(false);
      try {
        const res = await fetch(`${API_URL}/api/settings/overview`, {
          headers: authHeaders(),
        });

        if (!res.ok) {
          setOverviewUnavailable(true);
          return;
        }

        // Partial or malformed responses fall back to defaults instead of crashing.
        setOverview(toSettingsOverview(await res.json().catch(() => null)));
      } catch (error) {
        console.error("Settings overview error:", error);
        setOverviewUnavailable(true);
      } finally {
        setLoadingOverview(false);
      }
    };

    fetchOverview();
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin && activeModule === "system") {
      setActiveModule("hub");
    }
  }, [isSuperAdmin, activeModule]);

  const reportTypes = overview?.reportTypes ?? [];
  const filterOptions = overview?.filters.statuses ?? DEFAULT_STATUS_OPTIONS;
  const defaultFilter = overview?.filters.defaultStatus ?? "All";
  const defaultStartDate = overview?.filters.defaultStartDate ?? toFirstOfMonth();
  const defaultEndDate = overview?.filters.defaultEndDate ?? toLastOfMonth();
  const pageSize = overview?.filters.pageSize ?? DEFAULT_PAGE_SIZE;
  const visibleSettingsModules = settingsModules.filter(
    (module) => module.id !== "system" || isSuperAdmin,
  );
  const activeModuleConfig = settingsModules.find((module) => module.id === activeModule);

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />

      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          {activeModule === "hub" ? (
            <>
              <div
                className="mb-8 flex flex-row items-end justify-between"
                style={fadeUpStyle(0)}
              >
                <div>
                  <h1 className="text-2xl font-bold text-primary">Settings</h1>
                  <p className="mt-1 max-w-3xl text-secondary">
                    Choose a settings area to manage account access, system health,
                    or website-level configuration.
                  </p>
                </div>
              </div>

              <SettingsHub
                modules={visibleSettingsModules}
                onOpenModule={setActiveModule}
              />
            </>
          ) : null}

          {activeModule === "account" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "Account Settings"}
                description="Everything related to the signed-in admin account is managed here."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={50}>
                <AccountSettingsCard />
              </MotionPanel>
            </>
          ) : null}

          {activeModule === "system" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "System Status"}
                description="Monitor diagnostics, backup health, and export system status reports."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}>
                <div className="mb-6 flex flex-col gap-6 md:flex-row">
                  <div hidden aria-hidden="true">
                    <BackupCard initialStatus={overview?.backup ?? null} initialHealth={overview?.backupHealth} />
                  </div>
                  <ExportCard
                    reportTypes={reportTypes}
                    defaultStartDate={defaultStartDate}
                    defaultEndDate={defaultEndDate}
                  />
                </div>
              </MotionPanel>

              <MotionPanel delayMs={130}>
                <DiagnosticsTable
                  filterOptions={filterOptions}
                  defaultFilter={defaultFilter}
                  pageSize={pageSize}
                />
              </MotionPanel>
            </>
          ) : null}

          {activeModule === "access" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "Access Rules"}
                description="Manage role-gated automation and system access toggles."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}>
                <AccessRulesSettings />
              </MotionPanel>
            </>
          ) : null}

          {activeModule === "about" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "About HAIN"}
                description="Manage app description, support copy, mission text, and public identity notes."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}>
                <StaticSettingsModule
                  title="About HAIN"
                  description="Planned. App description, mission statement, support email, footer copy, and public brand text aren't stored by the server yet, so there is nothing to edit here."
                />
              </MotionPanel>
            </>
          ) : null}

          {activeModule === "content" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "Content Guidelines"}
                description="Manage posting rules, recipe submission rules, and moderation policy copy."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}><PolicyReference legal={false} /></MotionPanel>
            </>
          ) : null}

          {activeModule === "notifications" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "Notifications"}
                description="Manage default notification copy for reports, approvals, password events, and announcements."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}>
                <StaticSettingsModule
                  title="Notifications"
                  description="Planned. Notification templates for reports, approvals, rejections, password events, and announcements aren't stored by the server yet, so there is nothing to edit here."
                />
              </MotionPanel>
            </>
          ) : null}

          {activeModule === "privacy" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "Privacy and Terms"}
                description="Manage privacy policy, terms, account deletion notes, and data request copy."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}><PolicyReference legal /></MotionPanel>
            </>
          ) : null}

          {activeModule === "copy" ? (
            <>
              <ModuleHeader
                title={activeModuleConfig?.title ?? "System Copy"}
                description="Manage reusable labels, empty states, support text, and operational copy."
                onBack={() => setActiveModule("hub")}
              />
              <MotionPanel delayMs={70}>
                <StaticSettingsModule
                  title="System Copy"
                  description="Planned. Reusable labels, empty states, help text, and support messages aren't stored by the server yet, so there is nothing to edit here."
                />
              </MotionPanel>
            </>
          ) : null}

          {loadingOverview ? (
            <p className="mt-4 text-sm text-slate-500">Loading settings configuration...</p>
          ) : null}
          {!loadingOverview && overviewUnavailable ? (
            <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              System settings could not be loaded. Default filters are shown; reports and backups may be unavailable until the server responds.
            </p>
          ) : null}
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default Settings;
