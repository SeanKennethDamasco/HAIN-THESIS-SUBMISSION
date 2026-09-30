import "./global.css";
import React, { useEffect } from "react";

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
import { NotificationToastProvider } from "./src/context/NotificationToastContext";
import {
  useFonts,
  Montserrat_400Regular,
  Montserrat_500Medium,
  Montserrat_600SemiBold,
  Montserrat_700Bold,
} from "@expo-google-fonts/montserrat";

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
      if (!rootNavigationRef.isReady()) {
        if (attempt < 10) {
          setTimeout(() => openNotificationTarget(data, attempt + 1), 150);
        }
        return;
      }
      // Tapping a phone notification reads it (and updates the icon badge).
      if (attempt === 0 && data?.notification_id) {
        feedApi
          .markNotificationRead(String(data.notification_id))
          .then(() => NotificationService.syncBadge())
          .catch(() => {});
      }
      const postId = data?.post_id;
      if (!postId) {
        // Follows → that person's profile; anything else → the notifications list.
        const userId = data?.follower_id ?? data?.sender_id;
        if (userId && String(data?.type || "").startsWith("FOLLOW")) {
          rootNavigationRef.navigate("Main", {
            screen: "FeedTab",
            params: { screen: "UserProfile", params: { userId: String(userId) } },
          } as never);
        } else {
          rootNavigationRef.navigate("Main", {
            screen: "FeedTab",
            params: { screen: "Notifications" },
          } as never);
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
