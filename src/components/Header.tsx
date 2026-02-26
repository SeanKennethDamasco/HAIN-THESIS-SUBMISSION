import React from "react";

const Header: React.FC = () => {
  return (
    <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-6 z-10">
      <div className="flex items-center gap-4">
        <button className="md:hidden text-slate-500 hover:text-primary">
          <span className="material-icons">menu</span>
        </button>
        <nav className="hidden sm:flex text-sm font-medium text-slate-500">
          <span className="hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer">
            Admin
          </span>
          <span className="mx-2 text-slate-400">/</span>
          <span className="text-primary font-semibold">Overview</span>
        </nav>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative hidden sm:block">
          <span className="material-icons absolute left-3 top-2.5 text-slate-400 text-lg">
            search
          </span>
          <input
            type="text"
            placeholder="Search users, recipes..."
            className="pl-10 pr-4 py-2 bg-background-light dark:bg-slate-800 border-none rounded-lg text-sm focus:ring-2 focus:ring-primary/50 w-64 placeholder-slate-500 text-slate-700 dark:text-slate-200"
          />
        </div>
        <button className="relative p-2 text-slate-400 hover:text-primary hover:bg-primary/5 rounded-full transition-colors">
          <span className="material-icons">notifications_none</span>
          <span className="absolute top-2 right-2 w-2 h-2 bg-primary-accent rounded-full border-2 border-white dark:border-slate-900" />
        </button>
      </div>
    </header>
  );
};

export default Header;
