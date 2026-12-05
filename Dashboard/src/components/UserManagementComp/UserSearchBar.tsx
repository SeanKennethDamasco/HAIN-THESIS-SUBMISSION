import { useState, useEffect } from "react";
import React from "react";
import { MotionPanel } from "../DashboardOverview/DashboardMotion";
import { USER_TIER_FILTER_OPTIONS } from "./userListData";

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
    <span className="mb-1 ml-0.5 block text-xs font-bold text-slate-500">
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
      className="mb-6 w-full rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1.45fr)_minmax(7.5rem,0.6fr)_minmax(7.5rem,0.55fr)_minmax(8.5rem,0.65fr)_2.75rem]">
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
            className="min-h-11 w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-10 pr-3 text-sm transition-colors focus:bg-white"
            />
          </div>
        </div>

        <div className="min-w-0">
          <Label>Joined Date</Label>
          <div className="flex min-h-11 items-center gap-1.5 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5">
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
              className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-sm font-medium text-slate-600 transition-colors focus:bg-white"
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
              aria-label="Tier"
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-sm font-medium text-slate-600 transition-colors focus:bg-white"
            >
              {USER_TIER_FILTER_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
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
              className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-sm font-medium text-slate-600 transition-colors focus:bg-white"
            >
              <option value="">Newest First</option>
              <option value="asc">Free to Pro</option>
              <option value="desc">Pro to Free</option>
            </select>
            <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-lg">
              expand_more
            </span>
          </div>
        </div>

        <div className="flex items-end justify-end md:col-span-2 xl:col-span-1">
          <button
            onClick={resetFilters}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 active:translate-y-px"
            aria-label="Clear user filters"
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
