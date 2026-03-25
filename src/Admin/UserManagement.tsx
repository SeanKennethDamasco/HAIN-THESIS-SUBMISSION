import { useState } from "react";
import DeletionQueue from "../components/UserManagementComp/DeletionQueue";
import UsersTable from "../components/UserManagementComp/Userstable";
import Footer from "../components/Footer";
import UserStatsCards from "../components/UserManagementComp/UserStatsCards";
import UserSearchBar from "../components/UserManagementComp/UserSearchBar";
import hainLogo from "../assets/HAINLOGOHAIN.png";

export default function UserManagement() {
  // 3. Ito ang "imbakan" ng filter data
  const [filters, setFilters] = useState({
    search: "",
    role: "",
    status: "",
  });

  return (
    <section>
      <div className="bg-[#EEF8F5] font-sans text-slate-800 flex overflow-hidden">
        <main className="flex-1 flex flex-col h-full overflow-hidden">
          <div className="flex-1 p-6 md:p-8 space-y-8">
            <div className="flex justify-between items-end">
              <div>
                <h1 className="text-2xl font-bold text-[#1B4332]">
                  User Management
                </h1>
                <p className="text-[#476C61] mt-1">
                  Review, manage, and moderate platform users.
                </p>
              </div>
            </div>

            <UserStatsCards />

            {/* 4. Dito natin kinukuha ang data mula sa SearchBar */}
            <UserSearchBar
              onFilterChange={(newFilters) => setFilters(newFilters)}
            />

            {/* 5. I-pasa ang 'filters' state sa Table */}
            <UsersTable filters={filters} />

            <DeletionQueue />
          </div>
        </main>
      </div>
      <Footer />
    </section>
  );
}
