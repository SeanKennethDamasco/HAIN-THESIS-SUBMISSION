import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  View,
  SectionList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  AppState,
  AppStateStatus,
  ScrollView,
  Platform,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { compareDesc, isValid, parseISO } from "date-fns";
import NotificationService from "../../services/notifications/expoNotifications";
import { feedApi, AppNotification } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import { formatTimeAgo } from "../../utils/date";
import { useTheme } from "../../hooks/useTheme";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { hainAlert } from "../../components/hainAlert";

// ─── Category tabs ───────────────────────────────────────────────────────────

type TabKey = "all" | "social" | "system" | "meal" | "account";

const TABS: { key: TabKey; label: string }[] = [
  { key: "all",     label: "All" },
  { key: "social",  label: "Social" },
  { key: "system",  label: "System" },
  { key: "meal",    label: "Meal" },
  { key: "account", label: "Account" },
];

function normalizeType(type: string): string {
  const map: Record<string, string> = {
    post_like: "LIKE_POST",
    post_comment: "COMMENT_POST",
    comment: "COMMENT_POST",
    reply: "COMMENT_REPLY",
    comment_reply: "COMMENT_REPLY",
    comment_like: "COMMENT_LIKE",
    follow_request: "FOLLOW_REQUEST",
    follow_new: "FOLLOW_NEW",
    follow_accept: "FOLLOW_SUCCESS",
    report_reviewing: "REPORT_SENT",
    post_hidden: "REPORT_ACTION",
    system_announcement: "SYSTEM_INFO",
    meal_plan_today: "MEAL_REMINDER",
    meal_prep_reminder: "MEAL_REMINDER",
    meal_schedule: "MEAL_REMINDER",
    account_deletion_update: "DELETION_UPDATE",
    subscription_due: "SUBSCRIPTION_DUE",
    help_center_update: "HELP_REPLY",
    post_under_review: "POST_UNDER_REVIEW",
    post_accepted: "POST_ACCEPTED",
    post_rejected: "POST_REJECTED",
    post_needs_revision: "POST_NEEDS_REVISION",
  };

  return map[type] || type;
}

function getCategory(type: string): TabKey {
  switch (normalizeType(type)) {
    case "LIKE_POST":
    case "COMMENT_POST":
    case "COMMENT_REPLY":
    case "COMMENT_LIKE":
    case "FOLLOW_REQUEST":
    case "FOLLOW_NEW":
    case "FOLLOW_SUCCESS":
      return "social";
    case "REPORT_SENT":
    case "REPORT_ACTION":
    case "SYSTEM_INFO":
    case "POST_UNDER_REVIEW":
    case "POST_ACCEPTED":
    case "POST_REJECTED":
    case "POST_NEEDS_REVISION":
      return "system";
    case "MEAL_REMINDER":
      return "meal";
    case "DELETION_UPDATE":
    case "SUBSCRIPTION_DUE":
    case "HELP_REPLY":
      return "account";
    default:
      return "all";
  }
}

// ─── Icon helpers ─────────────────────────────────────────────────────────────

type BadgeCfg = {
  name: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  bg: string;
};

const SOCIAL_TYPES = [
  "LIKE_POST",
  "COMMENT_POST",
  "COMMENT_REPLY",
  "COMMENT_LIKE",
  "FOLLOW_REQUEST",
  "FOLLOW_NEW",
  "FOLLOW_SUCCESS",
];

const MODERATION_TYPES = [
  "POST_UNDER_REVIEW",
  "POST_ACCEPTED",
  "POST_REJECTED",
  "POST_NEEDS_REVISION",
];

function getSubBadge(type: string): BadgeCfg | null {
  switch (normalizeType(type)) {
    case "LIKE_POST":
      return { name: "heart", color: "#e11d48", bg: "#ffe4e6" };
    case "COMMENT_POST":
      return { name: "chatbubble", color: "#f97316", bg: "#ffedd5" };
    case "COMMENT_REPLY":
      return { name: "chatbubble", color: "#f97316", bg: "#ffedd5" };
    case "COMMENT_LIKE":
      return { name: "heart", color: "#e11d48", bg: "#ffe4e6" };
    case "FOLLOW_NEW":
      return { name: "person-add", color: "#2563eb", bg: "#dbeafe" };
    case "FOLLOW_REQUEST":
      return { name: "person-add", color: "#2563eb", bg: "#dbeafe" };
    case "FOLLOW_SUCCESS":
      return { name: "checkmark-circle", color: "#194132", bg: "#EEF8F5" };
    default:
      return null;
  }
}

type IconCfg = {
  name: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  bg: string;
};

function getSystemIcon(type: string): IconCfg {
  switch (normalizeType(type)) {
    case "MEAL_REMINDER":
      return { name: "restaurant-outline", color: "#194132", bg: "#EEF8F5" };
    case "chatbot_session":
      return { name: "hardware-chip-outline", color: "#7c3aed", bg: "#ede9fe" };
    case "REPORT_SENT":
      return { name: "shield-checkmark-outline", color: "#2563eb", bg: "#dbeafe" };
    case "REPORT_ACTION":
      return { name: "eye-off-outline", color: "#dc2626", bg: "#fee2e2" };
    case "SYSTEM_INFO":
      return { name: "megaphone-outline", color: "#d97706", bg: "#fef3c7" };
    case "DELETION_UPDATE":
      return { name: "person-remove-outline", color: "#dc2626", bg: "#fee2e2" };
    case "SUBSCRIPTION_DUE":
      return { name: "card-outline", color: "#7c3aed", bg: "#ede9fe" };
    case "HELP_REPLY":
      return { name: "help-circle-outline", color: "#0891b2", bg: "#e0f2fe" };
    default:
      return { name: "notifications-outline", color: "#6b7280", bg: "#f3f4f6" };
  }
}

