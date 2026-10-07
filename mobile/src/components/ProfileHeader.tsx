import React, { useRef, useState } from "react";
import {
  Animated,
  useWindowDimensions,
  View,
  TouchableOpacity,
  Modal,
  Pressable,
} from "react-native";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import Image from "./CachedImage";
import Text from "./Text";
import UserBadge from "./UserBadge";

/**
 * Shared profile header used by your own profile (ProfileScreen) and other
 * users' profiles (UserProfileScreen):
 *
 *   (←)        Name         (⋮)      ← ProfileTopBar
 *   (avatar) ───────── [✉] [Follow]  ← ProfileInfo: avatar + actions on a line
 *   Name ✓
 *   @username
 *   Bio text…
 *   12 Followers   8 Following   3 Posts
 */

const BRAND = "#194132";
// Two-tone header: white above the line through the avatar, a darker grey
// panel below it (name, bio, stats).
export const PROFILE_PANEL = "#EEF0F2";
const PANEL = PROFILE_PANEL;
const AVATAR = 88;
const TOP_PADDING = 8;
const LINE_Y = TOP_PADDING + AVATAR / 2;
// With a cover photo: a wide band at the top, the avatar overlapping its
// bottom edge (like Facebook), the action buttons just below the band.
// Empty cover: the same dark grey as the Meal Plan buttons.
const COVER_PLACEHOLDER = "#252525";

/** Round outlined icon button (back, more, share…). */
/** Springy press: shrinks a little while held, bounces back on release. */
function usePressBounce() {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, {
      toValue: v,
      useNativeDriver: true,
      speed: 40,
      bounciness: v === 1 ? 10 : 0,
    }).start();
  return { scale, pressIn: () => to(0.94), pressOut: () => to(1) };
}

/** Round raised icon button (back, more, share…). */
export function CircleIconButton({
  icon,
  onPress,
  label,
  image,
}: {
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  image?: number;
  onPress: () => void;
  label: string;
}) {
  const { scale, pressIn, pressOut } = usePressBounce();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      onPressIn={pressIn}
      onPressOut={pressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: "#fff",
          alignItems: "center",
          justifyContent: "center",
          shadowColor: "#0f172a",
          shadowOpacity: 0.1,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
          elevation: 3,
          transform: [{ scale }],
        }}
      >
        {image ? (
          <Image
            source={image}
            style={{ width: 20, height: 20 }}
            contentFit="contain"
          />
        ) : (
          <Ionicons name={icon} size={20} color="#111827" />
        )}
      </Animated.View>
    </Pressable>
  );
}

/** Top bar: optional left button, centered title, right slot. */
export function ProfileTopBar({
  title,
  left,
  right,
  transparent,
  lightText,
}: {
  title: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** No background — for a blurred bar floating over the cover photo. */
  transparent?: boolean;
  /** White title, for a dark bar. */
  lightText?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 10,
        backgroundColor: transparent ? "transparent" : "#fff",
      }}
    >
      <View style={{ width: 52, alignItems: "flex-start" }}>{left}</View>
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          textAlign: "center",
          fontSize: 17,
          fontWeight: "700",
          color: lightText ? "#fff" : "#111827",
        }}
      >
        {title}
      </Text>
      <View style={{ width: 52, alignItems: "flex-end" }}>{right}</View>
    </View>
  );
}

type Stat = { label: string; value: string; onPress?: () => void };

