import React, { useState } from "react";
import LogoutModal from "./LogoutModal";
import { useAuth } from "../context/AuthContext";
import hainLogo from "../assets/HAINLOGOHAIN.png";

type ActiveView =
  | "dashboard"
  | "users"
  | "content"
  | "recipes"
  | "reports"
  | "settings"
  | "notifications"
  | "audit";

interface SidebarProps {
  activeView: string;
  onViewChange: (view: ActiveView) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

const navItems = [
  { label: "Dashboard", icon: "dashboard", view: "dashboard" as ActiveView },
];

const managementItems = [
  { label: "Users", icon: "people", view: "users" as ActiveView },
  { label: "Recipes", icon: "menu_book", view: "recipes" as ActiveView },
  {
    label: "Content Moderation",
    icon: "restaurant_menu",
    view: "content" as ActiveView,
    badge: "12",
  },
];

const systemItems = [
  { label: "Reports", icon: "analytics", view: "reports" as ActiveView },
  { label: "Audit Logs", icon: "fact_check", view: "audit" as ActiveView },
  { label: "Settings", icon: "settings", view: "settings" as ActiveView },
];

const Sidebar: React.FC<SidebarProps> = ({ activeView, onViewChange, isOpen = false, onClose }) => {
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const { admin } = useAuth();

  const handleNavClick = (view: ActiveView) => {
    onViewChange(view);
    onClose?.();
  };

  const fullName = admin
    ? `${admin.last_name}, ${admin.first_name}${admin.middle_name ? " " + admin.middle_name[0] + "." : ""}`
    : "Admin User";

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-primary border-r border-primary/20 flex flex-col h-full text-white transition-transform duration-300 ease-in-out md:static md:translate-x-0 md:z-auto ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="h-16 flex items-center gap-3 text-white font-bold text-xl px-6 border-b border-white/10">
          <img
            src={hainLogo}
            alt="HAIN Logo"
            className="h-10 w-auto object-contain"
          />
          <span>HAIN</span>
        </div>

        <nav className="flex-1 overflow-y-auto py-6 px-3 space-y-1">
          <div className="px-3 text-xs font-semibold text-white/50 uppercase tracking-wider">
            Overview
          </div>
          {navItems.map((item) => (
            <button
              key={item.label}
              onClick={() => handleNavClick(item.view)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg font-medium transition-colors ${
                activeView === item.view
                  ? "bg-white/10 text-white"
                  : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="material-icons text-xl">{item.icon}</span>
              {item.label}
            </button>
          ))}

          <div className="pt-4 px-3 text-xs font-semibold text-white/50 uppercase tracking-wider">
            Management
          </div>

          {managementItems.map((item) => (
            <button
              key={item.label}
              onClick={() => handleNavClick(item.view)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors group ${
                activeView === item.view
                  ? "bg-white/10 text-white"
                  : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="material-icons text-xl group-hover:text-primary-accent transition-colors">
                {item.icon}
              </span>
              {item.label}
            </button>
          ))}

          <div className="pt-4 px-3 text-xs font-semibold text-white/50 uppercase tracking-wider">
            System
          </div>

          {systemItems.map((item) => (
            <button
              key={item.label}
              onClick={() => handleNavClick(item.view)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors group ${
                activeView === item.view
                  ? "bg-white/10 text-white"
                  : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span className="material-icons text-xl group-hover:text-primary-accent transition-colors">
                {item.icon}
              </span>
              {item.label}
            </button>
          ))}
        </nav>

        {/* Admin Profile */}
        <div className="p-4 border-t border-white/10">
          <div
            onClick={() => setShowLogoutModal(true)}
            className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/10 cursor-pointer transition-colors"
          >
            {admin?.profile_picture ? (
              <img
                src={admin.profile_picture}
                alt="Admin Profile Picture"
                className="w-10 h-10 rounded-full object-cover border-2 border-primary-accent/50"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center border-2 border-primary-accent/50">
                <span className="material-icons text-white text-xl">
                  person
                </span>
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">
                {fullName}
              </p>
              <p className="text-xs text-white/50 truncate">{admin?.email}</p>
            </div>
            <span className="material-icons text-white/50 text-sm">
              more_vert
            </span>
          </div>
        </div>
      </aside>

      <LogoutModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
      />
    </>
  );
};

export default Sidebar;
