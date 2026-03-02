import React from "react";
import DeletionQueue from "../components/UserManagementComp/DeletionQueue";
import UsersTable from "../components/UserManagementComp/Userstable";

export default function UserManagement() {
  return (
    <div className="bg-[#EEF8F5] font-sans text-slate-800 h-screen flex overflow-hidden">
      <main className="flex-1 flex flex-col h-full overflow-hidden">
        <div className="flex-1  p-6 md:p-8 space-y-8">
          <div className="flex justify-between items-end">
            <div>
              <h1 className="text-2xl font-bold text-[#1B4332]">
                User Management
              </h1>
              <p className="text-[#476C61] mt-1">
                Review, manage, and moderate platform users.
              </p>
            </div>
            <button className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-green-900 transition-colors shadow-lg shadow-green-900/20">
              <span className="material-icons text-sm">person_add</span>
              Add New User
            </button>
          </div>

          {/* Users Table */}
          <UsersTable />

          {/* Deletion Queue */}
          <DeletionQueue />

          {/* Footer */}
          <footer className="mt-12 pt-8 border-t border-slate-200 text-center text-xs text-slate-400 pb-8">
            © 2026 HAIN Platform. Admin Dashboard v0.1. All rights reserved.
          </footer>
        </div>
      </main>
    </div>
  );
}
