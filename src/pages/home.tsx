import Sidebar from "../components/Sidebar";
import DashboardOverview from "../Admin/DashboardOverview";
import UserManagement from "../Admin/UserManagement";
import { useState } from "react";
const home = () => {
  const [activeView, setActiveView] = useState<
    "dashboard" | "users" | "content" | "system" | "analytics"
  >("dashboard");
  return (
    <div className="flex h-screen bg-[#FAF7F2]">
      <Sidebar activeView={activeView} onViewChange={setActiveView} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto">
          {activeView === "dashboard" && <DashboardOverview />}
          {activeView === "users" && <UserManagement />}
        </main>
      </div>
    </div>
  );
};

export default home;
