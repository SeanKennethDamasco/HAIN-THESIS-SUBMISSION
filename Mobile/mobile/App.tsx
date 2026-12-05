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
import AppLoadingHost from "./src/components/AppLoadingHost";
import SafeBoundary from "./src/components/SafeBoundary";
import { Image, Text, TouchableOpacity, View } from "react-native";
import GroceryFolderPickerHost from "./src/components/GroceryFolderPickerHost";
import DishAddedPopup from "./src/components/DishAddedPopup";
import PantryChangePopup from "./src/components/PantryChangePopup";
import SavedLocallyToast from "./src/components/SavedLocallyToast";
import { initOfflineSync, onOfflineSynced } from "./src/utils/offlineSync";
import { usePantryStore } from "./src/store/pantryStore";
import { useGroceryStore } from "./src/store/groceryStore";
import { useMeasurementStore } from "./src/store/measurementStore";
import { useSuggestionPrefsStore } from "./src/store/suggestionPrefsStore";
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
    // Decimal vs fraction amounts (0.5 cup / ½ cup), remembered on the phone.
    useMeasurementStore.getState().init();
    // Settings → Meal Suggestions ("Hide dishes with my allergens").
    useSuggestionPrefsStore.getState().init();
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
      // Tapped while the app was closed: wait until the saved login is
      // restored and the main screens exist (fonts, session check…), then go.
      const canNavigate =
        rootNavigationRef.isReady() &&
        useAuthStore.getState().isAuthenticated &&
        !!rootNavigationRef.getRootState()?.routeNames?.includes("Main");
      if (!canNavigate) {
        if (attempt < 80) {
          setTimeout(() => openNotificationTarget(data, attempt + 1), 250);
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
      // Recipes and normal posts both open the post detail screen, with the
      // comments showing (and the comment highlighted) for comment activity.
      rootNavigationRef.navigate("Main", {
        screen: "FeedTab",
        params: {
          screen: "RecipeDetail",
          params: { postId, directLoad: true, ...commentParams },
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
        {/* Any render error anywhere: quietly remount the app (up to 3× in
            30s) instead of an error screen; then a friendly "Try again". */}
        <SafeBoundary
          name="App"
          retryAfterMs={250}
          maxRetries={3}
          fallback={(retry) => <AppErrorFallback onRetry={retry} />}
        >
        <NotificationToastProvider>
          <RootNavigator />
          {/* Centered loader over a dimmed, blurred screen (meal suggestions, meal plan) */}
          <AppLoadingHost />
          {/* HAIN-themed replacement for native Alert.alert (see hainAlert) */}
          <HainAlertHost />
          {/* "Which grocery folder?" sheet (see utils/addToGrocery) */}
          <GroceryFolderPickerHost />
          {/* "Dish added" popup with photo (Meal Plan recipe picks) */}
          <DishAddedPopup />
          {/* "Added / Updated / Removed" after every pantry change */}
          <PantryChangePopup />
          {/* "Saved on this phone" when a pantry/grocery change is made offline */}
          <SavedLocallyToast />
          <ConnectionBanner />
          <StatusBar style="auto" animated />
        </NotificationToastProvider>
        </SafeBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Shown only if the app keeps failing to recover on its own. */
function AppErrorFallback({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center", padding: 32 }}>
      <Image source={require("./assets/images/inoRobot.png")} style={{ width: 120, height: 132 }} resizeMode="contain" />
      <Text style={{ marginTop: 16, fontSize: 18, color: "#194132", fontFamily: "Montserrat_700Bold", textAlign: "center" }}>
        Ino needs a second
      </Text>
      <Text style={{ marginTop: 6, fontSize: 14, color: "#6b7280", fontFamily: "Montserrat_400Regular", textAlign: "center" }}>
        Something didn&apos;t load right. Let&apos;s try that again.
      </Text>
      <TouchableOpacity
        onPress={onRetry}
        activeOpacity={0.8}
        style={{ marginTop: 20, backgroundColor: "#CD6C37", borderRadius: 14, paddingHorizontal: 28, paddingVertical: 14 }}
      >
        <Text style={{ color: "#ffffff", fontSize: 16, fontFamily: "Montserrat_600SemiBold" }}>Try again</Text>
      </TouchableOpacity>
    </View>
  );
}
