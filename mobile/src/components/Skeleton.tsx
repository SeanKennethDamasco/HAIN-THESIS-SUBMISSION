import React, { useEffect } from "react";
import { Animated, Easing, StyleProp, View, ViewStyle } from "react-native";
import { useTheme } from "../hooks/useTheme";

/**
 * Skeleton loading: gray shapes in the layout of the content that's on its
 * way, gently pulsing, instead of a spinner. Every block shares one pulse so
 * a screen full of them breathes together.
 *
 *   <Skeleton width={120} height={14} />
 *   <SkeletonList count={6} />            // avatar + two lines, e.g. users
 *   <SkeletonCards count={3} />           // image card, e.g. recipes/meals
 *   <SkeletonPosts count={2} />           // feed posts
 *   <SkeletonGrid count={9} />            // tiles, e.g. pantry items
 *   <SkeletonDetail />                    // hero image + title + text
 *   <SkeletonProfile />                   // profile header + post grid
 *   <SkeletonChips count={10} />          // selectable chips
 */

// One shared pulse for every skeleton on screen.
const pulse = new Animated.Value(0);
let users = 0;
let loop: Animated.CompositeAnimation | null = null;

function useSharedPulse() {
  useEffect(() => {
    users += 1;
    if (!loop) {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
      loop.start();
    }
    return () => {
      users -= 1;
      if (users === 0 && loop) {
        loop.stop();
        loop = null;
        pulse.setValue(0);
      }
    };
  }, []);
  return pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] });
}

export function Skeleton({
  width = "100%",
  height = 14,
  radius = 8,
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const opacity = useSharedPulse();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: theme.isDark ? "#2c2c2e" : "#e8ebe9", opacity }, style]}
    />
  );
}

/** Reads as "Loading" to screen readers; the blocks themselves are hidden. */
function Group({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View accessible accessibilityLabel="Loading" accessibilityRole="progressbar" style={style}>
      {children}
    </View>
  );
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Rows: round avatar (or square thumb) + two lines. Users, notifications, comments. */
export function SkeletonList({
  count = 6,
  avatar = 44,
  square = false,
  padding = 20,
  style,
}: {
  count?: number;
  avatar?: number;
  square?: boolean;
  padding?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Group style={[{ paddingHorizontal: padding, paddingTop: 12 }, style]}>
      {range(count).map((i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10 }}>
          <Skeleton width={avatar} height={avatar} radius={square ? 12 : avatar / 2} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Skeleton width={i % 2 ? "55%" : "70%"} height={13} />
            <Skeleton width={i % 3 ? "35%" : "45%"} height={11} style={{ marginTop: 8 }} />
          </View>
        </View>
      ))}
    </Group>
  );
}

/** Image cards with a title and two lines. Recipes, meal suggestions, plans. */
export function SkeletonCards({
  count = 3,
  imageHeight = 150,
  padding = 20,
  style,
}: {
  count?: number;
  imageHeight?: number;
  padding?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <Group style={[{ paddingHorizontal: padding, paddingTop: 12, gap: 16 }, style]}>
      {range(count).map((i) => (
        <View
          key={i}
          style={{ borderRadius: 18, borderWidth: 1, borderColor: theme.border, overflow: "hidden", backgroundColor: theme.bgCard }}
        >
          <Skeleton height={imageHeight} radius={0} />
          <View style={{ padding: 14 }}>
            <Skeleton width="65%" height={16} />
            <Skeleton width="90%" height={12} style={{ marginTop: 10 }} />
            <Skeleton width="50%" height={12} style={{ marginTop: 8 }} />
          </View>
        </View>
      ))}
    </Group>
  );
}

