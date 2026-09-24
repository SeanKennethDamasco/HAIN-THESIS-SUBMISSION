import "./global.css";
import React, { useEffect, useRef, useCallback } from "react";
import { AppState, AppStateStatus } from "react-native";

import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import RootNavigator, {
  rootNavigationRef,
} from "./src/navigation/RootNavigator";
import { useAuthStore } from "./src/store/authStore";
import { useUIStore } from "./src/store/uiStore";
import { feedApi } from "./src/api/feedApi";
import NotificationService from "./src/services/notifications/expoNotifications";
import ConnectionBanner from "./src/components/ConnectionBanner";
import HainAlertHost from "./src/components/HainAlertHost";
import SavedLocallyToast from "./src/components/SavedLocallyToast";
import { initOfflineSync, onOfflineSynced } from "./src/utils/offlineSync";
import { usePantryStore } from "./src/store/pantryStore";
import { useGroceryStore } from "./src/store/groceryStore";
import {
  NotificationToastProvider,
  useNotificationToast,
} from "./src/context/NotificationToastContext";
import {
  useFonts,
  Montserrat_400Regular,
  Montserrat_500Medium,
  Montserrat_600SemiBold,
  Montserrat_700Bold,
} from "@expo-google-fonts/montserrat";

const MODERATION_TYPES = new Set([
  "POST_ACCEPTED",
  "POST_REJECTED",
  "POST_NEEDS_REVISION",
  "POST_UNDER_REVIEW",
  "REPORT_ACTION",
  "REPORT_SENT",
]);

function AppNotificationBridge() {
  const { showNotificationToast, showLaunchToast, resetLaunchToast } =
    useNotificationToast();
  const { isAuthenticated } = useAuthStore();
  const shownIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  // Wraps showNotificationToast so that push-delivered notifications are also
  // added to shownIdsRef — prevents the poll from re-showing the same toast
  const trackAndShow = useCallback(
    (data: Record<string, any>, body?: string) => {
      const notifId = data?.notification_id
        ? String(data.notification_id)
        : null;
      if (notifId) shownIdsRef.current.add(notifId);
      showNotificationToast(data, body);
    },
    [showNotificationToast],
  );

  // 1. Foreground push → toast
  useEffect(() => {
    NotificationService.setForegroundToastHandler(trackAndShow);
    return () => NotificationService.setForegroundToastHandler(null);
  }, [trackAndShow]);

  // 2. Background notification tap → toast
  useEffect(() => {
    NotificationService.setTapToastHandler(trackAndShow);
    return () => NotificationService.setTapToastHandler(null);
  }, [trackAndShow]);

  // 3. Poll DB for new unread moderation notifications, then show launch toast.
  // Launch toast is shown HERE (after moderation toasts are queued) so that
  // the order is always: moderation toasts → "You have X notifications".
  // The context's isActionToastRef guard defers the launch toast until the
  // moderation queue drains — no fixed timeouts, no race conditions.
  const checkOnce = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const notifications = await feedApi.getNotifications({ refresh: true });

      // Total unread count for the launch toast (all types, not just moderation)
      const totalUnread = notifications.filter((n) => !n.isRead).length;

      // Collect ALL new unread moderation notifications not yet shown
      const freshOnes = notifications.filter(
        (n) =>
          !n.isRead &&
          MODERATION_TYPES.has(n.type) &&
          !shownIdsRef.current.has(String(n.id)),
      );

      if (freshOnes.length > 0) {
        // Mark every one as handled immediately so future polls don't re-trigger them.
        // Use String() to match the format trackAndShow uses, preventing the same
        // notification from showing twice (once from push, once from the poll).
        freshOnes.forEach((n) => shownIdsRef.current.add(String(n.id)));

        if (freshOnes.length >= 2) {
          // Too many to show one-by-one — group into a single summary toast
          const counts: Record<string, number> = {};
          freshOnes.forEach((n) => {
            counts[n.type] = (counts[n.type] || 0) + 1;
          });
          showNotificationToast({
            type: "MODERATION_SUMMARY",
            category: "system",
            counts,
            total: freshOnes.length,
          });
        } else {
          // Show a toast for EACH fresh notification — the context queues them
          // so they appear one after another instead of all at once
          freshOnes.forEach((n) => {
            showNotificationToast(
              {
                ...n.data,
                type: n.type,
                notification_id: n.id,
                category: n.category,
              },
              n.message,
            );
          });
        }
      }

      // Always attempt launch toast after moderation toasts are queued.
      // isActionToastRef is already true (set synchronously by _show above),
      // so the context will defer this until the moderation queue drains.
      showLaunchToast(totalUnread);
    } catch {
      // silent fail
    }
  }, [isAuthenticated, showNotificationToast, showLaunchToast]);

  useEffect(() => {
    // Delay initial check so FeedScreen has time to mount, gain focus,
    // and call setToastEnabled(true) before we attempt to show a toast
    const initialTimer = setTimeout(checkOnce, 1500);

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const wasBackground =
        appStateRef.current === "background" ||
        appStateRef.current === "inactive";
      appStateRef.current = nextState;
      if (nextState === "active" && wasBackground) {
        // Reset so the launch toast can show again after returning from background.
        // Priority is still guaranteed: checkOnce queues moderation toasts first,
        // then calls showLaunchToast — the context defers it until the queue drains.
        resetLaunchToast();
        checkOnce();
      }
    };

    const sub = AppState.addEventListener("change", handleAppStateChange);

    // Poll every 15 s as a real-time fallback when push is unavailable
    // (e.g. Expo Go on Android disables push entirely).
    // Loop-safe: shownIdsRef bulk-marks all found notifications in one pass.
    const poll = setInterval(() => {
      if (appStateRef.current === "active") checkOnce();
    }, 15_000);

    return () => {
      clearTimeout(initialTimer);
      sub.remove();
      clearInterval(poll);
    };
  }, [checkOnce]);

  return null;
}

