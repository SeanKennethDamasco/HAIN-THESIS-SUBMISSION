import React from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface UserBadgeProps {
  subscriptionTier?: string | null;
  size?: number;
}

export default function UserBadge({ subscriptionTier, size = 14 }: UserBadgeProps) {
  if (subscriptionTier !== "premium") return null;

  return (
    <View className="ml-1 flex-row items-center">
      <Ionicons name="checkmark-circle" size={size} color="#064e3b" />
    </View>
  );
}
