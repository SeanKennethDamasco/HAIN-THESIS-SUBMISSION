import Sidebar from "../components/Sidebar";
import Header from "../components/Header";
import DashboardOverview from "../Admin/DashboardOverview";
import UserManagement from "../Admin/UserManagement";
import ContentModeration from "../Admin/ContentModeration";
import Reports from "../Admin/Reports";
import Settings from "../Admin/Settings";
import Notifications from "../Admin/Notifications";
import AuditLogs from "../Admin/AuditLogs";
import Recipes from "../Admin/Recipes";
import NotificationModal from "../components/notificationModal";
import { useState, useEffect } from "react";
import type { PostType } from "../components/PostsComponents/PostsNavbar";
import type { DashboardNavigationTarget } from "../components/DashboardOverview/StatsCard";

type ActiveView =
  | "dashboard"
  | "users"
  | "content"
  | "recipes"
  | "reports"
  | "settings"
  | "notifications"
  | "audit";
type ReportView = "posts" | "recipes" | "comments" | "users";
type ReportNavigationTarget = {
  reportView: ReportView;
  reportId?: string;
};
const ACTIVE_VIEW_STORAGE_KEY = "hain-admin-active-view";
const activeViews: ActiveView[] = [
  "dashboard",
  "users",
  "content",
  "recipes",
  "reports",
  "settings",
  "notifications",
  "audit",
];

const pageTitles: Record<string, string> = {
  dashboard: "HAIN Admin - Overview",
  users: "HAIN Admin - Users",
  content: "HAIN Admin - Content Moderation",
  recipes: "HAIN Admin - Recipes",
  reports: "HAIN Admin - Reports",
  settings: "HAIN Admin - Settings",
  notifications: "HAIN Admin - Notifications",
  audit: "HAIN Admin - Audit Logs",
};

const getSavedActiveView = (): ActiveView => {
  const savedView = localStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
  return activeViews.includes(savedView as ActiveView)
    ? (savedView as ActiveView)
    : "dashboard";
};

const Home = () => {
  const [activeView, setActiveView] = useState<ActiveView>(getSavedActiveView);
  const [subView, setSubView] = useState("");
  const [notifModal, setNotifModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contentInitialType, setContentInitialType] = useState<PostType>("standard");
  const [reportsInitialView, setReportsInitialView] = useState<ReportView>("posts");
  const [reportsInitialReportId, setReportsInitialReportId] = useState<string | undefined>();
  const [reportsNavigationKey, setReportsNavigationKey] = useState(0);

  useEffect(() => {
    document.title = pageTitles[activeView];
    localStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, activeView);
  }, [activeView]);

  const handleViewChange = (view: ActiveView) => {
    setNotifModal(false);
    setSubView("");
    setActiveView(view);
  };

  const handleDashboardNavigate = (target: DashboardNavigationTarget) => {
    setNotifModal(false);

    if (target.view === "settings") {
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
          {activeView === "dashboard" && (
            <DashboardOverview onNavigate={handleDashboardNavigate} />
          )}
          {activeView === "users" && <UserManagement />}
          {activeView === "content" && (
            <ContentModeration initialType={contentInitialType} />
          )}
          {activeView === "recipes" && <Recipes />}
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
