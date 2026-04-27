import React from "react";
import StatsCards from "../components/DashboardOverview/StatsCard";
import UserTierChart from "../components/DashboardOverview/UserTierChart";
import SystemStatus from "../components/DashboardOverview/SystemStatus";
import ActiveUserTrend from "../components/DashboardOverview/ActiveUserTrend";
import Footer from "../components/Footer";
import { DashboardMotionStyles } from "../components/DashboardOverview/DashboardMotion";

type DashboardTargetView = "users" | "content" | "reports";

const DashboardOverview: React.FC<{
  onNavigate?: (view: DashboardTargetView) => void;
}> = ({ onNavigate }) => {
  return (
    <section>
      <DashboardMotionStyles />
      <main className="flex-1 flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div
            className="flex justify-between items-end mb-8"
            style={{ animation: "dashboardFadeUp 320ms ease-out both" }}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">
                Dashboard Overview
              </h1>
              <p className="text-secondary mt-1">
                Key metrics and system performance metrics.
              </p>
            </div>
            <button className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-green-900 transition-colors shadow-lg shadow-green-900/20">
              <span className="material-icons text-sm">download</span>
              Export Report
            </button>
          </div>

          <StatsCards onNavigate={onNavigate} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <UserTierChart />
            <SystemStatus />
          </div>
          <ActiveUserTrend />
        </div>
      </main>
      <Footer />
    </section>
  );
};

export default DashboardOverview;
