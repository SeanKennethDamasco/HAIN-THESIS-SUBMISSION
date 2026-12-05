import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, Platform, Pressable } from "react-native";
import { create } from "zustand";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Text from "./Text";
import { useOfflineStore } from "../utils/offlineSync";

/**
 * Quick confirmation after a pantry change (added / updated / removed): a
 * small card with an icon and one line, gone by itself in about a second
 * (tap to close early). Offline saves add a short "syncs later" line.
 *
 *   showPantryChange({ action: "added", names: ["Chicken", "Onion"] })
 *
 * Returns a promise that resolves once the card is on screen, so a caller
 * can show it BEFORE changing the list underneath (see pantry delete).
 */
const DURATION_MS = 1400;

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

// iOS can't present a new modal while another (the add sheet, the confirm
// dialog) is still animating out.
const PRESENT_DELAY_MS = Platform.OS === "ios" ? 350 : 0;

export const showPantryChange = (change: Change): Promise<void> => {
  const names = change.names.map((n) => String(n ?? "").trim()).filter(Boolean);
  return new Promise((resolve) => {
    setTimeout(() => {
      usePantryChangeStore.getState().show({ ...change, names });
      resolve();
    }, PRESENT_DELAY_MS);
  });
};

export const hidePantryChange = () => usePantryChangeStore.getState().hide();

const COPY: Record<PantryChangeAction, { icon: keyof typeof Ionicons.glyphMap; color: string; title: string }> = {
  added: { icon: "checkmark-circle", color: "#194132", title: "Added successfully" },
  updated: { icon: "checkmark-circle", color: "#194132", title: "Updated successfully" },
  removed: { icon: "trash-outline", color: "#dc2626", title: "Removed from pantry" },
};

export default function PantryChangePopup() {
  const change = usePantryChangeStore((s) => s.change);
  const key = usePantryChangeStore((s) => s.key);
  const hide = usePantryChangeStore((s) => s.hide);
  const lastSavedLocally = useOfflineStore((s) => s.lastSavedLocally);
  const appear = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(appear, { toValue: 0, duration: 140, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
      () => hide(),
    );
  };

  useEffect(() => {
    if (!change) return;
    Haptics.notificationAsync(
      change.action === "removed" ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
    appear.setValue(0);
    Animated.spring(appear, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 260, mass: 0.7 }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(close, DURATION_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!change) return null;
  const copy = COPY[change.action];
  // One short line: the item's name, or how many items.
  const subtitle =
    change.names.length === 1 ? change.names[0] : change.names.length > 1 ? `${change.names.length} items` : null;
  // The change was queued on the phone (no connection) just now.
  const savedOffline =
    lastSavedLocally?.entity === "pantry" && Date.now() - lastSavedLocally.at < 4000;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Animated.View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.3)", opacity: appear }}
        />
        <Animated.View
          accessibilityRole="alert"
          accessibilityLabel={[copy.title, subtitle].filter(Boolean).join(": ")}
          style={{
            width: 220,
            borderRadius: 20,
            backgroundColor: "#fff",
            alignItems: "center",
            paddingHorizontal: 18,
            paddingTop: 20,
            paddingBottom: 18,
            opacity: appear,
            transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
            shadowColor: "#000",
            shadowOpacity: 0.15,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 8 },
            elevation: 10,
          }}
        >
          {/* Icon on its own — no background shape behind it */}
          <Ionicons name={copy.icon} size={40} color={copy.color} />
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827", marginTop: 8, textAlign: "center" }}>
            {copy.title}
          </Text>
          {!!subtitle && (
            <Text numberOfLines={1} style={{ fontSize: 14, color: "#6b7280", marginTop: 2, textAlign: "center" }}>
              {subtitle}
            </Text>
          )}
          {savedOffline && (
            <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 6, textAlign: "center" }}>
              Syncs when you’re online
            </Text>
          )}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
