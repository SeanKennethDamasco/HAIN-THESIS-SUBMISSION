import { useState, useCallback } from "react";
import DeletionQueue from "../components/UserManagementComp/DeletionQueue";
import UsersTable from "../components/UserManagementComp/Userstable";
import Footer from "../components/Footer";
import UserStatsCards from "../components/UserManagementComp/UserStatsCards";
import UserSearchBar from "../components/UserManagementComp/UserSearchBar";

export default function UserManagement() {
  const [filters, setFilters] = useState({
    search: "",
    status: "",
    dateFrom: "",
    dateTo: "",
  });

  const handleFilterChange = useCallback(
    (newFilters: {
      search: string;
      status: string;
      dateFrom: string;
      dateTo: string;
    }) => {
      setFilters(newFilters);
    },
    [],
  );

  return (
    <section>
      <main className="flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="flex justify-between items-end mb-8">
            <div>
              <h1 className="text-2xl font-bold text-primary">
                User Management
              </h1>
              <p className="text-secondary mt-1">
                Review, manage, and moderate platform users.
              </p>
            </div>
          </div>

          <UserStatsCards />

          <UserSearchBar onFilterChange={handleFilterChange} />

          <UsersTable filters={filters} />
          <DeletionQueue />
        </div>
      </main>
      <Footer />
    </section>
  );
}
