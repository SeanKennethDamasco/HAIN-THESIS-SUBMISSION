import React, { useEffect, useRef, useState } from "react";
import { Animated, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import { useOfflineStore } from "../utils/offlineSync";

const TITLES = {
  create: "Saved on this phone",
  update: "Changes saved on this phone",
  delete: "Removed on this phone",
  purchase: "Saved on this phone",
} as const;

/**
 * Brief, non-blocking confirmation when a pantry/grocery change is saved on
 * the phone because there's no connection. Mounted once in App.
 */
export default function SavedLocallyToast() {
  const insets = useSafeAreaInsets();
  const saved = useOfflineStore((s) => s.lastSavedLocally);
  const opacity = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<typeof saved>(null);

  useEffect(() => {
    // Pantry changes get the full PantryChangePopup (with its own offline note).
    if (!saved || saved.entity === "pantry") return;
    setShown(saved);
    opacity.stopAnimation();
    Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.delay(2400),
      Animated.timing(opacity, { toValue: 0, duration: 260, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) setShown(null);
    });
  }, [saved, opacity]);

  if (!shown) return null;
  const list = shown.entity === "pantry" ? "pantry" : "grocery list";

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 20,
        right: 20,
        bottom: insets.bottom + 110,
        zIndex: 1000,
        elevation: 1000,
        opacity,
        transform: [{ translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: "#194132",
          borderRadius: 16,
          paddingVertical: 12,
          paddingHorizontal: 14,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
        }}
      >
        <View
          style={{
            width: 32, height: 32, borderRadius: 16,
            backgroundColor: "rgba(255,255,255,0.14)",
            alignItems: "center", justifyContent: "center", marginRight: 10,
          }}
        >
          <Ionicons name="phone-portrait-outline" size={17} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: "Montserrat_600SemiBold", fontSize: 14, color: "#fff" }}>
            {TITLES[shown.kind]}
          </Text>
          <Text style={{ fontFamily: "Montserrat_400Regular", fontSize: 12, color: "#cfe5da", marginTop: 1 }}>
            It'll sync to your {list} when you're back online.
          </Text>
        </View>
      </View>
    </Animated.View>
  );
}
