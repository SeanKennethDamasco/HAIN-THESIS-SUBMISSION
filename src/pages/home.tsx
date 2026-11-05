import Sidebar from "../components/Sidebar";
import Header from "../components/Header";
import NotificationModal from "../components/notificationModal";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { PostType } from "../components/PostsComponents/PostsNavbar";
import type { DashboardNavigationTarget } from "../components/DashboardOverview/StatsCard";
import ErrorBoundary from "../components/ErrorBoundary";
import { useAuth } from "../context/AuthContext";

const DashboardOverview = lazy(() => import("../Admin/DashboardOverview"));
const SystemHealth = lazy(() => import("../Admin/SystemHealth"));
const UserManagement = lazy(() => import("../Admin/UserManagement"));
const ContentModeration = lazy(() => import("../Admin/ContentModeration"));
const Reports = lazy(() => import("../Admin/Reports"));
const Settings = lazy(() => import("../Admin/Settings"));
const Notifications = lazy(() => import("../Admin/Notifications"));
const AuditLogs = lazy(() => import("../Admin/AuditLogs"));
const Recipes = lazy(() => import("../Admin/Recipes"));
const Ads = lazy(() => import("../Admin/Ads"));
const AdminManagement = lazy(() => import("../Admin/AdminManagement"));

type ActiveView =
  | "dashboard"
  | "mobileHealth"
  | "users"
  | "content"
  | "recipes"
  | "ads"
  | "reports"
  | "settings"
  | "notifications"
  | "audit"
  | "admins";
type ReportView = "posts" | "recipes" | "comments" | "users";
type ReportNavigationTarget = {
  reportView: ReportView;
  reportId?: string;
};
const ACTIVE_VIEW_STORAGE_KEY = "hain-admin-active-view";
const activeViews: ActiveView[] = [
  "dashboard",
  "mobileHealth",
  "users",
  "content",
  "recipes",
  "ads",
  "reports",
  "settings",
  "notifications",
  "audit",
  "admins",
];

const viewRoles: Record<ActiveView, string[]> = {
  dashboard: ["super_admin", "admin"],
  mobileHealth: ["super_admin", "admin"],
  users: ["super_admin", "admin"],
  content: ["super_admin", "admin", "moderator"],
  recipes: ["super_admin", "admin"],
  ads: ["super_admin", "admin"],
  reports: ["super_admin", "admin", "moderator"],
  settings: ["super_admin", "admin", "moderator"],
  notifications: ["super_admin", "admin", "moderator"],
  audit: ["super_admin"],
  admins: ["super_admin"],
};

const getDefaultViewForRole = (role?: string): ActiveView => {
  if (role === "moderator") return "content";
  return "dashboard";
};

const pageTitles: Record<string, string> = {
  dashboard: "HAIN Admin - Overview",
  mobileHealth: "HAIN Admin - System Health",
  users: "HAIN Admin - Users",
  content: "HAIN Admin - Content Moderation",
  recipes: "HAIN Admin - Recipes",
  ads: "HAIN Admin - Ads",
  reports: "HAIN Admin - Reports",
  settings: "HAIN Admin - Settings",
  notifications: "HAIN Admin - Notifications",
  audit: "HAIN Admin - Audit Logs",
  admins: "HAIN Admin - Admin Management",
};

const getSavedActiveView = (): ActiveView => {
  const savedView = localStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
  return activeViews.includes(savedView as ActiveView)
    ? (savedView as ActiveView)
    : "dashboard";
};

