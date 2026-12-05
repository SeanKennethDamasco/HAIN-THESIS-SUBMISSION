import React from "react";
import { View } from "react-native";
import VerifiedBadge from "./VerifiedBadge";

interface UserBadgeProps {
  subscriptionTier?: string | null;
  size?: number;
}

// "premium" is the older name for the Pro plan — both get the badge.
const VERIFIED_TIERS = new Set(["pro", "premium"]);

/** Verified badge next to a Pro user's name; nothing for other plans. */
export default function UserBadge({ subscriptionTier, size = 14 }: UserBadgeProps) {
  if (!subscriptionTier || !VERIFIED_TIERS.has(subscriptionTier.toLowerCase())) return null;

  return (
    <View className="ml-1 flex-row items-center">
      <VerifiedBadge size={size} />
    </View>
  );
}
