import "./global.css";
import React, { useEffect, useRef, useCallback } from "react";
import { AppState, AppStateStatus } from "react-native";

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

const MODERATION_TYPES = new Set([
  "POST_ACCEPTED", "POST_REJECTED", "POST_NEEDS_REVISION",
  "POST_UNDER_REVIEW", "REPORT_ACTION", "REPORT_SENT",
]);

function AppNotificationBridge() {
  const { showNotificationToast } = useNotificationToast();
  const shownIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  // 1. Foreground push → toast
  useEffect(() => {
    NotificationService.setForegroundToastHandler(showNotificationToast);
    return () => NotificationService.setForegroundToastHandler(null);
  }, [showNotificationToast]);

  // 2. Background notification tap → toast
  useEffect(() => {
    NotificationService.setTapToastHandler(showNotificationToast);
    return () => NotificationService.setTapToastHandler(null);
  }, [showNotificationToast]);

  // 3. Check once on mount + once when app returns to foreground
  const checkOnce = useCallback(async () => {
    try {
      const notifications = await feedApi.getNotifications({ refresh: true });

      // Collect ALL new unread moderation notifications not yet shown
      const freshOnes = notifications.filter(
        (n) => !n.isRead && MODERATION_TYPES.has(n.type) && !shownIdsRef.current.has(n.id)
      );
      if (freshOnes.length === 0) return;

      // Mark every one as handled immediately so future polls don't re-trigger them
      freshOnes.forEach((n) => shownIdsRef.current.add(n.id));

      // Show a toast only for the most recent one; merge type + id into data so
      // showNotificationToast routes to the correct Category B handler (not social)
      const latest = freshOnes[0];
      showNotificationToast(
        { ...latest.data, type: latest.type, notification_id: latest.id },
        latest.message
      );
    } catch {
      // silent fail
    }
  }, [showNotificationToast]);

  useEffect(() => {
    checkOnce();

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const wasBackground =
        appStateRef.current === "background" || appStateRef.current === "inactive";
      appStateRef.current = nextState;
      if (nextState === "active" && wasBackground) checkOnce();
    };

    const sub = AppState.addEventListener("change", handleAppStateChange);

    return () => {
      sub.remove();
    };
  }, [checkOnce]);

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
          <AppNotificationBridge />
          <RootNavigator />
          <StatusBar style="auto" />
        </NotificationToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
