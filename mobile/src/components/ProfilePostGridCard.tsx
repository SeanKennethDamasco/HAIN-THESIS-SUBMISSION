import React from "react";
import { View, TouchableOpacity, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Image from "./CachedImage";
import Text from "./Text";
import type { FeedPost } from "../api/feedApi";

/**
 * Post tile for the 2-column grid on profiles (ProfileScreen and
 * UserProfileScreen): the photo fills the card, a dark fade at the bottom
 * holds the title and "By : name", and a heart sits top-right.
 *
 * Your own posts also get a ⋯ button (edit / delete / visibility) and, when
 * not approved yet, a status tag (Under review / Needs revision / Rejected).
 */

export const GRID_SIDE_PADDING = 16;
export const GRID_GAP = 12;

// Status banner for your own posts that aren't approved yet — solid colour,
// full width, with a hint of what to do, so it can't be missed in the grid.
const STATUS_TAGS: Record<string, { label: string; hint: string; solid: string; icon: any }> = {
  pending: { label: "Under review", hint: "Waiting for admin approval", solid: "#d97706", icon: "time" },
  resubmitted: { label: "Under review", hint: "Waiting for admin approval", solid: "#d97706", icon: "time" },
  revision: { label: "Needs revision", hint: "Tap ⋯ to edit & resubmit", solid: "#ea580c", icon: "create" },
  rejected: { label: "Rejected", hint: "Not shown to others", solid: "#dc2626", icon: "close-circle" },
  permanently_rejected: { label: "Rejected", hint: "Not shown to others", solid: "#dc2626", icon: "close-circle" },
};

export default function ProfilePostGridCard({
  post,
  onPress,
  onLike,
  onMore,
}: {
  post: FeedPost;
  onPress: () => void;
  onLike: () => void;
  /** Own posts only: opens the edit / delete / visibility menu. */
  onMore?: () => void;
}) {
  const { width } = useWindowDimensions();
  const cardWidth = (width - GRID_SIDE_PADDING * 2 - GRID_GAP) / 2;
  const cardHeight = Math.round(cardWidth * 1.25);

  const status = post.status?.toLowerCase();
  const isApproved = !status || status === "approved";
  const statusTag = !isApproved ? STATUS_TAGS[status!] : undefined;
  const title = post.title?.trim() || post.description?.trim() || "Untitled post";

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      accessibilityLabel={title}
      style={{
        width: cardWidth,
        height: cardHeight,
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: "#111111",
        borderWidth: statusTag ? 2.5 : 0,
        borderColor: statusTag?.solid,
      }}
    >
      {/* Background: photo, video placeholder, or a plain card for text posts */}
      {post.image ? (
        <Image source={{ uri: post.image }} style={{ position: "absolute", width: "100%", height: "100%" }} contentFit="cover" />
      ) : post.video ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#111", alignItems: "center", justifyContent: "center" }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center", marginBottom: 30 }}>
            <Ionicons name="play" size={24} color="#fff" />
          </View>
        </View>
      ) : (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", paddingBottom: 30 }}>
          <Ionicons name="chatbubble-ellipses-outline" size={34} color="rgba(255,255,255,0.35)" />
        </View>
      )}

      {/* Not approved yet: dim the photo so the status banner stands out */}
      {statusTag && (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.28)" }} />
      )}

      {/* Dark fade at the bottom for the text */}
      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.25)", "rgba(0,0,0,0.78)"]}
        locations={[0.35, 0.6, 1]}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "70%" }}
      />

      {/* Top-left: ⋯ (own posts) + status tag */}
      <View style={{ position: "absolute", top: 10, left: 10, right: 50, gap: 6, alignItems: "flex-start" }}>
        {onMore && (
          <TouchableOpacity
            onPress={onMore}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Post options"
            style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color="#fff" />
          </TouchableOpacity>
        )}
      </View>

      {/* Status banner across the card */}
      {statusTag && (
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: "36%",
            backgroundColor: statusTag.solid,
            paddingVertical: 9,
            paddingHorizontal: 10,
            alignItems: "center",
            shadowColor: "#000",
            shadowOpacity: 0.25,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 3 },
            elevation: 4,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons name={statusTag.icon} size={16} color="#fff" />
            <Text style={{ color: "#fff", fontSize: 14, fontWeight: "800" }}>{statusTag.label}</Text>
          </View>
          <Text style={{ color: "rgba(255,255,255,0.92)", fontSize: 11, marginTop: 2 }} numberOfLines={1}>
            {statusTag.hint}
          </Text>
        </View>
      )}

      {/* Top-right: like */}
      <TouchableOpacity
        onPress={onLike}
        disabled={!isApproved}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityLabel={post.isLiked ? "Unlike" : "Like"}
        style={{ position: "absolute", top: 10, right: 10, alignItems: "center", opacity: isApproved ? 1 : 0.5 }}
      >
        <Ionicons name={post.isLiked ? "heart" : "heart-outline"} size={24} color={post.isLiked ? "#ef4444" : "#fff"} />
      </TouchableOpacity>

      {/* Bottom: title + author */}
      <View style={{ position: "absolute", left: 10, right: 10, bottom: 12, alignItems: "center" }}>
        <Text numberOfLines={2} style={{ color: "#fff", fontSize: 14, fontWeight: "600", textAlign: "center", lineHeight: 19 }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.8)", fontSize: 11, marginTop: 4, textAlign: "center" }}>
          By : {post.user.name}
        </Text>
      </View>
    </TouchableOpacity>
  );
}
