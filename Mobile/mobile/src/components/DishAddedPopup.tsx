import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, Pressable, View, useWindowDimensions } from "react-native";
import { create } from "zustand";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Image from "./CachedImage";
import Text from "./Text";

/**
 * "Dish added" popup: shows the dish photo and name for 3 seconds (a bar
 * counts down), then closes by itself. Tap outside the card to close early.
 *
 *   showDishAdded({ title: "Adobo", image: "https://…" })
 */
const DURATION_MS = 3000;

type Dish = { title: string; image?: string | null; subtitle?: string };
const useDishAddedStore = create<{ dish: Dish | null; key: number; show: (d: Dish) => void; hide: () => void }>((set) => ({
  dish: null,
  key: 0,
  show: (dish) => set((s) => ({ dish, key: s.key + 1 })),
  hide: () => set({ dish: null }),
}));

export const showDishAdded = (dish: Dish) => useDishAddedStore.getState().show(dish);

export default function DishAddedPopup() {
  const dish = useDishAddedStore((s) => s.dish);
  const key = useDishAddedStore((s) => s.key);
  const hide = useDishAddedStore((s) => s.hide);
  const { width } = useWindowDimensions();
  const appear = useRef(new Animated.Value(0)).current;
  const countdown = useRef(new Animated.Value(1)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(appear, { toValue: 0, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(
      () => hide(),
    );
  };

  useEffect(() => {
    if (!dish) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    appear.setValue(0);
    countdown.setValue(1);
    Animated.spring(appear, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 200, mass: 0.8 }).start();
    Animated.timing(countdown, { toValue: 0, duration: DURATION_MS, easing: Easing.linear, useNativeDriver: false }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(close, DURATION_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!dish) return null;
  const cardWidth = Math.min(width - 56, 340);

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Animated.View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.65)", opacity: appear }}
        />
        <Animated.View
          onStartShouldSetResponder={() => true}
          style={{
            width: cardWidth,
            borderRadius: 22,
            backgroundColor: "#fff",
            overflow: "hidden",
            opacity: appear,
            transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
            shadowColor: "#000",
            shadowOpacity: 0.2,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 10 },
            elevation: 12,
          }}
        >
          <View style={{ height: 170, backgroundColor: "#f3f4f6" }}>
            {dish.image ? (
              <Image source={{ uri: dish.image }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
            ) : (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="restaurant-outline" size={40} color="#9ca3af" />
              </View>
            )}
          </View>

          <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 18 }}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: "#194132", letterSpacing: 0.6 }}>
              {dish.subtitle ?? "ADDED TO YOUR PICKS"}
            </Text>
            <Text style={{ fontSize: 19, fontWeight: "800", color: "#111827", marginTop: 4 }} numberOfLines={2}>
              {dish.title}
            </Text>
          </View>

          {/* 3-second countdown */}
          <View style={{ height: 4, backgroundColor: "#eef0f2" }}>
            <Animated.View
              style={{
                height: 4,
                backgroundColor: "#194132",
                width: countdown.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
              }}
            />
          </View>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}
