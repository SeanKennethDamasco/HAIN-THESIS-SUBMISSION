import React from "react";

const StatsCards: React.FC = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
      {/* Total Registered Users */}
      <div className="bg-primary rounded-xl p-6 text-white shadow-xl shadow-primary/20 relative overflow-hidden group">
        <div className="absolute right-0 top-0 p-4 opacity-10 group-hover:scale-110 transition-transform duration-500">
          <span className="material-icons text-9xl">groups</span>
        </div>
        <div className="relative z-10">
          <div className="flex justify-between items-start">
            <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
              <span className="material-icons text-white">people_outline</span>
            </div>
            <span className="bg-white/20 px-2 py-1 rounded text-xs font-medium flex items-center gap-1 backdrop-blur-sm">
              <span className="material-icons text-xs">trending_up</span> 12%
            </span>
          </div>
          <h3 className="mt-4 text-3xl font-bold">12,450</h3>
          <p className="text-white/80 text-sm font-medium">
            Total Registered Users
          </p>
        </div>
      </div>

      {/* Active Meal Plans */}
      <div className="bg-card-light dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-6 shadow-sm relative overflow-hidden group">
        <div className="absolute right-[-20px] top-[-20px] w-32 h-32 bg-primary/5 dark:bg-primary/20 rounded-full blur-3xl opacity-50" />
        <div className="relative z-10">
          <div className="flex justify-between items-start">
            <div className="p-2 bg-white dark:bg-slate-700/50 rounded-lg shadow-sm">
              <span className="material-icons text-secondary dark:text-primary-accent">
                calendar_view_day
              </span>
            </div>
            <span className="bg-secondary/10 text-secondary dark:text-green-400 px-2 py-1 rounded text-xs font-medium flex items-center gap-1">
              <span className="material-icons text-xs">arrow_upward</span> 5%
            </span>
          </div>
          <h3 className="mt-4 text-3xl font-bold text-primary dark:text-white">
            3,200
          </h3>
          <p className="text-secondary dark:text-slate-400 text-sm font-medium">
            Active Meal Plans
          </p>
        </div>
      </div>

      {/* Recipe Submissions */}
      <div className="bg-card-light dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-6 shadow-sm relative overflow-hidden">
        <div className="absolute right-[-20px] top-[-20px] w-32 h-32 bg-primary-accent/10 rounded-full blur-3xl opacity-50" />
        <div className="relative z-10">
          <div className="flex justify-between items-start">
            <div className="p-2 bg-white dark:bg-slate-700/50 rounded-lg shadow-sm">
              <span className="material-icons text-secondary dark:text-primary-accent">
                post_add
              </span>
            </div>
            <span className="bg-primary-accent/10 text-primary-accent px-2 py-1 rounded text-xs font-medium flex items-center gap-1">
              Needs Review
            </span>
          </div>
          <h3 className="mt-4 text-3xl font-bold text-primary dark:text-white">
            45
          </h3>
          <p className="text-secondary dark:text-slate-400 text-sm font-medium">
            Recipe Submissions
          </p>
        </div>
      </div>
    </div>
  );
};

export default StatsCards;
