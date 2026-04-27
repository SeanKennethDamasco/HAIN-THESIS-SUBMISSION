import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Image,
  AppState,
  AppStateStatus,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, AppNotification } from "../../api/feedApi";

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatTimeAgo(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
  const diffInMinutes = Math.floor(
    (now.getTime() - date.getTime()) / (1000 * 60),
  );
  if (diffInMinutes < 1) return "Just now";
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)}h ago`;
  return `${Math.floor(diffInMinutes / 1440)}d ago`;
}

// Sub-badge shown at the bottom-right corner of a sender avatar
type BadgeCfg = {
  name: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  bg: string;
};

function getSubBadge(type: string): BadgeCfg | null {
  switch (type) {
    case "post_like":
      return { name: "heart", color: "#e11d48", bg: "#ffe4e6" };
    case "post_comment":
      return { name: "chatbubble", color: "#d97706", bg: "#fef3c7" };
    case "follow_request":
      return { name: "person-add", color: "#2563eb", bg: "#dbeafe" };
    case "follow_accept":
      return { name: "checkmark-circle", color: "#16a34a", bg: "#dcfce7" };
    default:
      return null;
  }
}

// Full-circle icon for system / meal / chatbot notifications (no sender avatar)
type IconCfg = {
  name: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  bg: string;
};

function getSystemIcon(type: string): IconCfg {
  switch (type) {
    case "meal_plan_today":
      return { name: "restaurant-outline", color: "#194132", bg: "#d1fae5" };
    case "meal_prep_reminder":
      return { name: "time-outline", color: "#ea580c", bg: "#ffedd5" };
    case "chatbot_session":
      return { name: "hardware-chip-outline", color: "#7c3aed", bg: "#ede9fe" };
    default:
      return { name: "notifications-outline", color: "#6b7280", bg: "#f3f4f6" };
  }
}

const PERSONAL_TYPES = [
  "post_like",
  "post_comment",
  "follow_request",
  "follow_accept",
];

// ─── Avatar component ────────────────────────────────────────────────────────

const NotifAvatar = ({
  type,
  senderAvatar,
}: {
  type: string;
  senderAvatar?: string | null;
}) => {
  const isPersonal = PERSONAL_TYPES.includes(type);

  if (isPersonal) {
    const badge = getSubBadge(type);
    return (
      <View style={{ marginRight: 12, marginTop: 2, flexShrink: 0 }}>
        {senderAvatar ? (
          <Image
            source={{ uri: senderAvatar }}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: "#e5e7eb",
            }}
          />
        ) : (
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: "#e5e7eb",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="person" size={22} color="#9ca3af" />
          </View>
        )}
        {badge && (
          <View
            style={{
              position: "absolute",
              bottom: -2,
              right: -2,
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: badge.bg,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 2,
              borderColor: "#ffffff",
            }}
          >
            <Ionicons name={badge.name} size={10} color={badge.color} />
          </View>
        )}
      </View>
    );
  }

  // System notification — plain coloured circle
  const icon = getSystemIcon(type);
  return (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: icon.bg,
        alignItems: "center",
        justifyContent: "center",
        marginRight: 12,
        marginTop: 2,
        flexShrink: 0,
      }}
    >
      <Ionicons name={icon.name} size={22} color={icon.color} />
    </View>
  );
};

// ─── Main screen ─────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 30_000;

const NotificationsScreen = () => {
  const navigation = useNavigation();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  // ── Data fetching ──────────────────────────────────────────────────────────

  const loadNotifications = useCallback(async (silent = false) => {
    if (!silent) {
      // Only show full spinner on first load; pull-to-refresh has its own indicator
    }
    try {
      const data = await feedApi.getNotifications();
      setNotifications(data);
    } catch (error) {
      console.error("Notifications load error:", error);
      setNotifications([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    loadNotifications();
    feedApi.markAllNotificationsRead().catch(() => {});
  }, []);

  // Poll every 30s while focused
  useFocusEffect(
    useCallback(() => {
      // Refresh list immediately on focus
      loadNotifications(true);

      intervalRef.current = setInterval(
        () => loadNotifications(true),
        POLL_INTERVAL_MS,
      );
      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      };
    }, [loadNotifications]),
  );

  // Pause polling when app goes to background
  useEffect(() => {
    const sub = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (
          appStateRef.current.match(/inactive|background/) &&
          nextState === "active"
        ) {
          loadNotifications(true);
          intervalRef.current = setInterval(
            () => loadNotifications(true),
            POLL_INTERVAL_MS,
          );
        } else if (nextState.match(/inactive|background/)) {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
        }
        appStateRef.current = nextState;
      },
    );
    return () => sub.remove();
  }, [loadNotifications]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadNotifications();
  }, [loadNotifications]);

  // ── Actions ────────────────────────────────────────────────────────────────

  const markRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    feedApi.markNotificationRead(id).catch(() => {});
  }, []);

  const handleAcceptFollow = useCallback(
    async (notif: AppNotification) => {
      const senderId = notif.data?.sender_id;
      if (!senderId) return;
      try {
        await feedApi.acceptFollowRequest(senderId);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)),
        );
      } catch (error) {
        console.error("Accept follow error:", error);
      }
    },
    [],
  );

  const handleDeclineFollow = useCallback(
    async (notif: AppNotification) => {
      const senderId = notif.data?.sender_id;
      if (!senderId) return;
      try {
        await feedApi.declineFollowRequest(senderId);
        setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
      } catch (error) {
        console.error("Decline follow error:", error);
      }
    },
    [],
  );

  const handleNotifPress = useCallback(
    (notif: AppNotification) => {
      markRead(notif.id);
      if (
        (notif.type === "post_like" || notif.type === "post_comment") &&
        notif.data?.post_id
      ) {
        navigation.goBack();
      } else if (
        notif.type === "follow_accept" &&
        notif.data?.sender_id
      ) {
        navigation.goBack();
      }
    },
    [markRead, navigation],
  );

  // ── Derived ────────────────────────────────────────────────────────────────

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // ── Render helpers ─────────────────────────────────────────────────────────

  const renderActionButtons = (notif: AppNotification) => {
    const { type, isRead } = notif;

    if (type === "follow_request" && !isRead) {
      return (
        <View style={{ flexDirection: "row", marginTop: 12, gap: 8 }}>
          <TouchableOpacity
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: "#1B4332",
              alignItems: "center",
            }}
            activeOpacity={0.8}
            onPress={() => handleAcceptFollow(notif)}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: "#fff" }}>
              Accept
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: "#f3f4f6",
              alignItems: "center",
            }}
            activeOpacity={0.8}
            onPress={() => handleDeclineFollow(notif)}
          >
            <Text
              style={{ fontSize: 15, fontWeight: "600", color: "#4b5563" }}
            >
              Decline
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (type === "meal_plan_today" || type === "meal_schedule") {
      return (
        <TouchableOpacity
          style={{
            marginTop: 10,
            alignSelf: "flex-start",
            paddingVertical: 7,
            paddingHorizontal: 16,
            borderRadius: 10,
            backgroundColor: "#d1fae5",
          }}
          activeOpacity={0.8}
          onPress={() => markRead(notif.id)}
        >
          <Text style={{ fontSize: 14, fontWeight: "600", color: "#1B4332" }}>
            View Meal
          </Text>
        </TouchableOpacity>
      );
    }

    if (type === "chatbot_session") {
      return (
        <TouchableOpacity
          style={{
            marginTop: 10,
            alignSelf: "flex-start",
            paddingVertical: 7,
            paddingHorizontal: 16,
            borderRadius: 10,
            backgroundColor: "#ede9fe",
          }}
          activeOpacity={0.8}
          onPress={() => markRead(notif.id)}
        >
          <Text style={{ fontSize: 14, fontWeight: "600", color: "#7c3aed" }}>
            Resume Chat
          </Text>
        </TouchableOpacity>
      );
    }

    return null;
  };

  const renderItem = ({ item }: { item: AppNotification }) => {
    const isFollowRequest = item.type === "follow_request";
    const isTappable = !isFollowRequest;

    return (
      <TouchableOpacity
        onPress={() => isTappable && handleNotifPress(item)}
        activeOpacity={isTappable ? 0.7 : 1}
        style={{
          paddingHorizontal: 20,
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: "#f9fafb",
          backgroundColor: !item.isRead ? "rgba(27,67,50,0.05)" : "#ffffff",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          {/* Avatar with sub-badge */}
          <NotifAvatar type={item.type} senderAvatar={item.senderAvatar} />

          {/* Content */}
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 15,
                fontWeight: "600",
                color: "#1f2937",
                lineHeight: 21,
              }}
            >
              {item.title}
            </Text>
            <Text
              style={{
                fontSize: 15,
                color: "#6b7280",
                marginTop: 2,
                lineHeight: 22,
              }}
            >
              {item.message}
            </Text>
            <Text
              style={{ fontSize: 12, color: "#d1d5db", marginTop: 4 }}
            >
              {formatTimeAgo(item.createdAt)}
            </Text>

            {/* Type-specific action buttons */}
            {renderActionButtons(item)}
          </View>

          {/* Unread dot */}
          {!item.isRead && (
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: "#1B4332",
                marginTop: 6,
                marginLeft: 8,
                flexShrink: 0,
              }}
            />
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // ── JSX ────────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: "#ffffff" }}
      edges={["top"]}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: "#f3f4f6",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={{ padding: 4, marginRight: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#374151" />
          </TouchableOpacity>
          <Text
            style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}
          >
            Notifications
          </Text>
          {unreadCount > 0 && (
            <View
              style={{
                marginLeft: 8,
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: 99,
                backgroundColor: "#1B4332",
              }}
            >
              <Text
                style={{ fontSize: 12, fontWeight: "700", color: "#ffffff" }}
              >
                {unreadCount}
              </Text>
            </View>
          )}
        </View>

        {unreadCount > 0 && (
          <TouchableOpacity
            onPress={() => {
              feedApi.markAllNotificationsRead().catch(() => {});
              setNotifications((prev) =>
                prev.map((n) => ({ ...n, isRead: true })),
              );
            }}
            activeOpacity={0.7}
          >
            <Text
              style={{ fontSize: 14, color: "#1B4332", fontWeight: "500" }}
            >
              Mark all read
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {isLoading ? (
        <View
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <ActivityIndicator size="large" color="#1B4332" />
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={["#1B4332"]}
              tintColor="#1B4332"
            />
          }
          ListEmptyComponent={
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingVertical: 96,
              }}
            >
              <Ionicons
                name="notifications-outline"
                size={56}
                color="#d1d5db"
              />
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: "600",
                  color: "#9ca3af",
                  marginTop: 16,
                }}
              >
                All caught up!
              </Text>
              <Text
                style={{ fontSize: 15, color: "#d1d5db", marginTop: 4 }}
              >
                No notifications yet.
              </Text>
            </View>
          }
          renderItem={renderItem}
        />
      )}
    </SafeAreaView>
  );
};

export default NotificationsScreen;
