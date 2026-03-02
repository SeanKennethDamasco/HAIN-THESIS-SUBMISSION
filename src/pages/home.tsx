import Sidebar from "../components/Sidebar";
import Header from "../components/Header"; // ← add import
import DashboardOverview from "../Admin/DashboardOverview";
import UserManagement from "../Admin/UserManagement";
import ContentModeration from "../Admin/ContentModeration";
import Reports from "../Admin/Reports";
import Settings from "../Admin/Settings";
import { useState, useEffect } from "react";

const pageTitles: Record<string, string> = {
  dashboard: "HAIN Admin - Overview",
  users: "HAIN Admin - Users",
  content: "HAIN Admin - Content Moderation",
  reports: "HAIN Admin - Reports",
  settings: "HAIN Admin - Settings",
};

const home = () => {
  const [activeView, setActiveView] = useState<
    "dashboard" | "users" | "content" | "reports" | "settings"
  >("dashboard");

  useEffect(() => {
    document.title = pageTitles[activeView];
  }, [activeView]);

  return (
    <div className="flex h-screen bg-[#FAF7F2]">
      <Sidebar activeView={activeView} onViewChange={setActiveView} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <Header activeView={activeView} />
        <main className="flex-1 overflow-y-auto">
          {activeView === "dashboard" && <DashboardOverview />}
          {activeView === "users" && <UserManagement />}
          {activeView === "content" && <ContentModeration />}
          {activeView === "reports" && <Reports />}
          {activeView === "settings" && <Settings />}
        </main>
      </div>
    </div>
  );
};

export default home;
