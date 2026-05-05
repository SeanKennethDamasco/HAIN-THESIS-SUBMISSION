import "./global.css";
import React, { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import RootNavigator, { rootNavigationRef } from "./src/navigation/RootNavigator";
import { useAuthStore } from "./src/store/authStore";
import { feedApi } from "./src/api/feedApi";
import NotificationService from "./src/services/notifications/expoNotifications";
import {
  NotificationToastProvider,
  useNotificationToast,
} from "./src/context/NotificationToastContext";

// Wires the foreground push listener to the global toast context
function NotificationBridge() {
  const { showNotificationToast } = useNotificationToast();

  useEffect(() => {
    NotificationService.setForegroundToastHandler(showNotificationToast);
    return () => NotificationService.setForegroundToastHandler(null);
  }, [showNotificationToast]);

  return null;
}

export default function App() {
  const { loadUser, isAuthenticated } = useAuthStore();

  useEffect(() => {
    loadUser();
  }, []);

  useEffect(() => {
    const openNotificationTarget = async (data: Record<string, any>, attempt = 0) => {
      const postId = data?.post_id;
      if (!postId) return;
      if (!rootNavigationRef.isReady()) {
        if (attempt < 10) {
          setTimeout(() => openNotificationTarget(data, attempt + 1), 150);
        }
        return;
      }

      const postType = data?.post_type || "standard";
      const type = data?.type || "";
      let commentParams = {};
      if (data?.comment_id) {
        try {
          const status = await feedApi.getCommentStatus(postId, data.comment_id);
          commentParams = {
            openComments: true,
            commentId: data.comment_id,
            parentCommentId: status.parentCommentId ?? data.parent_comment_id ?? null,
            commentAncestorIds: status.ancestorIds || data.comment_ancestor_ids || [],
            focusCommentInput: type === "COMMENT_REPLY",
            hideTabBar: true,
            fromNotification: true,
          };
        } catch {
          commentParams = {
            openComments: true,
            commentId: data.comment_id,
            parentCommentId: data.parent_comment_id ?? null,
            commentAncestorIds: data.comment_ancestor_ids || [],
            focusCommentInput: type === "COMMENT_REPLY",
            hideTabBar: true,
            fromNotification: true,
          };
        }
      }
      if (postType === "recipe") {
        rootNavigationRef.navigate("Main", {
          screen: "FeedTab",
          params: { screen: "RecipeDetail", params: { postId, directLoad: true, ...commentParams } },
        });
        return;
      }

      rootNavigationRef.navigate("Main", {
        screen: "FeedTab",
        params: {
          screen: "PostFeed",
          params: { postId, singlePostOnly: true, directLoad: true, ...commentParams },
        },
      });
    };

    NotificationService.initialize((data) => openNotificationTarget(data));
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    NotificationService.registerPushToken().catch((error) => {
      console.log("Push token registration skipped:", error?.message || error);
    });
    import("./src/api/feedApi")
      .then(({ feedApi }) => feedApi.prefetchNotifications().catch(() => {}))
      .catch(() => {});
  }, [isAuthenticated]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <NotificationToastProvider>
          <NotificationBridge />
          <RootNavigator />
          <StatusBar style="auto" />
        </NotificationToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
