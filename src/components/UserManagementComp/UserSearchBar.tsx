import { useState, useEffect } from "react";
import React from "react";
import { MotionPanel } from "../DashboardOverview/DashboardMotion";

interface UserSearchBarProps {
  onFilterChange: (filters: {
    search: string;
    status: string;
    tier: string;
    tierSort: string;
    dateFrom: string;
    dateTo: string;
  }) => void;
}

const UserSearchBar: React.FC<UserSearchBarProps> = ({ onFilterChange }) => {
  const [search, setSearch] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [tier, setTier] = useState<string>("");
  const [tierSort, setTierSort] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  useEffect(() => {
    onFilterChange({ search, status, tier, tierSort, dateFrom, dateTo });
  }, [search, status, tier, tierSort, dateFrom, dateTo, onFilterChange]);

  const Label = ({ children }: { children: React.ReactNode }) => (
    <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 ml-0.5">
      {children}
    </span>
  );

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setTier("");
    setTierSort("");
    setDateFrom("");
    setDateTo("");
  };

  return (
    <MotionPanel
      delayMs={280}
      className="w-full bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-6"
    >
      <div
        className="grid items-end gap-3 overflow-x-auto hide-scrollbar"
        style={{
          gridTemplateColumns:
            "minmax(180px,1fr) minmax(300px,1.25fr) minmax(120px,0.5fr) minmax(110px,0.45fr) minmax(135px,0.55fr) 40px",
          minWidth: "980px",
        }}
      >
        <div className="min-w-0">
          <Label>Search</Label>
          <div className="relative group">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-lg pointer-events-none group-focus-within:text-primary transition-colors">
              search
            </span>
            <input
              type="text"
              placeholder="Search for name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full pl-10 pr-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-primary focus:bg-white text-sm transition-all"
            />
          </div>
        </div>

        <div className="min-w-0">
          <Label>Joined Date</Label>
          <div className="flex h-10 items-center gap-1.5 overflow-hidden bg-slate-50 border border-slate-200 rounded-lg px-2.5">
            <span className="text-[10px] font-black text-slate-300">From</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-w-[7.4rem] flex-1 bg-transparent text-xs text-slate-600 focus:outline-none cursor-pointer uppercase"
            />
            <span className="text-[10px] font-black text-slate-300">To</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="min-w-[7.4rem] flex-1 bg-transparent text-xs text-slate-600 focus:outline-none cursor-pointer uppercase"
            />
          </div>
        </div>

        <div className="min-w-0">
          <Label>Status</Label>
          <div className="relative">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-10 w-full pl-3 pr-8 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-primary focus:bg-white text-sm text-slate-600 cursor-pointer font-medium appearance-none"
            >
              <option value="">All Status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="banned">Banned</option>
              <option value="pending_deletion">Pending Deletion</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
            <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-lg">
              expand_more
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <Label>Tier</Label>
          <div className="relative">
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="h-10 w-full pl-3 pr-8 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-primary focus:bg-white text-sm text-slate-600 cursor-pointer font-medium appearance-none"
            >
              <option value="">All Tiers</option>
              <option value="free">Free</option>
              <option value="basic">Basic</option>
              <option value="premium">Premium</option>
            </select>
            <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-lg">
              expand_more
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <Label>Tier Sort</Label>
          <div className="relative">
            <select
              value={tierSort}
              onChange={(e) => setTierSort(e.target.value)}
              className="h-10 w-full pl-3 pr-8 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-primary focus:bg-white text-sm text-slate-600 cursor-pointer font-medium appearance-none"
            >
              <option value="">Newest First</option>
              <option value="asc">Free to Premium</option>
              <option value="desc">Premium to Free</option>
            </select>
            <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-lg">
              expand_more
            </span>
          </div>
        </div>

        <div className="flex items-end justify-end">
          <button
            onClick={resetFilters}
            className="flex h-10 w-10 items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-all duration-200 active:scale-95"
            title="Clear Filters"
          >
            <span className="material-symbols-outlined text-[22px]">
              restart_alt
            </span>
          </button>
        </div>
      </div>
    </MotionPanel>
  );
};

export default UserSearchBar;
