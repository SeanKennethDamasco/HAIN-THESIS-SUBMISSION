import React, { useMemo, useState } from "react";

type UserStatus = "Active" | "Banned" | "Suspended";
type UserRole = "Admin" | "User";

interface User {
  id: string;
  name: string;
  email: string;
  avatar: string;
  role: UserRole;
  status: UserStatus;
  joinedDate: string;
}

interface UsersTableProps {
  filters: {
    search: string;
    role: string;
    status: string;
  };
}

const USERS: User[] = [
  {
    id: "1",
    name: "Maria Santos",
    email: "maria.s@example.com",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuC_92vffIqcCITPqbrCavR6vmuUdTOQNljbjYN_HDDENxOE2yzzfcrEEH3aCrXUcIEGPKeiSHPSa-PwHngYOUS-VRcbGMaU8bwd7rznRc7CGLQJyEpg8ISfEADkK86MQXrTERJ4N4ck1lFNtJHFwfwptLVbtry5WddsVdhoxXyu3dwYiyrcgIF0Of_-Tcai4xzLd9yubpNy_ji8Dv6Y8fopShlDc_Sj_m-TPwaS60UfRLDNRs9mVA8HaF6b1IYBDt1VOoucjz4NnQ",
    role: "Admin",
    status: "Active",
    joinedDate: "Jan 12, 2024",
  },
  {
    id: "2",
    name: "Rafael Cruz",
    email: "rafa.cruz@gmail.com",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCJm3lYQyVOGxZrPhw0N-SSDaSynXVn3nBSOacUqiUJooUwg3iZ8BfSwXauMc19Oz5vD7CZrau7u4Vb9SIlu_ThglepIx7yFQHiMyqw3uMmF5wdNNIB3wgEr24P8c1oJpZCmSZPuoVB3jC_RKqWuI2sFlYoWIsfigDDP-GCE0irVMo7aIE8XKQtGL6cSjKrhWr_JFJrtC2baCCurYjm6DrzN-xZw4sFFhCeANN-TOLStjAfAnhzQvPTRrgZ99IQrrytYCk3rFqaEw",
    role: "User",
    status: "Active",
    joinedDate: "Feb 05, 2024",
  },
  {
    id: "3",
    name: "Elena Gomez",
    email: "elena_g@provider.net",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCwjJ5o6zOFjedJssx_UgZ9c9iOfeMkmGhCpApuz35JPyptSNnMvHFo9sE07awp7f0fuN0iMFtB6otl9mFuuhZ5Qnb9w7WkHB-olRx7b2eZ_O43OXUn5VyD2WH4o3UafISlAAjSEeFm-_S4_QTKWsjBSBX5jGxYqklAeUegLLrr5ndvGREIm_m0Vsjc0FGmIZCoG4r8KTMO6eKQqR_D7SQ67390iQTBw-oy8LbtWQ2nzZtU0KJkOltzrwKZVWLR45QdXqBN8XsarQ",
    role: "User",
    status: "Banned",
    joinedDate: "Nov 22, 2023",
  },
  {
    id: "4",
    name: "Juan Dela Cruz",
    email: "juan.dc@example.com",
    avatar: "http://googleusercontent.com/profile/picture/3",
    role: "User",
    status: "Suspended",
    joinedDate: "Mar 10, 2024",
  },
  {
    id: "5",
    name: "Liza Soberano",
    email: "liza.s@gmail.com",
    avatar: "http://googleusercontent.com/profile/picture/4",
    role: "Admin",
    status: "Active",
    joinedDate: "Dec 15, 2023",
  },
  {
    id: "6",
    name: "Enrique Gil",
    email: "enrique.g@provider.net",
    avatar: "http://googleusercontent.com/profile/picture/5",
    role: "User",
    status: "Active",
    joinedDate: "Jan 20, 2024",
  },
  {
    id: "7",
    name: "Kathryn Bernardo",
    email: "kath.b@example.com",
    avatar: "http://googleusercontent.com/profile/picture/6",
    role: "User",
    status: "Active",
    joinedDate: "Feb 14, 2024",
  },
  {
    id: "8",
    name: "Daniel Padilla",
    email: "dj.p@gmail.com",
    avatar: "http://googleusercontent.com/profile/picture/7",
    role: "User",
    status: "Banned",
    joinedDate: "Oct 05, 2023",
  },
];

