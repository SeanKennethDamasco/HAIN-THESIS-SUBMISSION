import Sidebar from "../components/Sidebar";
import Header from "../components/Header";
import DashboardOverview from "../Admin/DashboardOverview";
import UserManagement from "../Admin/UserManagement";
import ContentModeration from "../Admin/ContentModeration";
import Reports from "../Admin/Reports";
import Settings from "../Admin/Settings";
import Notifications from "../Admin/Notifications";
import NotificationModal from "../components/notificationModal";
import { useState, useEffect } from "react";

type ActiveView = "dashboard" | "users" | "content" | "reports" | "settings" | "notifications";

const pageTitles: Record<string, string> = {
  dashboard: "HAIN Admin - Overview",
  users: "HAIN Admin - Users",
  content: "HAIN Admin - Content Moderation",
  reports: "HAIN Admin - Reports",
  settings: "HAIN Admin - Settings",
  notifications: "HAIN Admin - Notifications",
};

const home = () => {
  const [activeView, setActiveView] = useState<ActiveView>("dashboard");
  const [subView, setSubView] = useState("")
  const [notifModal, setNotifModal] = useState(false)

  useEffect(() => {
    document.title = pageTitles[activeView];
  }, [activeView]);

  const handleViewChange = (view: string) => {
    setNotifModal(false)
    setSubView("")
    setActiveView(view as ActiveView)
  }

  return (
    <div className="flex h-screen bg-[#EEF8F5]">
      <Sidebar activeView={activeView} onViewChange={handleViewChange} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header
          activeView={activeView}
          subView={subView}
          onBellClick={() => setNotifModal((prev) => !prev)}
        />
        <main className="flex-1 overflow-y-auto">
          {activeView === "dashboard" && <DashboardOverview />}
          {activeView === "users" && <UserManagement />}
          {activeView === "content" && <ContentModeration />}
          {activeView === "reports" && <Reports onSubViewChange={setSubView} />}
          {activeView === "settings" && <Settings />}
          {activeView === "notifications" && <Notifications />}
        </main>
      </div>

      {notifModal && (
        <NotificationModal
          onClose={() => setNotifModal(false)}
          onViewAll={() => {
            setNotifModal(false)
            setActiveView("notifications")
          }}
        />
      )}
    </div>
  );
};

export default home;