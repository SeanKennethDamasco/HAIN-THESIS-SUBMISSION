import React from "react";
import Header from "../components/Header";
import StatsCards from "../components/DashboardOverview/StatsCard";
import UserTierChart from "../components/DashboardOverview/UserTierChart";
import SystemStatus from "../components/DashboardOverview/SystemStatus";

const DashboardOverview: React.FC = () => {
  return (
    <main className="flex-1 flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
      <Header />

      <div className="flex-1 overflow-y-auto p-6 md:p-8">
        {/* Page Title */}
        <div className="flex justify-between items-end mb-8">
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

        {/* Stats Cards */}
        <StatsCards />

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <UserTierChart />
          <SystemStatus />
        </div>

        {/* Footer */}
        <footer className="mt-12 pt-8 border-t border-slate-200 text-center text-xs text-slate-400 pb-8">
          © 2026 HAIN Platform. Admin Dashboard v0.1. All rights reserved.
        </footer>
      </div>
    </main>
  );
};

export default DashboardOverview;
