import React from "react";
import DeletionQueue from "../components/UserManagementComp/DeletionQueue";
import UsersTable from "../components/UserManagementComp/Userstable";
import Header from "../components/Header";

export default function UserManagement() {
  return (
    <div className="bg-[#EEF8F5] font-sans text-slate-800 h-screen flex overflow-hidden">

      <main className="flex-1 flex flex-col h-full overflow-hidden">
        <Header />

        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-8">
          {/* Page Header */}
          <div className="flex justify-between items-end">
            <div>
              <h1 className="text-2xl font-bold text-[#1B4332]">
                User Management
              </h1>
              <p className="text-[#476C61] mt-1">
                Review, manage, and moderate platform users.
              </p>
            </div>
            <button className="flex items-center gap-2 bg-primary-accent text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-[#EC7F01] transition-colors shadow-lg shadow-[#FFEDD5]/20">
              <span className="material-icons text-sm">person_add</span>
              Add New User
            </button>
          </div>

          {/* Users Table */}
          <UsersTable />

          {/* Deletion Queue */}
          <DeletionQueue />

          {/* Footer */}
          <footer className="pt-8 border-t border-slate-200 text-center text-xs text-slate-400 pb-12">
            © 2023 HAIN Platform. Admin Dashboard v1.4.
          </footer>
        </div>
      </main>
    </div>
  );
}