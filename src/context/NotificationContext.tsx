import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "./AuthContext";

export type NotifCategory = "post" | "recipe" | "comment" | "user";

export interface NotificationEntry {
  id: string;
  category: NotifCategory;
  title: string;
  description: string;
  createdAt: string;
  isRead: boolean;
}

interface NotificationContextValue {
  notifications: NotificationEntry[];
  unreadCount: number;
  isLoading: boolean;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  clearAll: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

const READ_IDS_KEY = "hain-admin-notif-read-ids";
const DISMISSED_IDS_KEY = "hain-admin-notif-dismissed-ids";
const POLL_INTERVAL = 15_000;

const getStoredIds = (key: string): Set<string> => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? new Set<string>(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
};

const persistStoredIds = (key: string, ids: Set<string>) => {
  localStorage.setItem(key, JSON.stringify([...ids]));
};

const formatReason = (reason: string) =>
  (reason ?? "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || "Violation";

const buildEntry = (
  report: Record<string, unknown>,
  readIds: Set<string>,
): NotificationEntry => {
  const type = report.report_type as NotifCategory;
  const reporter = (report.reporter as Record<string, string> | null) ?? {};
  const reporterName =
    reporter.display_name || reporter.email || "A user";
  const target = (report.target as Record<string, string | null> | null) ?? {};
  const reason = formatReason((report.reason_category as string) ?? "");

  const titles: Record<NotifCategory, string> = {
    post: "New Post Report",
    recipe: "New Recipe Report",
    comment: "New Comment Report",
    user: "User Reported",
  };

  const descs: Record<NotifCategory, string> = {
    post: `${reporterName} reported a post for ${reason}`,
    recipe: `${reporterName} reported a recipe for ${reason}`,
    comment: `${reporterName} reported a comment for ${reason}`,
    user: `${target.display_name || "A user"} was reported by ${reporterName}`,
  };

  return {
    id: report.report_id as string,
    category: type,
    title: titles[type] ?? "New Report",
    description: descs[type] ?? `Reported by ${reporterName}`,
    createdAt: report.created_at as string,
    isRead: readIds.has(report.report_id as string),
  };
};

export const NotificationProvider = ({ children }: { children: ReactNode }) => {
  const { token } = useAuth();
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const readIdsRef = useRef(getStoredIds(READ_IDS_KEY));
  const dismissedIdsRef = useRef(getStoredIds(DISMISSED_IDS_KEY));

  const fetchNotifications = useCallback(async () => {
    if (!token) {
      setNotifications([]);
      return;
    }
    try {
      setIsLoading(true);
      const params = new URLSearchParams({
        status: "pending",
        _: Date.now().toString(),
      });
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/reports?${params}`,
        {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        reports?: Record<string, unknown>[];
      };
      const reports = Array.isArray(data.reports) ? data.reports : [];
      const activeIds = new Set(
        reports.map((report) => report.report_id as string).filter(Boolean),
      );
      dismissedIdsRef.current = new Set(
        [...dismissedIdsRef.current].filter((id) => activeIds.has(id)),
      );
      persistStoredIds(DISMISSED_IDS_KEY, dismissedIdsRef.current);
      setNotifications(
        reports
          .filter((r) => !dismissedIdsRef.current.has(r.report_id as string))
          .map((r) => buildEntry(r, readIdsRef.current)),
      );
    } catch {
      // ignore transient failures
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    fetchNotifications();
    const id = window.setInterval(fetchNotifications, POLL_INTERVAL);
    return () => window.clearInterval(id);
  }, [fetchNotifications, token]);

  useEffect(() => {
    if (!token) return;

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        fetchNotifications();
      }
    };

    window.addEventListener("focus", fetchNotifications);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.removeEventListener("focus", fetchNotifications);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [fetchNotifications, token]);

  const markAsRead = useCallback((id: string) => {
    readIdsRef.current = new Set([...readIdsRef.current, id]);
    persistStoredIds(READ_IDS_KEY, readIdsRef.current);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => {
      const updated = prev.map((n) => ({ ...n, isRead: true }));
      const allIds = new Set<string>(updated.map((n) => n.id));
      readIdsRef.current = new Set([...readIdsRef.current, ...allIds]);
      persistStoredIds(READ_IDS_KEY, readIdsRef.current);
      return updated;
    });
  }, []);

  const clearAll = useCallback(() => {
    setNotifications((prev) => {
      const allIds = new Set<string>(prev.map((n) => n.id));
      readIdsRef.current = new Set([...readIdsRef.current, ...allIds]);
      dismissedIdsRef.current = new Set([...dismissedIdsRef.current, ...allIds]);
      persistStoredIds(READ_IDS_KEY, readIdsRef.current);
      persistStoredIds(DISMISSED_IDS_KEY, dismissedIdsRef.current);
      return [];
    });
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        refreshNotifications: fetchNotifications,
        markAsRead,
        markAllAsRead,
        clearAll,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx)
    throw new Error("useNotifications must be used within NotificationProvider");
  return ctx;
};
