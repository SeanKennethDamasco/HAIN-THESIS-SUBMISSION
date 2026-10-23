import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { create } from "zustand";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Text from "./Text";
import { useOfflineStore } from "../utils/offlineSync";

/**
 * Confirmation after every pantry change: items added, an item updated, an
 * item removed. Same feel as DishAddedPopup: a card that closes by itself
 * after a short countdown (tap anywhere to close early). Lists the item
 * names; offline saves say so, since they sync later.
 *
 *   showPantryChange({ action: "added", names: ["Chicken", "Onion"] })
 */
const DURATION_MS = 2600;
const MAX_NAMES = 4;

export type PantryChangeAction = "added" | "updated" | "removed";
type Change = { action: PantryChangeAction; names: string[] };

const usePantryChangeStore = create<{ change: Change | null; key: number; show: (c: Change) => void; hide: () => void }>(
  (set) => ({
    change: null,
    key: 0,
    show: (change) => set((s) => ({ change, key: s.key + 1 })),
    hide: () => set({ change: null }),
  }),
);

export const showPantryChange = (change: Change) => {
  const names = change.names.map((n) => String(n ?? "").trim()).filter(Boolean);
  const show = () => usePantryChangeStore.getState().show({ ...change, names });
  // The add/edit sheet usually closes right before this, and iOS can't
  // present a new modal while another is still animating out.
  if (Platform.OS === "ios") setTimeout(show, 350);
  else show();
};

const COPY: Record<PantryChangeAction, { icon: keyof typeof Ionicons.glyphMap; color: string; title: (n: number) => string }> = {
  added: {
    icon: "checkmark-circle",
    color: "#194132",
    title: (n) => (n > 1 ? `${n} items added to your pantry` : "Added to your pantry"),
  },
  updated: {
    icon: "create",
    color: "#194132",
    title: () => "Pantry item updated",
  },
  removed: {
    icon: "trash",
    color: "#dc2626",
    title: (n) => (n > 1 ? `${n} items removed from your pantry` : "Removed from your pantry"),
  },
};

export default function PantryChangePopup() {
  const change = usePantryChangeStore((s) => s.change);
  const key = usePantryChangeStore((s) => s.key);
  const hide = usePantryChangeStore((s) => s.hide);
  const lastSavedLocally = useOfflineStore((s) => s.lastSavedLocally);
  const { width } = useWindowDimensions();
  const appear = useRef(new Animated.Value(0)).current;
  const countdown = useRef(new Animated.Value(1)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(appear, { toValue: 0, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
      () => hide(),
    );
  };

  useEffect(() => {
    if (!change) return;
    Haptics.notificationAsync(
      change.action === "removed" ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
    appear.setValue(0);
    countdown.setValue(1);
    Animated.spring(appear, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 220, mass: 0.8 }).start();
    Animated.timing(countdown, { toValue: 0, duration: DURATION_MS, easing: Easing.linear, useNativeDriver: false }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(close, DURATION_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!change) return null;
  const copy = COPY[change.action];
  const shown = change.names.slice(0, MAX_NAMES);
  const more = change.names.length - shown.length;
  // The change was queued on the phone (no connection) just now.
  const savedOffline =
    lastSavedLocally?.entity === "pantry" && Date.now() - lastSavedLocally.at < 4000;
  const cardWidth = Math.min(width - 56, 340);

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Animated.View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)", opacity: appear }}
        />
        <Animated.View
          onStartShouldSetResponder={() => true}
          accessibilityRole="alert"
          accessibilityLabel={`${copy.title(change.names.length)}: ${change.names.join(", ")}`}
          style={{
            width: cardWidth,
            borderRadius: 22,
            backgroundColor: "#fff",
            overflow: "hidden",
            opacity: appear,
            transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
            shadowColor: "#000",
            shadowOpacity: 0.18,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 10 },
            elevation: 12,
          }}
        >
          <View style={{ alignItems: "center", paddingHorizontal: 22, paddingTop: 24, paddingBottom: 20 }}>
            {/* Icon on its own — no background shape behind it */}
            <Ionicons name={copy.icon} size={46} color={copy.color} />
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#111827", marginTop: 10, textAlign: "center" }}>
              {copy.title(change.names.length)}
            </Text>

            {shown.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 12 }}>
                {shown.map((name, i) => (
                  <View
                    key={`${name}-${i}`}
                    style={{
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: change.action === "removed" ? "#fecaca" : "#d4e4dc",
                      paddingHorizontal: 12,
                      paddingVertical: 5,
                      maxWidth: cardWidth - 60,
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13.5,
                        fontWeight: "600",
                        color: change.action === "removed" ? "#b91c1c" : "#194132",
                        textDecorationLine: change.action === "removed" ? "line-through" : "none",
                      }}
                    >
                      {name}
                    </Text>
                  </View>
                ))}
                {more > 0 && (
                  <Text style={{ fontSize: 13.5, color: "#6b7280", alignSelf: "center" }}>+{more} more</Text>
                )}
              </View>
            )}

            {savedOffline && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 12 }}>
                <Ionicons name="cloud-offline-outline" size={14} color="#6b7280" />
                <Text style={{ fontSize: 12.5, color: "#6b7280" }}>Saved on this phone · syncs when you’re online</Text>
              </View>
            )}
          </View>

          {/* Countdown until it closes */}
          <View style={{ height: 4, backgroundColor: "#eef0f2" }}>
            <Animated.View
              style={{
                height: 4,
                backgroundColor: copy.color,
                width: countdown.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
              }}
            />
          </View>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
