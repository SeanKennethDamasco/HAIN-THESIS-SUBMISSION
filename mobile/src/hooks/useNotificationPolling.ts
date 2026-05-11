import { useEffect, useRef } from "react";
import { feedApi } from "../api/feedApi";

/**
 * One-time check for unread notifications on initial mount (app launch).
 * No periodic polling — real-time in-app toasts come from the push listener
 * wired in NotificationToastContext via expoNotifications.
 */
export function useNotificationPolling(
  onCountUpdate: (count: number) => void,
  enabled = true,
) {
  const hasFetchedRef = useRef(false);
  const onCountUpdateRef = useRef(onCountUpdate);
  onCountUpdateRef.current = onCountUpdate;

  useEffect(() => {
    if (!enabled || hasFetchedRef.current) return;
    hasFetchedRef.current = true;

    feedApi
      .getUnreadNotificationCount()
      .then((count) => onCountUpdateRef.current(count))
      .catch(() => {});
  }, [enabled]);
}
