import { useState } from "react";
import Footer from "../components/Footer";
import {
  useNotifications,
  type NotifCategory,
  type NotificationEntry,
} from "../context/NotificationContext";
import {
  fadeUpStyle,
  DashboardMotionStyles,
} from "../components/DashboardOverview/DashboardMotion";

type FilterTab = "all" | NotifCategory;

const TABS: { label: string; value: FilterTab }[] = [
  { label: "All", value: "all" },
  { label: "Post Reports", value: "post" },
  { label: "Recipe Reports", value: "recipe" },
  { label: "Comment Reports", value: "comment" },
  { label: "User Reports", value: "user" },
];

const CATEGORY_CONFIG: Record<
  NotifCategory,
  { icon: string; iconClass: string; label: string }
> = {
  post: {
    icon: "article",
    iconClass: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    label: "Post Report",
  },
  recipe: {
    icon: "restaurant_menu",
    iconClass: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
    label: "Recipe Report",
  },
  comment: {
    icon: "chat_bubble_outline",
    iconClass: "bg-orange-50 text-orange-600 ring-1 ring-orange-100",
    label: "Comment Report",
  },
  user: {
    icon: "person_off",
    iconClass: "bg-violet-50 text-violet-600 ring-1 ring-violet-100",
    label: "User Report",
  },
};

const REPORT_VIEW_MAP: Record<NotifCategory, string> = {
  post: "posts",
  recipe: "recipes",
  comment: "comments",
  user: "users",
};

const timeAgo = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

interface NotificationCardProps {
  notif: NotificationEntry;
  onMarkRead: () => void;
  onViewReport: () => void;
}

const NotificationCard = ({
  notif,
  onMarkRead,
  onViewReport,
}: NotificationCardProps) => {
  const cfg = CATEGORY_CONFIG[notif.category];

  return (
    <div
      className={`rounded-xl border bg-white p-5 shadow-sm transition-colors hover:border-slate-300 ${
        notif.isRead ? "border-slate-200 opacity-80" : "border-slate-200"
      }`}
    >
      <div className="flex items-start gap-4">
        <div
          className={`mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${cfg.iconClass}`}
        >
          <span className="material-icons text-[20px]">{cfg.icon}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {!notif.isRead && (
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary" />
                )}
                <h3
                  className={`text-sm leading-snug ${
                    notif.isRead
                      ? "font-medium text-slate-700"
                      : "font-bold text-slate-900"
                  }`}
                >
                  {notif.title}
                </h3>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${cfg.iconClass}`}
                >
                  {cfg.label}
                </span>
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                {notif.description}
              </p>
            </div>
            <span className="mt-0.5 shrink-0 whitespace-nowrap text-xs text-slate-400">
              {timeAgo(notif.createdAt)}
            </span>
          </div>

          <div className="mt-4 flex items-center gap-4">
            <button
              onClick={() => {
                onMarkRead();
                onViewReport();
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-white transition-colors hover:bg-green-900"
            >
              <span className="material-icons text-sm">arrow_forward</span>
              View Report
            </button>
            {!notif.isRead && (
              <button
                onClick={onMarkRead}
                className="text-xs font-medium text-slate-400 transition-colors hover:text-slate-700"
              >
                Mark as read
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface NotificationsProps {
  onViewReport?: (reportView: string) => void;
}

const Notifications = ({ onViewReport }: NotificationsProps) => {
  const {
    notifications,
    unreadCount,
    isLoading,
    markAsRead,
    markAllAsRead,
    clearAll,
  } = useNotifications();
  const [activeTab, setActiveTab] = useState<FilterTab>("all");

  const filtered =
    activeTab === "all"
      ? notifications
      : notifications.filter((n) => n.category === activeTab);

  const tabCount = (tab: FilterTab) =>
    tab === "all"
      ? notifications.length
      : notifications.filter((n) => n.category === tab).length;

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />
      <div className="flex-1 p-6 md:p-8">
        <div
          className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end"
          style={fadeUpStyle(0)}
        >
          <div>
            <h1 className="text-2xl font-bold text-primary">Notifications</h1>
            <p className="mt-1 text-secondary">
              Pending post, recipe, comment, and user reports in one queue.
            </p>
          </div>

          {notifications.length > 0 && (
            <div className="flex gap-2 shrink-0">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <span className="material-icons text-base">done_all</span>
                  Mark all as read
                </button>
              )}
              <button
                onClick={clearAll}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
              >
                <span className="material-icons text-base">clear_all</span>
                Clear all
              </button>
            </div>
          )}
        </div>

        <div
          className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
          style={fadeUpStyle(40)}
        >
          {TABS.map((tab) => {
            const count = tabCount(tab.value);
            const isActive = activeTab === tab.value;

            return (
              <button
                key={tab.value}
                onClick={() => setActiveTab(tab.value)}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-primary text-white"
                    : "text-slate-500 hover:bg-[#EEF8F5] hover:text-primary"
                }`}
              >
                {tab.label}
                {count > 0 && (
                  <span
                    className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-none ${
                      isActive
                        ? "bg-white/15 text-white"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isLoading && notifications.length === 0 ? (
          <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-24 shadow-sm">
            <span className="material-icons animate-spin text-4xl text-primary/40">
              refresh
            </span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-24 text-center shadow-sm">
            <span className="material-icons text-6xl text-slate-200">
              notifications_none
            </span>
            <p className="text-lg font-semibold text-slate-500">
              No notifications
            </p>
            <p className="max-w-sm text-sm leading-6 text-slate-400">
              {activeTab === "all"
                ? "No pending reports to review."
                : `No pending ${activeTab} reports.`}
            </p>
          </div>
        ) : (
          <div className="space-y-3" style={fadeUpStyle(80)}>
            {filtered.map((notif) => (
              <NotificationCard
                key={notif.id}
                notif={notif}
                onMarkRead={() => markAsRead(notif.id)}
                onViewReport={() => onViewReport?.(REPORT_VIEW_MAP[notif.category])}
              />
            ))}
          </div>
        )}
      </div>
      <Footer />
    </section>
  );
};

export default Notifications;