// ─── Avatar component ─────────────────────────────────────────────────────────

const NotifAvatar = ({
  type,
  senderAvatar,
  theme,
}: {
  type: string;
  senderAvatar?: string | null;
  theme: ReturnType<typeof useTheme>;
}) => {
    const isPersonal = SOCIAL_TYPES.includes(normalizeType(type));
  const isModeration = MODERATION_TYPES.includes(normalizeType(type));

  if (isModeration) {
    return (
      <View style={{ marginRight: 14, marginTop: 0, flexShrink: 0 }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: theme.bgCard,
            borderWidth: 1,
            borderColor: theme.border,
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          <Image
            source={require("../../../assets/images/hain_logo.png")}
            style={{ width: 32, height: 32 }}
            resizeMode="contain"
          />
        </View>
        <View
          style={{
            position: "absolute",
            bottom: -2,
            left: -2,
            width: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: "#194132",
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 2,
            borderColor: theme.bgCard,
          }}
        >
          <Ionicons name="shield-checkmark" size={10} color="#ffffff" />
        </View>
      </View>
    );
  }

  if (isPersonal) {
    const badge = getSubBadge(type);
    return (
      <View style={{ marginRight: 14, marginTop: 0, flexShrink: 0 }}>
        {senderAvatar ? (
          <Image
            source={{ uri: senderAvatar }}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: theme.bgSubtle }}
          />
        ) : (
          <View
            style={{
              width: 48, height: 48, borderRadius: 24,
              backgroundColor: theme.bgSubtle,
              alignItems: "center", justifyContent: "center",
            }}
          >
            <Ionicons name="person" size={24} color={theme.textFaint} />
          </View>
        )}
        {badge && (
          <View
            style={{
              position: "absolute", bottom: -2, right: -2,
              width: 20, height: 20, borderRadius: 10,
              backgroundColor: theme.bgCard,
              alignItems: "center", justifyContent: "center",
              borderWidth: 2, borderColor: theme.bgCard,
            }}
          >
            <Ionicons name={badge.name} size={11} color={badge.color} />
          </View>
        )}
      </View>
    );
  }

  const icon = getSystemIcon(type);
  return (
    <View
      style={{
        width: 48, height: 48,
        alignItems: "center", justifyContent: "center",
        marginRight: 14, marginTop: 0, flexShrink: 0,
      }}
    >
      <Ionicons name={icon.name} size={26} color={icon.color} />
    </View>
  );
};

// ─── Palette ──────────────────────────────────────────────────────────────────
// HAIN green for actions, the brand orange for "new", on a warm off-white
// screen so each day's notifications read as one rounded card.

const notifPalette = (theme: ReturnType<typeof useTheme>) => ({
  green: "#194132",
  greenSoft: theme.isDark ? "#1a3329" : "#EAF3EE",
  orange: "#CD6C37",
  orangeSoft: theme.isDark ? "#3a2418" : "#FBEDE4",
  screen: theme.isDark ? "#0f0f0f" : "#F5F6F2",
  card: theme.isDark ? "#1c1c1e" : "#ffffff",
  unreadCard: theme.isDark ? "#17251e" : "#F6FAF7",
  hairline: theme.isDark ? "#2c2c2e" : "#EEF0EB",
});

// Shared shape for the small action buttons under a notification.
const actionPill = (backgroundColor: string, busy = false) => ({
  marginTop: 10,
  alignSelf: "flex-start" as const,
  height: 34,
  paddingHorizontal: 18,
  borderRadius: 999,
  minWidth: 112,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  backgroundColor,
  opacity: busy ? 0.7 : 1,
});

// ─── Main screen ──────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 5_000;
const MESSAGE_PREVIEW_LINES = 3;
const NOTIFICATIONS_PAGE_SIZE = 20;
const EARLIER_INITIAL_COUNT = 3;
const EARLIER_PAGE_SIZE = 10;
const MANILA_TIME_ZONE = "Asia/Manila";

const manilaDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const parseNotificationDate = (value: string) => {
  const parsed = parseISO(value);
  if (isValid(parsed)) return parsed;
  const fallback = new Date(value);
  return isValid(fallback) ? fallback : new Date(0);
};

const getManilaDateKey = (date: Date) => {
  const parts = manilaDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  const day = parts.find((part) => part.type === "day")?.value || "";
  return `${year}-${month}-${day}`;
};

const getOldestNotification = (items: AppNotification[]) =>
  [...items].sort((a, b) =>
    compareDesc(parseNotificationDate(a.createdAt), parseNotificationDate(b.createdAt))
  )[items.length - 1];

const getNotificationCategoryParam = (tab: TabKey) =>
  tab === "all" ? undefined : tab;

type NotificationPaginationState = Record<TabKey, { hasMore: boolean; exhausted: boolean }>;

