import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, AppNotification } from "../../api/feedApi";

function formatTimeAgo(dateString: string): string {
  const now = new Date();
  const date = new Date(dateString);
  const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));
  if (diffInMinutes < 1) return "Just now";
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)}h ago`;
  return `${Math.floor(diffInMinutes / 1440)}d ago`;
}

function getNotifIcon(type: string): { name: React.ComponentProps<typeof Ionicons>["name"]; color: string; bg: string } {
  switch (type) {
    case "follow_request":
      return { name: "person-add-outline", color: "#194132", bg: "bg-primary-100" };
    case "follow_accept":
      return { name: "checkmark-circle-outline", color: "#2563eb", bg: "bg-blue-100" };
    case "post_like":
      return { name: "heart-outline", color: "#e11d48", bg: "bg-rose-100" };
    case "post_comment":
      return { name: "chatbubble-outline", color: "#d97706", bg: "bg-amber-100" };
    case "meal_plan_today":
      return { name: "restaurant-outline", color: "#194132", bg: "bg-emerald-100" };
    case "meal_prep_reminder":
      return { name: "time-outline", color: "#ea580c", bg: "bg-orange-100" };
    default:
      return { name: "notifications-outline", color: "#6b7280", bg: "bg-gray-100" };
  }
}

const mockNotifications: AppNotification[] = [
  {
    id: "mock-follow-request",
    type: "follow_request",
    title: "Follow request",
    message: "Maria Santos wants to follow your kitchen updates.",
    isRead: false,
    createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    data: { sender_id: "mock-user-maria" },
  },
  {
    id: "mock-follow-accept",
    type: "follow_accept",
    title: "Follow request accepted",
    message: "Juan Dela Cruz accepted your follow request.",
    isRead: false,
    createdAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
    data: { sender_id: "mock-user-juan" },
  },
  {
    id: "mock-post-like",
    type: "post_like",
    title: "New like",
    message: "Ana liked your Chicken Adobo meal plan post.",
    isRead: true,
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    data: { post_id: "mock-post-adobo" },
  },
  {
    id: "mock-post-comment",
    type: "post_comment",
    title: "New comment",
    message: "Miguel commented: “Looks good. Can I swap pork for chicken?”",
    isRead: true,
    createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    data: { post_id: "mock-post-menudo" },
  },
  {
    id: "mock-meal-plan-today",
    type: "meal_plan_today",
    title: "Meal planned today",
    message: "You have Chicken Adobo scheduled for lunch today.",
    isRead: false,
    createdAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    data: { meal_plan_id: "mock-meal-plan", recipe_id: "mock-adobo" },
  },
  {
    id: "mock-meal-prep-reminder",
    type: "meal_prep_reminder",
    title: "Start cooking soon",
    message: "Pork Sinigang is planned for dinner. Estimated cooking time: 45 mins.",
    isRead: false,
    createdAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    data: { meal_plan_id: "mock-meal-plan", recipe_id: "mock-sinigang" },
  },
];

const NotificationsScreen = () => {
  const navigation = useNavigation();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadNotifications = async () => {
    try {
      const data = await feedApi.getNotifications();
      setNotifications(data.length > 0 ? data : mockNotifications);
    } catch (error) {
      console.error("Notifications load error:", error);
      setNotifications(mockNotifications);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    // Mark all as read when screen opens
    feedApi.markAllNotificationsRead().catch(() => {});
  }, []);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadNotifications();
  }, []);

  const handleAcceptFollow = async (notif: AppNotification) => {
    const senderId = notif.data?.sender_id;
    if (!senderId) return;
    try {
      await feedApi.acceptFollowRequest(senderId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
      );
    } catch (error) {
      console.error("Accept follow error:", error);
    }
  };

  const handleDeclineFollow = async (notif: AppNotification) => {
    const senderId = notif.data?.sender_id;
    if (!senderId) return;
    try {
      await feedApi.declineFollowRequest(senderId);
      setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    } catch (error) {
      console.error("Decline follow error:", error);
    }
  };

  const handleNotifPress = async (notif: AppNotification) => {
    // Mark as read locally
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
    );
    feedApi.markNotificationRead(notif.id).catch(() => {});

    // Navigate based on type
    if ((notif.type === "post_like" || notif.type === "post_comment") && notif.data?.post_id) {
      // Navigate to feed — post navigation can be expanded later
      navigation.goBack();
    } else if (notif.type === "follow_accept" && notif.data?.sender_id) {
      navigation.goBack();
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-100">
        <View className="flex-row items-center">
          <TouchableOpacity onPress={() => navigation.goBack()} className="p-1 mr-3" activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={24} color="#374151" />
          </TouchableOpacity>
          <Text className="text-lg font-bold text-gray-900">Notifications</Text>
          {unreadCount > 0 && (
            <View className="ml-2 px-2 py-0.5 rounded-full bg-primary-600">
              <Text className="text-xs font-semibold text-white">{unreadCount}</Text>
            </View>
          )}
        </View>
        {unreadCount > 0 && (
          <TouchableOpacity
            onPress={() => {
              feedApi.markAllNotificationsRead().catch(() => {});
              setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
            }}
            activeOpacity={0.7}
          >
            <Text className="text-xs text-primary-600 font-medium">Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#194132" />
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={["#194132"]} />
          }
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center py-24">
              <Ionicons name="notifications-outline" size={56} color="#d1d5db" />
              <Text className="text-base font-semibold text-gray-400 mt-4">All caught up!</Text>
              <Text className="text-sm text-gray-300 mt-1">No notifications yet.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const icon = getNotifIcon(item.type);
            const isFollowRequest = item.type === "follow_request";

            return (
              <TouchableOpacity
                onPress={() => handleNotifPress(item)}
                activeOpacity={isFollowRequest ? 1 : 0.7}
                className={`px-5 py-4 border-b border-gray-50 ${!item.isRead ? "bg-primary-50/20" : "bg-white"}`}
              >
                <View className="flex-row items-start">
                  {/* Icon */}
                  <View className={`w-10 h-10 rounded-full ${icon.bg} items-center justify-center mr-3 mt-0.5 shrink-0`}>
                    <Ionicons name={icon.name} size={20} color={icon.color} />
                  </View>

                  {/* Content */}
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-gray-800">{item.title}</Text>
                    <Text className="text-sm text-gray-500 mt-0.5 leading-5">{item.message}</Text>
                    <Text className="text-xs text-gray-300 mt-1">{formatTimeAgo(item.createdAt)}</Text>

                    {/* Accept / Decline — only for follow requests that are unread */}
                    {isFollowRequest && !item.isRead && (
                      <View className="flex-row mt-3 gap-2">
                        <TouchableOpacity
                          className="flex-1 py-2.5 rounded-xl bg-primary-700 items-center"
                          activeOpacity={0.8}
                          onPress={() => handleAcceptFollow(item)}
                        >
                          <Text className="text-sm font-semibold text-white">Accept</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          className="flex-1 py-2.5 rounded-xl bg-gray-100 items-center"
                          activeOpacity={0.8}
                          onPress={() => handleDeclineFollow(item)}
                        >
                          <Text className="text-sm font-semibold text-gray-600">Decline</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>

                  {/* Unread dot */}
                  {!item.isRead && (
                    <View className="w-2 h-2 rounded-full bg-primary-500 mt-1.5 ml-2 shrink-0" />
                  )}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
};

export default NotificationsScreen;