function RoleBadge({ role }: { role: UserRole }) {
  if (role === "Admin") {
    return (
      <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold uppercase tracking-wider">
        Admin
      </span>
    );
  }
  return (
    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
      User
    </span>
  );
}

function StatusBadge({ status }: { status: UserStatus }) {
  if (status === "Active") {
    return (
      <div className="flex items-center gap-1.5 text-green-600 font-medium text-xs">
        <span className="w-2 h-2 bg-green-500 rounded-full"></span>
        Active
      </div>
    );
  }
  if (status === "Banned") {
    return (
      <div className="flex items-center gap-1.5 text-red-600 font-medium text-xs">
        <span className="w-2 h-2 bg-red-500 rounded-full"></span>
        Banned
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 text-yellow-600 font-medium text-xs">
      <span className="w-2 h-2 bg-yellow-500 rounded-full"></span>
      Suspended
    </div>
  );
}

function ActionButtons({ status }: { status: UserStatus }) {
  if (status === "Banned") {
    return (
      <div className="flex justify-end gap-2">
        <button className="px-3 py-1.5 text-xs font-bold text-green-600 hover:bg-green-50 border border-green-200 rounded transition-colors">
          Unban
        </button>
        <button
          disabled
          className="px-3 py-1.5 text-xs font-bold text-slate-400 cursor-not-allowed border border-slate-200 rounded"
        >
          Actions
        </button>
      </div>
    );
  }
  return (
    <div className="flex justify-end gap-2">
      <button className="px-3 py-1.5 text-xs font-bold text-[#D97706] hover:bg-orange-50 border border-[#D97706]/20 rounded transition-colors">
        Suspend
      </button>
      <button className="px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 border border-red-200 rounded transition-colors">
        Ban
      </button>
    </div>
  );
}

export default function UsersTable({ filters }: UsersTableProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 7;

  const filteredUsers = useMemo(() => {
    setCurrentPage(1);
    return USERS.filter((user) => {
      const matchesSearch =
        user.name.toLowerCase().includes(filters.search.toLowerCase()) ||
        user.email.toLowerCase().includes(filters.search.toLowerCase());

      const matchesRole =
        filters.role === "" ||
        user.role.toLowerCase() === filters.role.toLowerCase();

      const matchesStatus =
        filters.status === "" ||
        user.status.toLowerCase() === filters.status.toLowerCase();

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [filters]);

  const totalPages = Math.ceil(filteredUsers.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedUsers = filteredUsers.slice(
    startIndex,
    startIndex + itemsPerPage,
  );

  return (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                User
              </th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Role
              </th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Status
              </th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Joined Date
              </th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">
                Action Controls
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedUsers.length > 0 ? (
              paginatedUsers.map((user) => (
                <tr
                  key={user.id}
                  className="hover:bg-slate-50/50 transition-colors"
                >
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={user.avatar}
                        alt={user.name}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                      <div>
                        <p className="text-sm font-bold text-slate-800">
                          {user.name}
                        </p>
                        <p className="text-xs text-slate-500">{user.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <RoleBadge role={user.role} />
                  </td>
                  <td className="px-6 py-4">
                    <StatusBadge status={user.status} />
                  </td>
                  <td className="px-6 py-4 text-xs text-slate-500 font-medium">
                    {user.joinedDate}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <ActionButtons status={user.status} />
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={5}
                  className="px-6 py-10 text-center text-slate-500 text-sm"
                >
                  No users found matching your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-between">
        <p className="text-sm text-[#476C61]">
          Showing {filteredUsers.length > 0 ? startIndex + 1 : 0}–
          {Math.min(startIndex + itemsPerPage, filteredUsers.length)} of{" "}
          {filteredUsers.length} users
        </p>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
            disabled={currentPage === 1}
            className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-base">
              chevron_left
            </span>
          </button>

          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
            <button
              key={page}
              onClick={() => setCurrentPage(page)}
              className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                currentPage === page
                  ? "bg-[#1B4332] text-white"
                  : "text-slate-600 hover:bg-slate-50 border border-transparent hover:border-slate-200"
              }`}
            >
              {page}
            </button>
          ))}

          <button
            onClick={() =>
              setCurrentPage((prev) => Math.min(prev + 1, totalPages))
            }
            disabled={currentPage === totalPages || totalPages === 0}
            className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-base">
              chevron_right
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
