import { useState } from "react";
import React from "react";

const PostSearchBar: React.FC = () => {
  const [search, setSearch] = useState<string>("");
  const [date, setDate] = useState<string>("");
  const [user, setUser] = useState<string>("");
  const [status, setStatus] = useState<string>("");

  return (
    <div
      className="w-full bg-white p-4 rounded-xl shadow-md 
                    flex flex-col md:flex-row 
                    md:items-center md:justify-between gap-4"
    >
      <div className="w-full md:w-1/2">
        <div className="relative w-full">
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
            search
          </span>

          <input
            type="text"
            placeholder="Search Recipes, Ingredients, or Authors..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg 
               focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="w-full md:w-auto flex flex-col md:flex-row gap-3">
        <select
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-4 py-2 border border-gray-300 rounded-lg 
                     focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">This Day</option>
          <option value="thisWeek">This Week</option>
          <option value="thisMonth">This Month</option>
        </select>

        <select
          value={user}
          onChange={(e) => setUser(e.target.value)}
          className="px-4 py-2 border border-gray-300 rounded-lg 
                     focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Users</option>
          <option value="admin">Admin</option>
          <option value="user">User</option>
        </select>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-4 py-2 border border-gray-300 rounded-lg 
                     focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Status</option>
          <option value="pending">Pending</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>
    </div>
  );
};

export default PostSearchBar;
