import { useEffect, useRef, useCallback } from "react";
import { AppState, AppStateStatus } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { feedApi } from "../api/feedApi";

const POLL_INTERVAL_MS = 30_000;

/**
 * Polls the unread notification count every 30 seconds while the screen is
 * focused and the app is in the foreground. Pauses when the app backgrounds.
 */
export function useNotificationPolling(
  onCountUpdate: (count: number) => void,
  enabled = true,
) {
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const onCountUpdateRef = useRef(onCountUpdate);
  onCountUpdateRef.current = onCountUpdate;

  const fetchCount = useCallback(async () => {
    if (!enabled) return;
    try {
      const count = await feedApi.getUnreadNotificationCount();
      onCountUpdateRef.current(count);
    } catch {}
  }, [enabled]);

  const startPolling = useCallback(() => {
    if (intervalRef.current) return;
    fetchCount();
    intervalRef.current = setInterval(fetchCount, POLL_INTERVAL_MS);
  }, [fetchCount]);

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      startPolling();
      return stopPolling;
    }, [startPolling, stopPolling]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextState === "active"
      ) {
        startPolling();
      } else if (nextState.match(/inactive|background/)) {
        stopPolling();
      }
      appStateRef.current = nextState;
    });
    return () => {
      sub.remove();
      stopPolling();
    };
  }, [startPolling, stopPolling]);
}
