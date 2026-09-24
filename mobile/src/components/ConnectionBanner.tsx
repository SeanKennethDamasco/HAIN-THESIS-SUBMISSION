import React, { useEffect, useRef } from "react";
import { Animated, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import NetInfo from "@react-native-community/netinfo";
import Text from "./Text";
import { useUIStore, ConnectionIssue } from "../store/uiStore";
import { useAuthStore } from "../store/authStore";
import { useOfflineStore } from "../utils/offlineSync";

const MESSAGES: Record<Exclude<ConnectionIssue, null>, { text: string; icon: React.ComponentProps<typeof Ionicons>["name"] }> = {
  offline: { text: "You're offline — pantry & grocery changes will sync when you're back", icon: "cloud-offline-outline" },
  slow: { text: "Slow connection — still trying...", icon: "hourglass-outline" },
  unreachable: { text: "Connection error. Couldn't reach HAIN.", icon: "warning-outline" },
};

/**
 * Top-of-screen banner for connection problems (no network, slow requests,
 * server unreachable) with a Retry button. Mounted once at the app root so
 * it shows on every screen, including Login.
 */
export default function ConnectionBanner() {
  const insets = useSafeAreaInsets();
  const issue = useUIStore((s) => s.connectionIssue);
  const pendingCount = useOfflineStore((s) => s.pendingCount);
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      // isInternetReachable is null while unknown — only treat an explicit
      // false as offline.
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      if (online !== useUIStore.getState().isOnline) {
        useUIStore.getState().setOnlineStatus(online);
        if (online) useAuthStore.getState().refreshUser();
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    Animated.timing(slide, {
      toValue: issue ? 1 : 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [issue, slide]);

  const handleRetry = async () => {
    const state = await NetInfo.refresh();
    const online = state.isConnected !== false && state.isInternetReachable !== false;
    const ui = useUIStore.getState();
    ui.setOnlineStatus(online);
    if (online) {
      ui.setConnectionIssue(null);
      useAuthStore.getState().refreshUser();
    }
  };

  if (!issue) return null;
  const { icon } = MESSAGES[issue];
  const text =
    issue === "offline" && pendingCount > 0
      ? `You're offline — ${pendingCount} change${pendingCount !== 1 ? "s" : ""} waiting to sync`
      : MESSAGES[issue].text;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        elevation: 1000,
        opacity: slide,
        transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) }],
      }}
    >
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingBottom: 8,
          paddingHorizontal: 16,
          backgroundColor: issue === "slow" ? "#b45309" : "#b91c1c",
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <Ionicons name={icon} size={16} color="#fff" style={{ marginRight: 8 }} />
        <Text style={{ flex: 1, color: "#fff", fontSize: 13, fontWeight: "600" }} numberOfLines={2}>
          {text}
        </Text>
        {issue !== "slow" && (
          <TouchableOpacity
            onPress={handleRetry}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={{ backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}
          >
            <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700" }}>Retry</Text>
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
}