export function ProfileInfo({
  avatarUrl,
  name,
  username,
  subscriptionTier,
  bio,
  followsYou,
  stats,
  actions,
  onAvatarPress,
  footer,
  cover,
}: {
  avatarUrl?: string | null;
  name: string;
  username?: string | null;
  subscriptionTier?: string | null;
  bio?: string | null;
  followsYou?: boolean;
  stats: Stat[];
  /** Buttons on the right of the avatar (Edit Profile, Follow, Share…). */
  actions?: React.ReactNode;
  onAvatarPress?: () => void;
  /** Shown under the divider line after the stats (e.g. "Recipes by …" + sort). */
  footer?: React.ReactNode;
  /** Cover photo band. Omit to keep the plain two-tone header. */
  cover?: {
    url?: string | null;
    onPress?: () => void;
    /** Your own profile: shows "Add cover photo" / a camera button. */
    editable?: boolean;
    /** Extra cover height hidden under a floating top bar. */
    topInset?: number;
  };
}) {
  const AvatarWrap: any = onAvatarPress ? TouchableOpacity : View;
  const { width: screenW } = useWindowDimensions();
  const hasCover = !!cover;
  const coverInset = cover?.topInset ?? 0;
  // Covers are 3:1 — showing them at exactly that shape means no zooming.
  const coverVisibleH = Math.round(screenW / 3);
  const coverH = coverInset + coverVisibleH;
  const CoverWrap: any = cover?.onPress ? Pressable : View;
  return (
    <View
      style={{
        paddingHorizontal: 20,
        paddingTop: hasCover ? coverH - AVATAR / 2 : TOP_PADDING,
        paddingBottom: 18,
        backgroundColor: PANEL,
      }}
    >
      {hasCover ? (
        <CoverWrap
          {...(cover?.onPress
            ? { onPress: cover.onPress, accessibilityRole: "button", accessibilityLabel: "Cover photo" }
            : {})}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: coverH,
            backgroundColor: COVER_PLACEHOLDER,
            overflow: "hidden",
          }}
        >
          {cover?.url && coverInset > 0 && (
            <>
              {/* Behind the floating bar: the cover, blurred and darkened */}
              <Image
                source={{ uri: cover.url }}
                style={{ position: "absolute", top: 0, left: 0, right: 0, height: coverInset + 1 }}
                contentFit="cover"
                blurRadius={24}
              />
              <View
                style={{
                  position: "absolute", top: 0, left: 0, right: 0, height: coverInset + 1,
                  backgroundColor: "rgba(0,0,0,0.35)",
                }}
              />
            </>
          )}
          {cover?.url ? (
            <Image
              source={{ uri: cover.url }}
              style={{ position: "absolute", top: coverInset, left: 0, right: 0, height: coverVisibleH }}
              contentFit="cover"
            />
          ) : cover?.editable ? (
            <View
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingTop: cover?.topInset ?? 0,
                paddingBottom: AVATAR / 2 - 16,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons name="camera-outline" size={18} color="rgba(255,255,255,0.85)" />
                <Text style={{ fontSize: 13, fontWeight: "700", color: "rgba(255,255,255,0.85)" }}>Add cover photo</Text>
              </View>
            </View>
          ) : null}
          {!!cover?.url && !!cover?.editable && (
            <View
              style={{
                // Top-right of the cover: the action buttons sit across its
                // bottom edge now.
                position: "absolute",
                right: 12,
                top: coverInset + 10,
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: "rgba(0,0,0,0.45)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Ionicons name="camera" size={17} color="#fff" />
            </View>
          )}
        </CoverWrap>
      ) : (
        <>
          {/* White top half, ending at the line through the middle of the avatar */}
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: LINE_Y,
              backgroundColor: "#fff",
            }}
          />
          <View
            style={{
              position: "absolute",
              top: LINE_Y,
              left: 0,
              right: 0,
              height: 1,
              backgroundColor: "#dfe2e6",
            }}
          />
        </>
      )}

      {/* Avatar + actions, centered on the line — or on the bottom edge of
          the cover, half over it. box-none lets taps on the empty part of
          this row reach the cover underneath. */}
      <View
        pointerEvents="box-none"
        style={{ flexDirection: "row", alignItems: "center" }}
      >
        <AvatarWrap
          {...(onAvatarPress
            ? { onPress: onAvatarPress, activeOpacity: 0.85 }
            : {})}
          style={{
            width: AVATAR,
            height: AVATAR,
            borderRadius: AVATAR / 2,
            backgroundColor: BRAND,
            overflow: "hidden",
            borderWidth: 3,
            borderColor: "#fff",
            zIndex: 1,
          }}
        >
          {avatarUrl ? (
            <Image
              source={{ uri: avatarUrl }}
              style={{ width: "100%", height: "100%" }}
            />
          ) : (
            <Text
              style={{
                fontSize: 34,
                fontWeight: "700",
                color: "#fff",
                textAlign: "center",
                lineHeight: 82,
              }}
            >
              {name.charAt(0).toUpperCase() || "U"}
            </Text>
          )}
        </AvatarWrap>
        <View style={{ flex: 1, height: 44, justifyContent: "center" }}>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 8,
            }}
          >
            {actions}
          </View>
        </View>
      </View>

      {/* @username (the name is already in the top bar), follows-you, bio.
          Falls back to the name only if the user has no username. */}
      <View style={{ marginTop: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              flexShrink: 1,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 18,
                fontWeight: "600",
                color: "#111827",
                flexShrink: 1,
              }}
            >
              {username ? `@${username}` : name}
            </Text>
            <UserBadge subscriptionTier={subscriptionTier} size={18} />
          </View>
          {/* Instagram-style: small flat grey chip */}
          {followsYou && (
            <View
              style={{
                backgroundColor: "rgba(0,0,0,0.07)",
                borderRadius: 6,
                paddingHorizontal: 7,
                paddingVertical: 3,
              }}
            >
              <Text
                style={{ fontSize: 12, color: "#6b7280", fontWeight: "500" }}
              >
                Follows you
              </Text>
            </View>
          )}
        </View>
        {!!bio && (
          <Text
            style={{
              fontSize: 14,
              color: "#4b5563",
              lineHeight: 20,
              marginTop: 8,
            }}
            numberOfLines={4}
          >
            {bio}
          </Text>
        )}
      </View>

      {/* Stats, left-aligned */}
      <View style={{ flexDirection: "row", marginTop: 14, gap: 28 }}>
        {stats.map((stat) => (
          <TouchableOpacity
            key={stat.label}
            onPress={stat.onPress}
            disabled={!stat.onPress}
            activeOpacity={0.7}
            accessibilityLabel={`${stat.value} ${stat.label}`}
          >
            <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
              {stat.value}
            </Text>
            <Text style={{ fontSize: 13, color: "#4b5563", marginTop: 2 }}>
              {stat.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Divider line under the stats */}
      <View style={{ height: 1, backgroundColor: "#d9dde2", marginTop: 16 }} />
      {footer}
    </View>
  );
}

/**
 * "Recipes by Emma            Popular ▾" row under the profile stats, with a
 * small dropdown to change how the posts are sorted / filtered.
 */
export function ProfilePostsSectionHeader<T extends string>({
  title,
  value,
  options,
  onChange,
}: {
  title: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuTop, setMenuTop] = useState(0);
  const current = options.find((o) => o.value === value)?.label ?? "";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingTop: 16,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontSize: 18,
          fontWeight: "600",
          color: "#111827",
          marginRight: 12,
        }}
      >
        {title}
      </Text>
      <TouchableOpacity
        onPress={(e) => {
          setMenuTop(e.nativeEvent.pageY + 18);
          setOpen(true);
        }}
        activeOpacity={0.7}
        accessibilityLabel={`Sort posts: ${current}`}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingVertical: 4,
        }}
      >
        <Text style={{ fontSize: 15, color: "#111827" }}>{current}</Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={16}
          color="#111827"
        />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={{ flex: 1 }} onPress={() => setOpen(false)}>
          <View
            style={{
              position: "absolute",
              top: menuTop,
              right: 20,
              minWidth: 170,
              backgroundColor: "#fff",
              borderRadius: 14,
              paddingVertical: 6,
              shadowColor: "#000",
              shadowOpacity: 0.12,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 4 },
              elevation: 8,
            }}
          >
            {options.map((option) => {
              const selected = option.value === value;
              return (
                <TouchableOpacity
                  key={option.value}
                  onPress={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 16,
                    paddingVertical: 11,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 15,
                      color: selected ? "#E8763A" : "#111827",
                      fontWeight: selected ? "700" : "400",
                    }}
                  >
                    {option.label}
                  </Text>
                  {selected && (
                    <Ionicons name="checkmark" size={16} color="#E8763A" />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/**
 * Pill button next to the avatar (Follow / Following / Edit Profile).
 * primary = solid orange with a soft glow; outline = soft grey fill.
 */
export function ProfilePillButton({
  label,
  onPress,
  variant = "primary",
  icon,
  trailingIcon,
  loading,
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline";
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  trailingIcon?: React.ComponentProps<typeof Ionicons>["name"];
  loading?: React.ReactNode;
  disabled?: boolean;
}) {
  const primary = variant === "primary";
  const { scale, pressIn, pressOut } = usePressBounce();
  const fg = primary ? "#fff" : "#111827";
  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      onPressIn={pressIn}
      onPressOut={pressOut}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Animated.View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          height: 44,
          minWidth: 118,
          paddingHorizontal: 20,
          borderRadius: 22,
          backgroundColor: primary ? "#E8763A" : "#E9ECEF",
          shadowColor: primary ? "#E8763A" : "#0f172a",
          shadowOpacity: primary ? 0.35 : 0.06,
          shadowRadius: primary ? 10 : 6,
          shadowOffset: { width: 0, height: primary ? 4 : 2 },
          elevation: primary ? 5 : 1,
          opacity: disabled && !loading ? 0.6 : 1,
          transform: [{ scale }],
        }}
      >
        {loading ?? (
          <>
            {icon && <Ionicons name={icon} size={17} color={fg} />}
            <Text style={{ fontSize: 15, fontWeight: "700", color: fg }}>
              {label}
            </Text>
            {trailingIcon && (
              <Ionicons
                name={trailingIcon}
                size={15}
                color={fg}
                style={{ marginLeft: -1 }}
              />
            )}
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}
