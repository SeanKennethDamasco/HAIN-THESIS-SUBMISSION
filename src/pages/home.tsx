import { Sidebar } from "../components/Sidebar";
import DashboardOverview from "../components/Admin/DashboardOverview";
import UserManagement from "../components/Admin/UserManagement";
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
          <div className="max-w-[1440px] mx-auto p-8">
            {activeView === "dashboard" && <DashboardOverview />}
            {activeView === "users" && <UserManagement />}
          </div>
        </main>
      </div>
    </div>
  );
};

export default home;