/** Feed posts: header row, big media, action row. */
export function SkeletonPosts({ count = 2, style }: { count?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Group style={style}>
      {range(count).map((i) => (
        <View key={i} style={{ paddingTop: 18, paddingBottom: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20 }}>
            <Skeleton width={48} height={48} radius={24} />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Skeleton width="40%" height={14} />
              <Skeleton width="25%" height={11} style={{ marginTop: 8 }} />
            </View>
          </View>
          <View style={{ paddingHorizontal: 20, marginTop: 14 }}>
            <Skeleton width="75%" height={13} />
          </View>
          <Skeleton height={300} radius={0} style={{ marginTop: 12 }} />
          <View style={{ flexDirection: "row", gap: 18, paddingHorizontal: 20, marginTop: 14 }}>
            <Skeleton width={28} height={24} radius={6} />
            <Skeleton width={28} height={24} radius={6} />
            <Skeleton width={28} height={24} radius={6} />
          </View>
        </View>
      ))}
    </Group>
  );
}

/** Tiles in a grid, e.g. pantry items. */
export function SkeletonGrid({
  count = 9,
  columns = 3,
  padding = 20,
  style,
}: {
  count?: number;
  columns?: number;
  padding?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Group
      style={[
        { paddingHorizontal: padding, paddingTop: 12, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 14 },
        style,
      ]}
    >
      {range(count).map((i) => (
        <View key={i} style={{ width: `${Math.floor(100 / columns) - 3}%` as `${number}%`, alignItems: "center" }}>
          <Skeleton height={92} radius={16} />
          <Skeleton width="70%" height={11} style={{ marginTop: 8 }} />
        </View>
      ))}
    </Group>
  );
}

/** A detail page: hero image, title, meta line, chips, text lines. */
export function SkeletonDetail({ heroHeight = 260, style }: { heroHeight?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Group style={style}>
      <Skeleton height={heroHeight} radius={0} />
      <View style={{ padding: 20 }}>
        <Skeleton width="70%" height={22} radius={10} />
        <Skeleton width="45%" height={13} style={{ marginTop: 12 }} />
        <View style={{ flexDirection: "row", gap: 8, marginTop: 18 }}>
          <Skeleton width={80} height={28} radius={14} />
          <Skeleton width={70} height={28} radius={14} />
          <Skeleton width={90} height={28} radius={14} />
        </View>
        {range(5).map((i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", marginTop: 18 }}>
            <Skeleton width={36} height={36} radius={18} />
            <Skeleton width={i % 2 ? "50%" : "65%"} height={13} style={{ marginLeft: 12 }} />
          </View>
        ))}
      </View>
    </Group>
  );
}

/** Profile: cover, avatar, name, stats, then a post grid. */
export function SkeletonProfile({ style }: { style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return (
    <Group style={style}>
      <Skeleton height={150} radius={0} />
      <View style={{ paddingHorizontal: 20, marginTop: -40 }}>
        <View style={{ borderRadius: 50, borderWidth: 4, borderColor: theme.bg, alignSelf: "flex-start" }}>
          <Skeleton width={88} height={88} radius={44} />
        </View>
        <Skeleton width="45%" height={20} radius={10} style={{ marginTop: 12 }} />
        <Skeleton width="30%" height={12} style={{ marginTop: 8 }} />
        <Skeleton width="80%" height={12} style={{ marginTop: 14 }} />
        <View style={{ flexDirection: "row", gap: 28, marginTop: 18 }}>
          {range(3).map((i) => (
            <View key={i}>
              <Skeleton width={36} height={18} />
              <Skeleton width={56} height={11} style={{ marginTop: 6 }} />
            </View>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2, marginTop: 22 }}>
        {range(6).map((i) => (
          <Skeleton key={i} width="32.9%" height={120} radius={0} />
        ))}
      </View>
    </Group>
  );
}

/** Selectable chips, e.g. allergens / diets / interests. */
export function SkeletonChips({ count = 12, padding = 20, style }: { count?: number; padding?: number; style?: StyleProp<ViewStyle> }) {
  const widths = [84, 64, 96, 72, 110, 60, 88, 76, 100, 68, 92, 80];
  return (
    <Group style={[{ paddingHorizontal: padding, paddingTop: 16 }, style]}>
      <Skeleton width="55%" height={18} radius={9} />
      <Skeleton width="80%" height={12} style={{ marginTop: 10 }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 20 }}>
        {range(count).map((i) => (
          <Skeleton key={i} width={widths[i % widths.length]} height={38} radius={19} />
        ))}
      </View>
    </Group>
  );
}
