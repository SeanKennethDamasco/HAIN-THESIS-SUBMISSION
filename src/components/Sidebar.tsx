import React from "react";

type ActiveView = "dashboard" | "users" | "content" | "system" | "analytics";

interface SidebarProps {
  activeView: ActiveView;
  onViewChange: (view: ActiveView) => void;
}

interface NavItem {
  icon: string;
  label: string;
  view: ActiveView;
  badge?: string;
}

const managementItems: NavItem[] = [
  { icon: "people", label: "Users", view: "users" },
  { icon: "restaurant_menu", label: "Recipes", view: "content", badge: "12" },
  { icon: "calendar_today", label: "Meal Plans", view: "analytics" },
];

const systemItems: NavItem[] = [
  { icon: "analytics", label: "Reports", view: "analytics" },
  { icon: "shield", label: "Moderation", view: "system" },
  { icon: "settings", label: "Settings", view: "system" },
];

const Sidebar: React.FC<SidebarProps> = ({ activeView, onViewChange }) => {
  const navLinkClass = (view: ActiveView) =>
    `flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors cursor-pointer group w-full text-left ${
      activeView === view
        ? "bg-white/10 text-white font-medium"
        : "text-white/70 hover:bg-white/10 hover:text-white"
    }`;

  const iconClass = (view: ActiveView) =>
    `material-icons text-xl transition-colors ${
      activeView === view
        ? "text-primary-accent"
        : "group-hover:text-primary-accent"
    }`;

  return (
    <aside className="w-64 bg-primary dark:bg-slate-900 border-r border-primary/20 dark:border-slate-800 hidden md:flex flex-col h-full text-white">
      {/* Logo */}
      <div className="h-16 flex items-center px-6 border-b border-white/10 dark:border-slate-800">
        <div className="flex items-center gap-2 text-white font-bold text-xl">
          <span className="material-icons text-primary-accent">rice_bowl</span>
          <span>HAIN</span>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto py-6 px-3 space-y-1">
        {/* Overview */}
        <button
          onClick={() => onViewChange("dashboard")}
          className={navLinkClass("dashboard")}
        >
          <span className={iconClass("dashboard")}>dashboard</span>
          Overview
        </button>

        {/* Management Section */}
        <div className="pt-4 px-3 text-xs font-semibold text-white/50 uppercase tracking-wider">
          Management
        </div>
        {managementItems.map((item) => (
          <button
            key={item.label}
            onClick={() => onViewChange(item.view)}
            className={navLinkClass(item.view)}
          >
            <span className={iconClass(item.view)}>{item.icon}</span>
            {item.label}
            {item.badge && (
              <span className="ml-auto bg-primary-accent text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                {item.badge}
              </span>
            )}
          </button>
        ))}

        {/* System Section */}
        <div className="pt-4 px-3 text-xs font-semibold text-white/50 uppercase tracking-wider">
          System
        </div>
        {systemItems.map((item) => (
          <button
            key={item.label}
            onClick={() => onViewChange(item.view)}
            className={navLinkClass(item.view)}
          >
            <span className={iconClass(item.view)}>{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>

      {/* Admin Profile */}
      <div className="p-4 border-t border-white/10 dark:border-slate-800">
        <div className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/10 cursor-pointer transition-colors">
          <img
            src="https://lh3.googleusercontent.com/aida-public/AB6AXuBFlQZ8ylBDHm6mAmZJ3FtJv9RdA_FhSUXAsmlEHdHPbFhNlTSB2CWQoOPognpQOx-S8vk-oIBsBGJ99uvNa2SFuQyQo6snvMmm0tORMQr46X2ZaBdJC5dQbIdqK5DFrBqiqKy_2_j9KUZv4IxbnIh9jGZsgVJylugoi0mBpBZJqbXeaWJGSur9KFQCi0WxkPCkehpNeqBKEt6tx4olOC1ePmmDYQ4KdwkyCrsGhtyfr1OCVCgJGgHO8SbgvizYTeGcL013uz9iSw"
            alt="Admin Profile Picture"
            className="w-10 h-10 rounded-full object-cover border-2 border-primary-accent/50"
          />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">
              Admin User
            </p>
            <p className="text-xs text-white/50 truncate">admin@hain.ph</p>
          </div>
          <span className="material-icons text-white/50 text-sm">
            more_vert
          </span>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