const createInitialPaginationState = (): NotificationPaginationState => ({
  all: { hasMore: false, exhausted: false },
  social: { hasMore: false, exhausted: false },
  system: { hasMore: false, exhausted: false },
  meal: { hasMore: false, exhausted: false },
  account: { hasMore: false, exhausted: false },
});

const NotificationsScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const palette = notifPalette(theme);
  const { isAuthenticated } = useAuthStore();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [earlierVisibleCount, setEarlierVisibleCount] = useState(EARLIER_INITIAL_COUNT);
  const [paginationByTab, setPaginationByTab] = useState<NotificationPaginationState>(
    createInitialPaginationState
  );
  const [isLoadingPreviousNotifications, setIsLoadingPreviousNotifications] = useState(false);
  const [hoveredNotificationId, setHoveredNotificationId] = useState<string | null>(null);
  const [followRequestStates, setFollowRequestStates] = useState<Record<string, "pending" | "follow_back" | "following" | "requested">>({});
  const [followActionLoadingId, setFollowActionLoadingId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  // Re-render timestamps every 10 s so formatTimeAgo() stays accurate without a manual refresh
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 10_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setEarlierVisibleCount(EARLIER_INITIAL_COUNT);
  }, [activeTab]);

  // Follow buttons on follow-request notifications use the server's live
  // follow status (viewer_follow_status), refreshed on every load. (A local
  // sync from the feed's cached users used to flip "Following" back to
  // "Follow Back" from stale data.)

  // ── Data fetching ─────────────────────────────────────────────────────────

  const loadNotifications = useCallback(async (silent = false) => {
    if (!isAuthenticated) return;
    try {
      const data = await feedApi.getNotifications({
        preferCache: false,
        refresh: true,
        limit: NOTIFICATIONS_PAGE_SIZE + 1,
      });
      const latestPage = data.slice(0, NOTIFICATIONS_PAGE_SIZE);
      const hasMore = data.length > NOTIFICATIONS_PAGE_SIZE;

      setNotifications((current) => {
        if (!silent || current.length === 0) return latestPage;
        const latestIds = new Set(latestPage.map((notification) => notification.id));
        // Keep only older, already-paged entries. Anything newer than the
        // oldest fresh item that the server didn't return was removed (e.g.
        // a stale follow request replaced by a new one) — drop it.
        if (!hasMore) return latestPage;
        const oldestFresh = latestPage[latestPage.length - 1]?.createdAt;
        const cutoff = oldestFresh ? new Date(oldestFresh).getTime() : 0;
        return [
          ...latestPage,
          ...current.filter(
            (notification) =>
              !latestIds.has(notification.id) &&
              new Date(notification.createdAt).getTime() < cutoff,
          ),
        ];
      });
      if (!silent) {
        setPaginationByTab((state) => ({
          ...state,
          all: { hasMore, exhausted: false },
        }));
      }
      if (!silent) {
        setEarlierVisibleCount(EARLIER_INITIAL_COUNT);
      }
    } catch (error) {
      console.error("Notifications load error:", error);
      if (!silent) {
        setNotifications([]);
        setPaginationByTab(createInitialPaginationState());
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useFocusEffect(
    useCallback(() => {
      loadNotifications(true);
      intervalRef.current = setInterval(() => loadNotifications(true), POLL_INTERVAL_MS);
      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      };
    }, [loadNotifications]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === "active") {
        loadNotifications(true);
        intervalRef.current = setInterval(() => loadNotifications(true), POLL_INTERVAL_MS);
      } else if (nextState.match(/inactive|background/)) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, [loadNotifications]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadNotifications();
  }, [loadNotifications]);

  const loadPreviousNotifications = useCallback(async () => {
    if (isLoadingPreviousNotifications) return;

    const categoryParam = getNotificationCategoryParam(activeTab);
    const relevantNotifications = notifications.filter((notification) => {
      if (!categoryParam) return true;
      const cat = notification.category || getCategory(notification.type);
      return cat === categoryParam;
    });
    const oldestNotification = getOldestNotification(relevantNotifications);
    if (!oldestNotification) return;

    setIsLoadingPreviousNotifications(true);
    try {
      const olderNotifications = await feedApi.getNotifications({
        preferCache: false,
        refresh: true,
        limit: EARLIER_PAGE_SIZE + 1,
        before: oldestNotification.createdAt,
        category: categoryParam,
      });
      const page = olderNotifications.slice(0, EARLIER_PAGE_SIZE);
      if (olderNotifications.length === 0) {
        setPaginationByTab((state) => ({
          ...state,
          [activeTab]: { hasMore: false, exhausted: true },
        }));
      }
      setNotifications((current) => {
        const existingIds = new Set(current.map((notification) => notification.id));
        const uniqueOlder = page.filter((notification) => !existingIds.has(notification.id));
        return [...current, ...uniqueOlder];
      });
      setEarlierVisibleCount((count) => count + EARLIER_PAGE_SIZE);
      setPaginationByTab((state) => ({
        ...state,
        [activeTab]: {
          hasMore: olderNotifications.length > EARLIER_PAGE_SIZE,
          exhausted: olderNotifications.length <= EARLIER_PAGE_SIZE,
        },
      }));
    } catch (error) {
      console.error("Load previous notifications error:", error);
    } finally {
      setIsLoadingPreviousNotifications(false);
    }
  }, [activeTab, isLoadingPreviousNotifications, notifications]);

  // ── Actions ───────────────────────────────────────────────────────────────

  const markRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    feedApi.markNotificationRead(id)
      .then(() => NotificationService.syncBadge())
      .catch(() => {});
  }, []);

  const removeNotification = useCallback((notif: AppNotification) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    setFollowRequestStates((prev) => {
      const next = { ...prev };
      delete next[notif.id];
      return next;
    });
    feedApi.deleteNotification(notif.id).catch((error) => {
      console.error("Delete notification error:", error);
      loadNotifications(true);
    });
  }, [loadNotifications]);

  // Delete from the three-dot menu, with a confirmation dialog.
  const deleteNotification = useCallback((notif: AppNotification) => {
    hainAlert(
      "Delete Notification",
      "Remove this notification?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => removeNotification(notif) },
      ]
    );
  }, [removeNotification]);

  const handleAcceptFollow = useCallback(async (notif: AppNotification) => {
    const senderId = notif.data?.follower_id || notif.data?.sender_id;
    if (!senderId) return;
    const previousFollowState = followRequestStates[notif.id];
    setFollowActionLoadingId(notif.id);
    setNotifications((prev) => prev.map((n) =>
      n.id === notif.id
        ? {
            ...n,
            isRead: true,
            data: {
              ...(n.data || {}),
              sender_id: senderId,
              follower_id: senderId,
              current_follow_status: "accepted",
              follow_back_available: false,
            },
          }
        : n
    ));
    setFollowRequestStates((prev) => ({
      ...prev,
      [notif.id]: "following",
    }));
    try {
      const result = await feedApi.acceptFollowRequest(senderId);
      setNotifications((prev) => prev.map((n) =>
        n.id === notif.id
          ? {
              ...n,
              data: {
                ...(n.data || {}),
                sender_id: senderId,
                follower_id: senderId,
                current_follow_status: "accepted",
                follow_back_available: result.followBackAvailable,
              },
            }
          : n
      ));
      setFollowRequestStates((prev) => ({
        ...prev,
        [notif.id]: result.followBackAvailable ? "follow_back" : "following",
      }));
      // Confirm with the server's live status.
      loadNotifications(true).then(() =>
        setFollowRequestStates((prev) => {
          const next = { ...prev };
          delete next[notif.id];
          return next;
        }),
      );
    } catch (error) {
      console.error("Accept follow error:", error);
      loadNotifications(true);
      setFollowRequestStates((prev) => {
        const next = { ...prev };
        if (previousFollowState) next[notif.id] = previousFollowState;
        else delete next[notif.id];
        return next;
      });
    } finally {
      setFollowActionLoadingId(null);
    }
  }, [followRequestStates, loadNotifications]);

  const handleDeclineFollow = useCallback(async (notif: AppNotification) => {
    const senderId = notif.data?.follower_id || notif.data?.sender_id;
    if (!senderId) return;
    const previousFollowState = followRequestStates[notif.id];
    setFollowActionLoadingId(notif.id);
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    setFollowRequestStates((prev) => {
      const next = { ...prev };
      delete next[notif.id];
      return next;
    });
    try {
      await feedApi.declineFollowRequest(senderId);
    } catch (error) {
      console.error("Decline follow error:", error);
      loadNotifications(true);
      setFollowRequestStates((prev) => {
        const next = { ...prev };
        if (previousFollowState) next[notif.id] = previousFollowState;
        else delete next[notif.id];
        return next;
      });
    } finally {
      setFollowActionLoadingId(null);
    }
  }, [followRequestStates, loadNotifications]);

  const handleFollowBack = useCallback(async (notif: AppNotification) => {
    const senderId = notif.data?.follower_id || notif.data?.sender_id;
    if (!senderId) return;
    const previousFollowState = followRequestStates[notif.id];
    setFollowActionLoadingId(notif.id);
    setFollowRequestStates((prev) => ({
      ...prev,
      [notif.id]: "following",
    }));
    setNotifications((prev) => prev.map((n) =>
      n.id === notif.id
        ? {
            ...n,
            data: {
              ...(n.data || {}),
              current_follow_status: "accepted",
              follow_back_available: false,
            },
          }
        : n
    ));
    try {
      const result = await feedApi.followUser(senderId);
      const nextState = result.status === "accepted" ? "following" : "requested";
      const newFollowStatus = result.status as "none" | "pending" | "accepted";
      // Sync feedStore so follow buttons across the feed reflect the new status
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.user.id === senderId
            ? { ...p, user: { ...p.user, isFollowing: result.status === "accepted", followStatus: newFollowStatus } }
            : p
        ),
        suggestedUsers: state.suggestedUsers.map((u) =>
          u.id === senderId
            ? { ...u, isFollowing: result.status === "accepted", followStatus: newFollowStatus }
            : u
        ),
      }));
      setNotifications((prev) => prev.map((n) =>
        n.id === notif.id
          ? {
              ...n,
              data: {
                ...(n.data || {}),
                current_follow_status: result.status,
                follow_back_available: false,
              },
            }
          : n
      ));
      setFollowRequestStates((prev) => ({
        ...prev,
        [notif.id]: nextState,
      }));
      loadNotifications(true).then(() =>
        setFollowRequestStates((prev) => {
          const next = { ...prev };
          delete next[notif.id];
          return next;
        }),
      );
    } catch (error) {
      console.error("Follow back error:", error);
      loadNotifications(true);
      setFollowRequestStates((prev) => {
        const next = { ...prev };
        if (previousFollowState) next[notif.id] = previousFollowState;
        else delete next[notif.id];
        return next;
      });
    } finally {
      setFollowActionLoadingId(null);
    }
  }, [followRequestStates, loadNotifications]);

  const handleCancelFollowBack = useCallback(async (notif: AppNotification) => {
    const senderId = notif.data?.follower_id || notif.data?.sender_id;
    if (!senderId) return;
    const previousFollowState = followRequestStates[notif.id];
    setFollowActionLoadingId(notif.id);
    setFollowRequestStates((prev) => ({ ...prev, [notif.id]: "follow_back" }));
    try {
      await feedApi.unfollowUser(senderId);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.user.id === senderId
            ? { ...p, user: { ...p.user, isFollowing: false, followStatus: "none" } }
            : p
        ),
        suggestedUsers: state.suggestedUsers.map((u) =>
          u.id === senderId ? { ...u, isFollowing: false, followStatus: "none" } : u
        ),
      }));
    } catch (error) {
      console.error("Cancel follow error:", error);
      setFollowRequestStates((prev) => {
        const next = { ...prev };
        if (previousFollowState) next[notif.id] = previousFollowState;
        else delete next[notif.id];
        return next;
      });
    } finally {
      setFollowActionLoadingId(null);
    }
  }, [followRequestStates]);

  const handleNotifPress = useCallback(
    async (notif: AppNotification) => {
      markRead(notif.id);
      const type = normalizeType(notif.type);
      const data = notif.data || {};
      const moderationParams = {
        postStatus: data.current_status || "pending",
        moderationType: type,
        adminRemarks: data.admin_remarks ?? null,
        directLoad: true,
      };

      if (MODERATION_TYPES.includes(type) && data.post_id) {
        // Recipes and normal posts both use the post detail screen.
        (navigation as any).navigate("RecipeDetail", {
          postId: data.post_id,
          ...moderationParams,
        });
        return;
      }

      if ((type === "COMMENT_POST" || type === "COMMENT_REPLY" || type === "COMMENT_LIKE") && data.post_id) {
        let deletedCommentMessage: string | null = null;
        let parentCommentId = data.parent_comment_id ?? null;
        let commentAncestorIds: string[] = [];
        if (data.comment_id) {
          try {
            const status = await feedApi.getCommentStatus(data.post_id, data.comment_id);
            parentCommentId = status.parentCommentId ?? parentCommentId;
            commentAncestorIds = status.ancestorIds || [];
            if (!status.exists || !status.isActive) {
              deletedCommentMessage = "This comment has been deleted.";
            }
          } catch {
            deletedCommentMessage = "This comment has been deleted.";
          }
        }
        const commentParams = {
          openComments: true,
          commentId: data.comment_id,
          parentCommentId,
          commentAncestorIds,
          focusCommentInput: type === "COMMENT_REPLY" && !deletedCommentMessage,
          hideTabBar: true,
          fromNotification: true,
          deletedCommentMessage,
        };
        // Opens with the comments showing and the comment highlighted.
        (navigation as any).navigate("RecipeDetail", {
          postId: data.post_id,
          ...commentParams,
        });
        return;
      }

      if ((type === "LIKE_POST" || type === "REPORT_ACTION") && data.post_id) {
        (navigation as any).navigate("RecipeDetail", { postId: data.post_id });
        return;
      }

      if ((type === "FOLLOW_REQUEST" || type === "FOLLOW_NEW" || type === "FOLLOW_SUCCESS") && (data.follower_id || data.sender_id || notif.senderId)) {
        navigateToProfile(navigation, data.follower_id || data.sender_id || notif.senderId, useAuthStore.getState().user?.user_id);
        return;
      }

      if (type === "MEAL_REMINDER") {
        (navigation as any).getParent()?.navigate("MealPlanTab");
        return;
      }

      if (type === "HELP_REPLY") {
        (navigation as any).getParent()?.navigate("ProfileTab", { screen: "HelpSupport" });
        return;
      }

      if (type === "SUBSCRIPTION_DUE") {
        (navigation as any).getParent()?.navigate("ProfileTab", { screen: "Subscriptions" });
        return;
      }

      if (type === "DELETION_UPDATE") {
        (navigation as any).getParent()?.navigate("ProfileTab", { screen: "DeleteAccount" });
      }
    },
    [markRead, navigation],
  );

  // ── Derived ───────────────────────────────────────────────────────────────

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activePagination = paginationByTab[activeTab];

  const notificationSectionData = useMemo(() => {
    const todayKey = getManilaDateKey(new Date());
    const today: AppNotification[] = [];
    const earlier: AppNotification[] = [];

    notifications
      .filter((n) => {
        if (activeTab === "all") return true;
        const cat = n.category || getCategory(n.type);
        return cat === activeTab;
      })
      .sort((a, b) => compareDesc(parseNotificationDate(a.createdAt), parseNotificationDate(b.createdAt)))
      .forEach((notification) => {
        const notificationDate = parseNotificationDate(notification.createdAt);
        if (getManilaDateKey(notificationDate) === todayKey) {
          today.push(notification);
        } else {
          earlier.push(notification);
        }
      });

    const sections = [
      ...(today.length > 0 ? [{ title: "Today", data: today }] : []),
      ...(earlier.length > 0 ? [{ title: "Earlier", data: earlier.slice(0, earlierVisibleCount) }] : []),
    ];

    return {
      sections,
      earlierTotal: earlier.length,
      earlierRemaining: Math.max(earlier.length - earlierVisibleCount, 0),
      hasFilteredNotifications: today.length > 0 || earlier.length > 0,
    };
  }, [
    activeTab,
    earlierVisibleCount,
    notifications,
  ]);

  // ── Render helpers ────────────────────────────────────────────────────────

  const handleSeePreviousNotifications = useCallback(() => {
    loadPreviousNotifications();
  }, [loadPreviousNotifications]);

  const renderPreviousNotificationsButton = useCallback(() => {
    if (!notificationSectionData.hasFilteredNotifications) return null;

    const shouldShowButton =
      activePagination.hasMore ||
      (activeTab !== "all" && !activePagination.exhausted);

    if (!shouldShowButton) {
      return activePagination.exhausted ? (
        <View style={{ alignItems: "center", paddingTop: 20, paddingBottom: 36 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textFaint }}>
            You're at the end of the notifications
          </Text>
        </View>
      ) : null;
    }

    return (
      <View
        style={{
          alignItems: "center",
          paddingTop: 24,
          paddingBottom: 40,
          paddingHorizontal: 20,
        }}
      >
        <TouchableOpacity
          activeOpacity={0.78}
          disabled={isLoadingPreviousNotifications}
          onPress={handleSeePreviousNotifications}
          style={{
            minWidth: 250,
            height: 44,
            justifyContent: "center",
            paddingHorizontal: 24,
            borderRadius: 999,
            backgroundColor: palette.card,
            borderWidth: 1,
            borderColor: palette.hairline,
            alignItems: "center",
            opacity: isLoadingPreviousNotifications ? 0.7 : 1,
          }}
        >
          {isLoadingPreviousNotifications ? (
            <ActivityIndicator size="small" color={palette.green} />
          ) : (
            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.isDark ? "#9bbaa9" : palette.green }}>
              See previous notifications
            </Text>
          )}
        </TouchableOpacity>
      </View>
    );
  }, [
    activePagination.exhausted,
    activePagination.hasMore,
    activeTab,
    handleSeePreviousNotifications,
    isLoadingPreviousNotifications,
    notificationSectionData.hasFilteredNotifications,
    theme.isDark,
  ]);

  const renderActionButtons = (notif: AppNotification) => {
    const { isRead } = notif;
    const type = normalizeType(notif.type);

    if (type === "FOLLOW_REQUEST") {
      // The backend persists current_follow_status onto the notification
      // when it's accepted/declined (see acceptFollow/declineFollow), so a
      // fresh load — after a reload, not just the in-session optimistic
      // state — must check it. The old fallback only looked at
      // follow_back_available, which is false whenever the two accounts
      // already mutually follow each other, wrongly falling through to
      // "pending" (showing Accept/Decline again) for a request that was
      // genuinely already accepted.
      // viewer_follow_status is computed live by the server: whether I
      // follow the requester back right now (accepted / pending / none).
      const viewerFollowStatus = notif.data?.viewer_follow_status;
      const followState =
        followRequestStates[notif.id] ??
        (notif.data?.current_follow_status === "accepted"
          ? viewerFollowStatus === "accepted"
            ? "following"
            : viewerFollowStatus === "pending"
              ? "requested"
              : notif.data?.follow_back_available
                ? "follow_back"
                : "following"
          : notif.data?.follow_back_available
            ? "follow_back"
            : "pending");

      if (followState === "follow_back") {
        return (
          <TouchableOpacity
            style={actionPill(palette.green, followActionLoadingId === notif.id)}
            activeOpacity={0.8}
            disabled={followActionLoadingId === notif.id}
            onPress={(event) => {
              event.stopPropagation();
              handleFollowBack(notif);
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>Follow back</Text>
          </TouchableOpacity>
        );
      }

      if (followState === "following") {
        return (
          <TouchableOpacity
            style={actionPill(theme.bgSubtle)}
            activeOpacity={0.8}
            disabled
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.textSecondary }}>Following</Text>
          </TouchableOpacity>
        );
      }

      if (followState === "requested") {
        return (
          <TouchableOpacity
            style={actionPill(theme.bgSubtle, followActionLoadingId === notif.id)}
            activeOpacity={0.8}
            disabled={followActionLoadingId === notif.id}
            onPress={(event) => {
              event.stopPropagation();
              handleCancelFollowBack(notif);
            }}
          >
            {followActionLoadingId === notif.id
              ? <ActivityIndicator size="small" color={theme.textSecondary} />
              : <Text style={{ fontSize: 13, fontWeight: "700", color: theme.textSecondary }}>Requested</Text>
            }
          </TouchableOpacity>
        );
      }

      // Always show Accept/Decline for pending follow requests
      return (
        <View style={{ flexDirection: "row", marginTop: 12, gap: 8, maxWidth: 300 }}>
          <TouchableOpacity
            style={{
              flex: 1, height: 36, borderRadius: 999, justifyContent: "center",
              backgroundColor: palette.green, alignItems: "center",
              opacity: followActionLoadingId === notif.id ? 0.7 : 1,
            }}
            activeOpacity={0.8}
            disabled={followActionLoadingId === notif.id}
            onPress={(event) => {
              event.stopPropagation();
              handleAcceptFollow(notif);
            }}
          >
            {followActionLoadingId === notif.id
              ? <ActivityIndicator size="small" color="#fff" />
              : <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>Accept</Text>
            }
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              flex: 1, height: 36, borderRadius: 999, justifyContent: "center",
              backgroundColor: "transparent", borderWidth: 1, borderColor: theme.border, alignItems: "center",
              opacity: followActionLoadingId === notif.id ? 0.7 : 1,
            }}
            activeOpacity={0.8}
            disabled={followActionLoadingId === notif.id}
            onPress={(event) => {
              event.stopPropagation();
              handleDeclineFollow(notif);
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.textSecondary }}>Decline</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (type === "MEAL_REMINDER") {
      return (
        <TouchableOpacity
          style={actionPill(palette.greenSoft)}
          activeOpacity={0.8}
          onPress={() => handleNotifPress(notif)}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: theme.isDark ? "#9bbaa9" : palette.green }}>View meal</Text>
        </TouchableOpacity>
      );
    }

    if (type === "chatbot_session") {
      return (
        <TouchableOpacity
          style={actionPill(theme.isDark ? "#2a2440" : "#ede9fe")}
          activeOpacity={0.8}
          onPress={() => markRead(notif.id)}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: "#7c3aed" }}>Resume chat</Text>
        </TouchableOpacity>
      );
    }

    if (type === "HELP_REPLY") {
      return (
        <TouchableOpacity
          style={actionPill(theme.isDark ? "#14303a" : "#e0f2fe")}
          activeOpacity={0.8}
          onPress={() => handleNotifPress(notif)}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: "#0891b2" }}>View reply</Text>
        </TouchableOpacity>
      );
    }

    if (type === "SUBSCRIPTION_DUE") {
      return (
        <TouchableOpacity
          style={actionPill(theme.isDark ? "#2a2440" : "#ede9fe")}
          activeOpacity={0.8}
          onPress={() => handleNotifPress(notif)}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: "#7c3aed" }}>Manage</Text>
        </TouchableOpacity>
      );
    }

    return null;
  };

  const renderItem = ({
    item,
    index,
    section,
  }: {
    item: AppNotification;
    index: number;
    section: { data: readonly AppNotification[] };
  }) => {
    const isTappable = true;
    const showActions = Platform.OS !== "web" || hoveredNotificationId === item.id;
    const hoverHandlers =
      Platform.OS === "web"
        ? ({
            onHoverIn: () => setHoveredNotificationId(item.id),
            onHoverOut: () => setHoveredNotificationId((prev) => (prev === item.id ? null : prev)),
          } as any)
        : {};

    // Each day's notifications form one rounded card: round the first and
    // last rows, and divide the rest with a hairline inset past the avatar.
    const isFirst = index === 0;
    const isLast = index === section.data.length - 1;
    const radius = 20;

    return (
      <TouchableOpacity
        onPress={() => handleNotifPress(item)}
        activeOpacity={isTappable ? 0.7 : 1}
        {...hoverHandlers}
        style={{
          marginHorizontal: 16,
          paddingLeft: 16, paddingRight: 14, paddingVertical: 14,
          backgroundColor: item.isRead ? palette.card : palette.unreadCard,
          borderTopLeftRadius: isFirst ? radius : 0,
          borderTopRightRadius: isFirst ? radius : 0,
          borderBottomLeftRadius: isLast ? radius : 0,
          borderBottomRightRadius: isLast ? radius : 0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <NotifAvatar type={item.type} senderAvatar={item.senderAvatar || item.data?.sender_avatar || null} theme={theme} />

          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <Text
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontWeight: item.isRead ? "600" : "700",
                  color: theme.text,
                  lineHeight: 20,
                }}
                numberOfLines={2}
              >
                {item.title}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: item.isRead ? "500" : "700",
                    color: item.isRead ? theme.textFaint : palette.orange,
                  }}
                >
                  {formatTimeAgo(item.createdAt)}
                </Text>
                {!item.isRead && (
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.orange }} />
                )}
              </View>
            </View>
            <Text
              style={{
                fontSize: 14,
                color: item.isRead ? theme.textMuted : theme.textSecondary,
                marginTop: 3,
                lineHeight: 20,
              }}
              numberOfLines={MESSAGE_PREVIEW_LINES}
              ellipsizeMode="tail"
            >
              {item.message}
            </Text>

            {renderActionButtons(item)}
          </View>

          {showActions && (
            <TouchableOpacity
              onPress={(event) => {
                event.stopPropagation();
                hainAlert("Notification", "", [
                  { text: item.isRead ? "Already read" : "Mark as read", onPress: () => !item.isRead && markRead(item.id) },
                  { text: "Delete", style: "destructive", onPress: () => deleteNotification(item) },
                  { text: "Cancel", style: "cancel" },
                ]);
              }}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{ marginLeft: 6, marginTop: 1, padding: 2 }}
              accessibilityLabel="Notification options"
            >
              <Ionicons name="ellipsis-vertical" size={16} color={theme.textFaint} />
            </TouchableOpacity>
          )}
        </View>

        {!isLast && (
          <View
            style={{
              position: "absolute",
              left: 78, right: 0, bottom: 0,
              height: 1,
              backgroundColor: palette.hairline,
            }}
          />
        )}
      </TouchableOpacity>
    );
  };

  // ── JSX ───────────────────────────────────────────────────────────────────

  const markAllRead = () => {
    feedApi.markAllNotificationsRead()
      .then(() => NotificationService.syncBadge())
      .catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const activeTabLabel = TABS.find((t) => t.key === activeTab)?.label.toLowerCase() ?? "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.screen }} edges={["top"]}>
      {/* Header */}
      <View
        style={{
          flexDirection: "row", alignItems: "center",
          paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
          accessibilityLabel="Go back"
          style={{
            width: 40, height: 40, borderRadius: 20,
            backgroundColor: palette.card,
            alignItems: "center", justifyContent: "center",
            borderWidth: 1, borderColor: palette.hairline,
          }}
        >
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 24, fontWeight: "800", color: theme.text, letterSpacing: -0.3 }}>
            Notifications
          </Text>
          <Text style={{ fontSize: 13, color: unreadCount > 0 ? palette.orange : theme.textMuted, fontWeight: "600", marginTop: 1 }}>
            {unreadCount > 0
              ? `${unreadCount} new ${unreadCount === 1 ? "notification" : "notifications"}`
              : "You're all caught up"}
          </Text>
        </View>

        {unreadCount > 0 && (
          <TouchableOpacity
            onPress={markAllRead}
            activeOpacity={0.75}
            accessibilityLabel="Mark all as read"
            style={{
              flexDirection: "row", alignItems: "center", gap: 5,
              height: 34, paddingHorizontal: 12, borderRadius: 999,
              backgroundColor: palette.greenSoft,
            }}
          >
            <Ionicons name="checkmark-done" size={16} color={theme.isDark ? "#9bbaa9" : palette.green} />
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.isDark ? "#9bbaa9" : palette.green }}>
              Read all
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Category tabs */}
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingTop: 10, paddingBottom: 6 }}
        >
          {TABS.map((tab) => {
            const tabUnread = tab.key === "all"
              ? notifications.filter((n) => !n.isRead).length
              : notifications.filter(
                  (n) => !n.isRead && (n.category || getCategory(n.type)) === tab.key
                ).length;
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.75}
                style={{
                  flexDirection: "row", alignItems: "center", gap: 6,
                  height: 36, paddingHorizontal: 16,
                  borderRadius: 999,
                  backgroundColor: isActive ? palette.green : palette.card,
                  borderWidth: 1,
                  borderColor: isActive ? palette.green : palette.hairline,
                }}
              >
                <Text
                  style={{
                    fontSize: 13, fontWeight: "700",
                    color: isActive ? "#ffffff" : theme.textSecondary,
                  }}
                >
                  {tab.label}
                </Text>
                {tabUnread > 0 && (
                  <View
                    style={{
                      minWidth: 18, height: 18, borderRadius: 9,
                      backgroundColor: isActive ? "rgba(255,255,255,0.22)" : palette.orange,
                      alignItems: "center", justifyContent: "center",
                      paddingHorizontal: 5,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "800", color: "#ffffff" }}>
                      {tabUnread}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="large" color={palette.green} />
        </View>
      ) : (
        <SectionList
          sections={notificationSectionData.sections}
          keyExtractor={(item) => item.id}
          extraData={tick}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={[palette.green]}
              tintColor={palette.green}
            />
          }
          ListEmptyComponent={
            <View
              style={{
                flex: 1, alignItems: "center", justifyContent: "center",
                paddingVertical: 96, paddingHorizontal: 40,
              }}
            >
              <View
                style={{
                  width: 96, height: 96, borderRadius: 48,
                  backgroundColor: palette.greenSoft,
                  alignItems: "center", justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: 64, height: 64, borderRadius: 32,
                    backgroundColor: palette.card,
                    alignItems: "center", justifyContent: "center",
                  }}
                >
                  <Ionicons name="notifications" size={30} color={theme.isDark ? "#9bbaa9" : palette.green} />
                </View>
              </View>
              <Text style={{ fontSize: 18, fontWeight: "800", color: theme.text, marginTop: 20 }}>
                {activeTab === "all" ? "You're all caught up" : `No ${activeTabLabel} notifications`}
              </Text>
              <Text style={{ fontSize: 14, color: theme.textMuted, marginTop: 6, textAlign: "center", lineHeight: 20 }}>
                Likes, comments, new followers and meal reminders will show up here.
              </Text>
            </View>
          }
          renderItem={renderItem}
          ListFooterComponent={renderPreviousNotificationsButton}
          renderSectionHeader={({ section }) => (
            <View
              style={{
                flexDirection: "row", alignItems: "baseline", gap: 6,
                paddingHorizontal: 22,
                paddingTop: section.title === "Today" ? 16 : 26,
                paddingBottom: 10,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "800", color: theme.text }}>
                {section.title}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textFaint }}>
                {section.data.length}
              </Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
};


export default NotificationsScreen;
