import { useState, useCallback } from "react";
import DeletionQueue from "../components/UserManagementComp/DeletionQueue";
import UsersTable from "../components/UserManagementComp/Userstable";
import Footer from "../components/Footer";
import UserStatsCards from "../components/UserManagementComp/UserStatsCards";
import UserSearchBar from "../components/UserManagementComp/UserSearchBar";
import { DashboardMotionStyles } from "../components/DashboardOverview/DashboardMotion";

export default function UserManagement() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [filters, setFilters] = useState({
    search: "",
    status: "",
    tier: "",
    tierSort: "",
    dateFrom: "",
    dateTo: "",
  });

  const handleFilterChange = useCallback(
    (newFilters: {
      search: string;
      status: string;
      tier: string;
      tierSort: string;
      dateFrom: string;
      dateTo: string;
    }) => {
      setFilters(newFilters);
    },
    [],
  );

  const triggerStatsUpdate = () => {
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <section>
      <DashboardMotionStyles />
      <main className="relative flex h-full flex-col overflow-hidden bg-[var(--hain-paper)]">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
            style={{ animation: "dashboardFadeUp 320ms ease-out both" }}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Users</h1>
              <p className="mt-1 max-w-[65ch] text-secondary">
                Find accounts, understand their current status, and apply moderation actions deliberately.
              </p>
            </div>
          </div>

          <UserStatsCards refreshTrigger={refreshKey} />

          <UserSearchBar onFilterChange={handleFilterChange} />

          <UsersTable filters={filters} onActionSuccess={triggerStatsUpdate} />

          <DeletionQueue />
        </div>
      </main>
      <Footer />
    </section>
  );
}
