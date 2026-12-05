import React from "react";
import { View, StyleProp, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";

/**
 * A post's review status as plain text: a colored outline icon, a bold
 * label and a gray sentence — no background, no box, no border. Used on
 * the post screen, the recipe screen and Profile post cards.
 *
 *   <PostStatusNote status="under_review" />
 *   <PostStatusNote status="needs_revision" remarks="Add a clearer photo." />
 */
export type PostReviewStatus = "under_review" | "approved" | "rejected" | "needs_revision";

const STATUS: Record<
  PostReviewStatus,
  { icon: keyof typeof Ionicons.glyphMap; color: string; label: string; message: string }
> = {
  under_review: {
    icon: "time-outline",
    color: "#b45309",
    label: "Under review",
    message: "Our team is checking your post. It shows in the feed once it's approved.",
  },
  approved: {
    icon: "checkmark-circle-outline",
    color: "#194132",
    label: "Approved",
    message: "Your post is live and visible to the community.",
  },
  rejected: {
    icon: "close-circle-outline",
    color: "#dc2626",
    label: "Not approved",
    message: "This post doesn't meet our community guidelines.",
  },
  needs_revision: {
    icon: "create-outline",
    color: "#c2410c",
    label: "Needs a few changes",
    message: "Edit your post and resubmit it for review.",
  },
};

export default function PostStatusNote({
  status,
  message,
  remarks,
  style,
}: {
  status: PostReviewStatus;
  /** Replaces the default sentence (e.g. the admin's rejection reason). */
  message?: string | null;
  /** Admin's note, shown under the sentence. */
  remarks?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const s = STATUS[status];
  const note = remarks?.trim();
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={[s.label, message?.trim() || s.message, note].filter(Boolean).join(". ")}
      style={[{ flexDirection: "row", alignItems: "flex-start" }, style]}
    >
      <Ionicons name={s.icon} size={18} color={s.color} style={{ marginTop: 1, marginRight: 8 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: s.color }}>{s.label}</Text>
        <Text style={{ fontSize: 13, lineHeight: 19, color: "#6b7280", marginTop: 2 }}>
          {message?.trim() || s.message}
        </Text>
        {!!note && (
          <Text style={{ fontSize: 13, lineHeight: 19, color: "#374151", marginTop: 6 }}>
            <Text style={{ fontWeight: "600" }}>Admin note: </Text>
            {note}
          </Text>
        )}
      </View>
    </View>
  );
}
