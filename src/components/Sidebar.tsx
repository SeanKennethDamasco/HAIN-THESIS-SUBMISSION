import React, { useState, useEffect } from "react";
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
  },
];

const systemItems = [
  { label: "Reports", icon: "analytics", view: "reports" as ActiveView },
  { label: "Audit Logs", icon: "fact_check", view: "audit" as ActiveView },
  { label: "Settings", icon: "settings", view: "settings" as ActiveView },
];

const useIsDesktop = () => {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return isDesktop;
};

const NavButton = ({
  icon,
  label,
  active,
  collapsed,
  onClick,
}: {
  icon: string;
  label: string;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}) => (
  <button
    onClick={onClick}
    title={collapsed ? label : undefined}
    className={`w-full flex items-center rounded-lg transition-colors group ${
      collapsed ? "justify-center p-2.5" : "gap-3 px-3 py-2.5"
    } ${active ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"}`}
  >
    <span className="material-icons text-xl group-hover:text-primary-accent transition-colors flex-shrink-0">
      {icon}
    </span>
    {!collapsed && <span className="font-medium truncate">{label}</span>}
  </button>
);

const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onViewChange,
  isOpen = false,
  onClose,
}) => {
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const isDesktop = useIsDesktop();
  const { admin } = useAuth();

  const handleNavClick = (view: ActiveView) => {
    onViewChange(view);
    onClose?.();
  };

  const fullName = admin
    ? `${admin.last_name}, ${admin.first_name}${admin.middle_name ? " " + admin.middle_name[0] + "." : ""}`
    : "Admin User";

  // Collapse only makes sense on desktop
  const collapsed = isDesktop && isCollapsed;
  const sidebarWidth = collapsed ? 64 : 256;

  const asideStyle: React.CSSProperties = isDesktop
    ? {
        position: "relative",
        width: `${sidebarWidth}px`,
        flexShrink: 0,
        transition: "width 300ms ease-in-out",
      }
    : {
        position: "fixed",
        top: 0,
        left: 0,
        bottom: 0,
        zIndex: 50,
        width: "256px",
        transform: isOpen ? "translateX(0)" : "translateX(-100%)",
        transition: "transform 300ms ease-in-out",
      };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && !isDesktop && (
        <div
          className="fixed inset-0 z-40 bg-black/50"
          onClick={onClose}
        />
      )}

      <aside
        style={asideStyle}
        className="bg-primary border-r border-primary/20 flex flex-col h-full text-white overflow-hidden"
      >
        {/* Header */}
        <div
          className={`h-16 flex items-center border-b border-white/10 flex-shrink-0 ${collapsed ? "justify-center px-2" : "gap-3 px-6"}`}
        >
          {collapsed ? (
            <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white/20 flex-shrink-0">
              <img
                src={hainLogo}
                alt="HAIN Logo"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <img
              src={hainLogo}
              alt="HAIN Logo"
              className="h-10 w-auto object-contain flex-shrink-0"
            />
          )}
          {!collapsed && (
            <span className="font-bold text-xl whitespace-nowrap">HAIN</span>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-6 px-2 space-y-1">
          {collapsed ? (
            <div className="mb-1 border-t border-white/10" />
          ) : (
            <div className="px-3 mb-1 text-xs font-semibold text-white/50 uppercase tracking-wider">
              Overview
            </div>
          )}

          {navItems.map((item) => (
            <NavButton
              key={item.view}
              icon={item.icon}
              label={item.label}
              active={activeView === item.view}
              collapsed={collapsed}
              onClick={() => handleNavClick(item.view)}
            />
          ))}

          {collapsed ? (
            <div className="pt-4 mb-1 border-t border-white/10" />
          ) : (
            <div className="pt-4 px-3 mb-1 text-xs font-semibold text-white/50 uppercase tracking-wider">
              Management
            </div>
          )}

          {managementItems.map((item) => (
            <NavButton
              key={item.view}
              icon={item.icon}
              label={item.label}
              active={activeView === item.view}
              collapsed={collapsed}
              onClick={() => handleNavClick(item.view)}
            />
          ))}

          {collapsed ? (
            <div className="pt-4 mb-1 border-t border-white/10" />
          ) : (
            <div className="pt-4 px-3 mb-1 text-xs font-semibold text-white/50 uppercase tracking-wider">
              System
            </div>
          )}

          {systemItems.map((item) => (
            <NavButton
              key={item.view}
              icon={item.icon}
              label={item.label}
              active={activeView === item.view}
              collapsed={collapsed}
              onClick={() => handleNavClick(item.view)}
            />
          ))}
        </nav>

        {/* Collapse toggle */}
        {isDesktop && (
          <div className="px-2 py-2 border-t border-white/10">
            <button
              onClick={() => setIsCollapsed((prev) => !prev)}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className={`w-full flex items-center rounded-lg py-2.5 text-white/60 hover:bg-white/10 hover:text-white transition-colors ${collapsed ? "justify-center" : "gap-3 px-3"}`}
            >
              <span className="material-icons text-xl">
                {collapsed ? "chevron_right" : "chevron_left"}
              </span>
              {!collapsed && (
                <span className="text-sm font-medium">Collapse</span>
              )}
            </button>
          </div>
        )}

        {/* Admin Profile */}
        <div className="p-3 border-t border-white/10 flex-shrink-0">
          <div
            onClick={() => setShowLogoutModal(true)}
            title={collapsed ? fullName : undefined}
            className={`flex items-center rounded-lg hover:bg-white/10 cursor-pointer transition-colors p-2 ${collapsed ? "justify-center" : "gap-3"}`}
          >
            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center border-2 border-primary-accent/50 flex-shrink-0">
              <span className="material-icons text-white text-xl">person</span>
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {fullName}
                </p>
                <p className="text-xs text-white/50 truncate">{admin?.email}</p>
              </div>
            )}
            {!collapsed && (
              <span className="material-icons text-white/50 text-sm flex-shrink-0">
                more_vert
              </span>
            )}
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
