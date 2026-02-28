import Sidebar from "../components/Sidebar";
import DashboardOverview from "../Admin/DashboardOverview";
import UserManagement from "../Admin/UserManagement";
import { useState, useEffect } from "react";
import Posts from "../Admin/Posts";
import Reports from "../Admin/Reports";
import Settings from "../Admin/Settings";

const pageTitles: Record<string, string> = {
  loginPage: "HAIN Admin - Login",
  dashboard: "HAIN Admin - Overview",
  users: "HAIN Admin - Users",
  posts: "HAIN Admin - Recipes & Posts",
  reports: "HAIN Admin - Reports",
  settings: "HAIN Admin - Settings",
};

const home = () => {
  const [activeView, setActiveView] = useState<
    "dashboard" | "users" | "posts" | "reports" | "settings"
  >("dashboard");
  useEffect(() => {
    document.title = pageTitles[activeView];
  }, [activeView]);
  return (
    <div className="flex h-screen bg-[#FAF7F2]">
      <Sidebar activeView={activeView} onViewChange={setActiveView} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto">
          {activeView === "dashboard" && <DashboardOverview />}
          {activeView === "users" && <UserManagement />}
          {activeView === "posts" && <Posts />}
          {activeView === "reports" && <Reports />}
          {activeView === "settings" && <Settings />}
        </main>
      </div>
    </div>
  );
};

export default home;