const Home = () => {
  const { admin } = useAuth();
  const [activeView, setActiveView] = useState<ActiveView>(getSavedActiveView);
  const [subView, setSubView] = useState("");
  const [notifModal, setNotifModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contentInitialType, setContentInitialType] = useState<PostType>("standard");
  const [reportsInitialView, setReportsInitialView] = useState<ReportView>("posts");
  const [reportsInitialReportId, setReportsInitialReportId] = useState<string | undefined>();
  const [reportsNavigationKey, setReportsNavigationKey] = useState(0);

  const canAccessView = useCallback(
    (view: ActiveView) => Boolean(admin?.role && viewRoles[view].includes(admin.role)),
    [admin],
  );

  useEffect(() => {
    document.title = pageTitles[activeView];
    localStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, activeView);
  }, [activeView]);

  useEffect(() => {
    if (admin?.role && !canAccessView(activeView)) {
      setSubView("");
      setActiveView(getDefaultViewForRole(admin.role));
    }
  }, [admin?.role, activeView, canAccessView]);

  const handleViewChange = (view: ActiveView) => {
    if (!canAccessView(view)) {
      setSubView("");
      setActiveView(getDefaultViewForRole(admin?.role));
      return;
    }

    setNotifModal(false);
    setSubView("");
    setActiveView(view);
  };

  const handleDashboardNavigate = (target: DashboardNavigationTarget) => {
    setNotifModal(false);

    if (target.view === "settings") {
      if (!canAccessView("settings")) {
        setActiveView(getDefaultViewForRole(admin?.role));
        return;
      }
      setSubView("");
      setActiveView("settings");
      return;
    }

    if (target.view === "content") {
      setContentInitialType(target.type);
      setSubView(target.type);
      setActiveView("content");
      return;
    }

    if (target.view === "reports") {
      setReportsInitialView(target.reportView);
      setSubView(target.reportView);
      setActiveView("reports");
      return;
    }

    setSubView("");
    setActiveView(target.view);
  };

  const handleReportNavigate = ({ reportView, reportId }: ReportNavigationTarget) => {
    if (!canAccessView("reports")) {
      setActiveView(getDefaultViewForRole(admin?.role));
      return;
    }

    setNotifModal(false);
    setReportsInitialView(reportView);
    setReportsInitialReportId(reportId);
    setReportsNavigationKey((key) => key + 1);
    setSubView(reportView);
    setActiveView("reports");
  };

  return (
    <div className="flex h-screen bg-[#EEF8F5]">
      <Sidebar
        activeView={activeView}
        onViewChange={handleViewChange}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <Header
          activeView={activeView}
          subView={subView}
          onBellClick={() => setNotifModal((prev) => !prev)}
          onMenuClick={() => setSidebarOpen((prev) => !prev)}
        />
        <main className="flex-1 overflow-y-auto">
          {/* Keyed by view so leaving a crashed page clears its error state. */}
          <ErrorBoundary key={activeView} label={pageTitles[activeView]?.replace("HAIN Admin - ", "") ?? "This page"}>
          <Suspense
            fallback={
              <div className="grid min-h-full place-items-center p-8 text-sm font-medium text-secondary">
                Loading workspace…
              </div>
            }
          >
          {activeView === "dashboard" && (
            <DashboardOverview onNavigate={handleDashboardNavigate} />
          )}
          {activeView === "mobileHealth" && (
            <SystemHealth onNavigate={handleDashboardNavigate} />
          )}
          {activeView === "users" && <UserManagement />}
          {activeView === "content" && (
            <ContentModeration initialType={contentInitialType} />
          )}
          {activeView === "recipes" && <Recipes />}
          {activeView === "ads" && <Ads />}
          {activeView === "reports" && (
            <Reports
              initialView={reportsInitialView}
              initialReportId={reportsInitialReportId}
              navigationKey={reportsNavigationKey}
              onSubViewChange={setSubView}
            />
          )}
          {activeView === "settings" && <Settings />}
          {activeView === "notifications" && (
            <Notifications
              onViewReport={(reportView, reportId) =>
                handleReportNavigate({ reportView: reportView as ReportView, reportId })
              }
            />
          )}
          {activeView === "audit" && <AuditLogs />}
          {activeView === "admins" && <AdminManagement />}
          </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {notifModal && (
        <NotificationModal
          onClose={() => setNotifModal(false)}
          onViewAll={() => {
            setNotifModal(false);
            handleViewChange("notifications");
          }}
          onViewReport={(reportView, reportId) =>
            handleReportNavigate({ reportView, reportId })
          }
        />
      )}
    </div>
  );
};

export default Home;
