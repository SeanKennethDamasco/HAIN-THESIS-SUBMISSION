import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { feedApi } from "../api/feedApi";
import NotificationService from "../services/notifications/expoNotifications";

/**
 * Keeps the unread-notification count fresh for the bell and the app icon
 * badge: on mount, whenever a push arrives while the app is open, and when
 * the app comes back to the foreground. Activity itself is announced by the
 * phone's own notifications (push), not by an in-app toast.
 */
export function useNotificationPolling(
  onCountUpdate: (count: number) => void,
  enabled = true,
) {
  const onCountUpdateRef = useRef(onCountUpdate);
  onCountUpdateRef.current = onCountUpdate;

  useEffect(() => {
    if (!enabled) return;

    const refresh = () => {
      feedApi
        .getUnreadNotificationCount()
        .then((count) => {
          onCountUpdateRef.current(count);
          NotificationService.setBadgeCount(count);
        })
        .catch(() => {});
    };

    refresh();
    const removePushListener = NotificationService.addReceivedListener(refresh);
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });

    return () => {
      removePushListener();
      appStateSub.remove();
    };
  }, [enabled]);
}
