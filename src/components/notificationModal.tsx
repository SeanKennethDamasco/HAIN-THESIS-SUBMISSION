import ReactDOM from "react-dom";
import {
  useNotifications,
  type NotifCategory,
  type NotificationEntry,
} from "../context/NotificationContext";

interface NotificationModalProps {
  onClose: () => void;
  onViewAll: () => void;
}

const CATEGORY_CONFIG: Record<
  NotifCategory,
  { icon: string; iconClass: string; chipClass: string }
> = {
  post: {
    icon: "article",
    iconClass: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    chipClass: "bg-amber-50 text-amber-700",
  },
  recipe: {
    icon: "restaurant_menu",
    iconClass: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
    chipClass: "bg-rose-50 text-rose-700",
  },
  comment: {
    icon: "chat_bubble_outline",
    iconClass: "bg-orange-50 text-orange-600 ring-1 ring-orange-100",
    chipClass: "bg-orange-50 text-orange-700",
  },
  user: {
    icon: "person_off",
    iconClass: "bg-violet-50 text-violet-600 ring-1 ring-violet-100",
    chipClass: "bg-violet-50 text-violet-700",
  },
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
  });
};

const NotifRow = ({
  notif,
  onRead,
  onNavigate,
}: {
  notif: NotificationEntry;
  onRead: () => void;
  onNavigate: () => void;
}) => {
  const cfg = CATEGORY_CONFIG[notif.category];

  return (
    <div
      onClick={() => { onRead(); onNavigate(); }}
      className={`flex cursor-pointer items-start gap-3 border-b border-slate-100 px-5 py-4 transition-colors last:border-0 hover:bg-slate-50 ${
        notif.isRead ? "opacity-70" : ""
      }`}
    >
      <div
        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cfg.iconClass}`}
      >
        <span className="material-icons text-[18px]">{cfg.icon}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p
            className={`text-sm leading-snug ${
              notif.isRead ? "font-medium text-slate-600" : "font-semibold text-slate-900"
            }`}
          >
            {notif.title}
          </p>
          {!notif.isRead && (
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
          {notif.description}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <span
            className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${cfg.chipClass}`}
          >
            {notif.category}
          </span>
          <p className="text-xs text-slate-400">{timeAgo(notif.createdAt)}</p>
        </div>
      </div>
    </div>
  );
};

const NotificationModal = ({ onClose, onViewAll }: NotificationModalProps) => {
  const { notifications, unreadCount, isLoading, markAsRead, markAllAsRead } =
    useNotifications();
  const preview = notifications.slice(0, 7);

  return ReactDOM.createPortal(
    <>
      <div
        style={{
          position: "fixed",
          top: 0,
          left: "256px",
          right: 0,
          bottom: 0,
          zIndex: 40,
        }}
        onClick={onClose}
      />

      <div
        style={{
          position: "fixed",
          right: "16px",
          top: "68px",
          zIndex: 50,
          width: "380px",
          animation: "notifDropIn 180ms ease-out both",
        }}
      >
        <style>{`
          @keyframes notifDropIn {
            from { opacity: 0; transform: translateY(-4px); }
            to   { opacity: 1; transform: translateY(0); }
          }
        `}</style>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-slate-900">Notifications</h2>
                {unreadCount > 0 && (
                  <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold leading-none text-white">
                    {unreadCount}
                  </span>
                )}
              </div>
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="text-xs font-medium text-primary transition-colors hover:text-green-900"
                >
                  Mark all as read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            {isLoading && notifications.length === 0 ? (
              <div className="flex items-center justify-center py-12">
                <span className="material-icons animate-spin text-3xl text-slate-300">
                  refresh
                </span>
              </div>
            ) : preview.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
                <span className="material-icons text-5xl text-slate-200">
                  check_circle_outline
                </span>
                <p className="text-sm font-semibold text-slate-500">All caught up!</p>
                <p className="max-w-[220px] text-xs leading-5 text-slate-400">
                  No pending reports right now.
                </p>
              </div>
            ) : (
              preview.map((n) => (
                <NotifRow
                  key={n.id}
                  notif={n}
                  onRead={() => markAsRead(n.id)}
                  onNavigate={onViewAll}
                />
              ))
            )}
          </div>

          {notifications.length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3.5 text-center">
              <button
                onClick={onViewAll}
                className="text-sm font-semibold text-primary transition-opacity hover:opacity-75"
              >
                View all notifications
                {notifications.length > 7 ? ` (${notifications.length})` : ""}
              </button>
            </div>
          )}
        </div>
      </div>
    </>,
    document.getElementById("portal")!,
  );
};

export default NotificationModal;