export default function App() {
  const { loadUser, isAuthenticated } = useAuthStore();
  const { initDarkMode } = useUIStore();

  useEffect(() => {
    loadUser();
    initDarkMode();
    // Offline pantry/grocery changes: sync on reconnect/foreground/sign-in,
    // then refresh the lists that screens read from the stores.
    initOfflineSync();
    const stopListening = onOfflineSynced(() => {
      usePantryStore.getState().loadItems();
      useGroceryStore.getState().syncFolderCounts();
    });
    return () => {
      stopListening();
    };
  }, []);

  useEffect(() => {
    const openNotificationTarget = async (
      data: Record<string, any>,
      attempt = 0,
    ) => {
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
          const status = await feedApi.getCommentStatus(
            postId,
            data.comment_id,
          );
          commentParams = {
            openComments: true,
            commentId: data.comment_id,
            parentCommentId:
              status.parentCommentId ?? data.parent_comment_id ?? null,
            commentAncestorIds:
              status.ancestorIds || data.comment_ancestor_ids || [],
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
          params: {
            screen: "RecipeDetail",
            params: { postId, directLoad: true, ...commentParams },
          },
        });
        return;
      }

      rootNavigationRef.navigate("Main", {
        screen: "FeedTab",
        params: {
          screen: "PostFeed",
          params: {
            postId,
            singlePostOnly: true,
            directLoad: true,
            ...commentParams,
          },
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

  const [fontsLoaded] = useFonts({
    Montserrat_400Regular,
    Montserrat_500Medium,
    Montserrat_600SemiBold,
    Montserrat_700Bold,
  });

  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <NotificationToastProvider>
          <AppNotificationBridge />
          <RootNavigator />
          {/* HAIN-themed replacement for native Alert.alert (see hainAlert) */}
          <HainAlertHost />
          {/* "Saved on this phone" when a pantry/grocery change is made offline */}
          <SavedLocallyToast />
          <ConnectionBanner />
          <StatusBar style="auto" animated />
        </NotificationToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
