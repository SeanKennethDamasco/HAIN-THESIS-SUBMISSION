import React from "react";
import Header from "../components/Header";
import StatsCards from "../components/StatsCard";
import UserGrowthChart from "../components/UserGrowthChart";
import RecipeEngagement from "../components/RecipeEngagement";
import RecentActivity from "../components/RecentActivities";
import PendingRecipesTable from "../components/PendingRecipeTable";
import { useState } from "react";

const DashboardOverview: React.FC = () => {
  return (
    <>
      <main className="flex-1 flex flex-col h-full overflow-hidden relative">
        <Header />

        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          {/* Page Title */}
          <div className="flex justify-between items-end mb-8">
            <div>
              <h1 className="text-2xl font-bold text-primary dark:text-white">
                Dashboard Overview
              </h1>
              <p className="text-secondary dark:text-slate-400 mt-1">
                Welcome back, here's what's happening with HAIN today and
                Tomorrow
              </p>
            </div>
            <button className="flex items-center gap-2 bg-primary-accent text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-orange-600 transition-colors shadow-lg shadow-orange-600/20">
              <span className="material-icons text-sm">download</span>
              Export Report
            </button>
          </div>

          {/* Stats Row */}
          <StatsCards />

          {/* Charts + Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <UserGrowthChart />
              <RecipeEngagement />
            </div>
            <div className="lg:col-span-1">
              <RecentActivity />
            </div>
          </div>

          {/* Pending Recipes Table */}
          <PendingRecipesTable />

          {/* Footer */}
          <footer className="mt-8 pt-8 border-t border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400 pb-4">
            © 2023 HAIN Platform. Admin Dashboard v1.3.
          </footer>
        </div>
      </main>
    </>
  );
};

export default DashboardOverview;
