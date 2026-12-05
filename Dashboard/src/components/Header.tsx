import React from "react";
import { useNotifications } from "../context/NotificationContext";

interface HeaderProps {
  activeView: string;
  subView?: string;
  onBellClick?: () => void;
  onMenuClick?: () => void;
}

const breadcrumbs: Record<string, { segments: string[] }> = {
  dashboard: { segments: ["Admin", "Overview"] },
  mobileHealth: { segments: ["Admin", "Overview", "System Health"] },
  users: { segments: ["Admin", "Management", "Users"] },
  recipes: { segments: ["Admin", "Management", "Recipes"] },
  ads: { segments: ["Admin", "Management", "Ads"] },
  content: { segments: ["Admin", "Management", "Content Moderation"] },
  reports: { segments: ["Admin", "System", "Reports"] },
  audit: { segments: ["Admin", "System", "Audit Logs"] },
  settings: { segments: ["Admin", "System", "Settings"] },
  admins: { segments: ["Admin", "System", "Admin Management"] },
  notifications: { segments: ["Admin", "System", "Notifications"] },
};

const subViewLabels: Record<string, string> = {
  recipe: "Recipe Posts",
  standard: "Standard Posts",
  posts: "Post Reports",
  recipes: "Recipe Reports",
  comments: "Comment Reports",
  users: "User Reports",
};

const Header: React.FC<HeaderProps> = ({ activeView, subView, onBellClick, onMenuClick }) => {
  const { unreadCount } = useNotifications();
  const { segments } = breadcrumbs[activeView] ?? { segments: ["Admin"] };
  const allSegments = subView ? [...segments, subViewLabels[subView]] : segments;

  return (
    <section className="relative">
      <header className="z-10 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
        <div className="flex items-center gap-4">
          <button
            onClick={onMenuClick}
            className="text-slate-500 hover:text-primary md:hidden"
            aria-label="Toggle sidebar"
          >
            <span className="material-icons">menu</span>
          </button>
          <nav className="hidden items-center text-sm font-medium text-slate-500 sm:flex">
            {allSegments.map((segment, index) => (
              <span key={index} className="flex items-center">
                {index < allSegments.length - 1 ? (
                  <>
                    <span className="cursor-pointer hover:text-slate-800">{segment}</span>
                    <span className="mx-2 text-slate-400">/</span>
                  </>
                ) : (
                  <span className="font-semibold text-primary">{segment}</span>
                )}
              </span>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={onBellClick}
            className="relative rounded-full p-2 text-slate-400 transition-colors hover:bg-primary/5 hover:text-primary"
          >
            <span className="material-icons">notifications_none</span>
            {unreadCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full border-2 border-white bg-primary-accent px-1 text-[10px] font-bold leading-none text-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            ) : (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full border-2 border-white bg-slate-300" />
            )}
          </button>
        </div>
      </header>
    </section>
  );
};

export default Header;
