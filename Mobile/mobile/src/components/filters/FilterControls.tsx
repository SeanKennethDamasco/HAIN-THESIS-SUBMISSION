import React, { useRef } from "react";
import {
  Animated,
  Pressable,
  StyleProp,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { TabSafeScrollView } from "../TabSafeScrollView";
import { Ionicons } from "@expo/vector-icons";
import Text from "../Text";
import { useTheme } from "../../hooks/useTheme";

/**
 * Shared filter UI (Pantry, Meals, Grocery, Meal Plan browse). One look
 * everywhere: green-outlined chips that fill solid with a check when picked,
 * a sort switch styled like the app's tab bars, icon-only preference rows,
 * and a footer whose Apply button says how many results the filters give.
 *
 * Ink is HAIN's brand green (lighter in dark mode so outlines stay visible).
 */
export const FILTER_INK = "#194132";

export function useFilterInk() {
  const theme = useTheme();
  return {
    ink: theme.isDark ? "#9CB5A5" : FILTER_INK,
    onInk: theme.isDark ? "#0f1f17" : "#ffffff",
    muted: theme.textMuted,
    faint: theme.textFaint,
    hairline: theme.isDark ? "rgba(255,255,255,0.12)" : "rgba(37,37,37,0.12)",
    surface: theme.bgCard,
  };
}

/** Scales slightly on press, so taps feel physical. */
function PressScale({
  onPress,
  children,
  style,
  containerStyle,
  accessibilityLabel,
  accessibilityState,
}: {
  onPress: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Layout for the pressable itself (e.g. flex: 1 to fill a row). */
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; checked?: boolean };
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => to(0.95)}
      onPressOut={() => to(1)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      hitSlop={4}
      style={containerStyle}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

// ─── Sheet header ────────────────────────────────────────────────────────────

export function FilterSheetHeader({
  title = "Filters",
  activeCount,
}: {
  title?: string;
  /** Shown as "2 active" next to the title. */
  activeCount?: number;
}) {
  const { ink, muted } = useFilterInk();
  return (
    <View style={{ paddingHorizontal: 22, paddingTop: 6, paddingBottom: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
        <Text style={{ fontSize: 24, fontWeight: "800", color: ink, letterSpacing: -0.4 }}>{title}</Text>
        {!!activeCount && (
          <Text style={{ fontSize: 13, fontWeight: "600", color: muted }}>{activeCount} active</Text>
        )}
      </View>
    </View>
  );
}

// ─── Section ─────────────────────────────────────────────────────────────────

export function FilterSection({
  title,
  hint,
  children,
  last,
}: {
  title: string;
  /** Small note on the right, e.g. "Pick one". */
  hint?: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  const { ink, faint, hairline } = useFilterInk();
  return (
    <View
      style={{
        paddingVertical: 18,
        borderTopWidth: 1,
        borderTopColor: hairline,
        marginHorizontal: 22,
        ...(last ? { paddingBottom: 8 } : null),
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: ink }}>{title}</Text>
        {!!hint && <Text style={{ fontSize: 12, color: faint }}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

// ─── Chips ───────────────────────────────────────────────────────────────────

export function FilterChip({
  label,
  selected,
  onPress,
  icon,
  compact,
  count,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Optional leading icon; replaced by a check when selected. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Smaller chip for inline rows outside a sheet. */
  compact?: boolean;
  /** Small number after the label (e.g. unread count); hidden at 0. */
  count?: number;
}) {
  const { ink, onInk } = useFilterInk();
  const leading = selected ? "checkmark" : icon;
  return (
    <PressScale
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: compact ? 34 : 38,
        paddingLeft: leading ? (compact ? 10 : 12) : compact ? 14 : 16,
        paddingRight: compact ? 14 : 16,
        borderRadius: 999,
        borderWidth: 1.25,
        borderColor: ink,
        backgroundColor: selected ? ink : "transparent",
      }}
    >
      {leading && <Ionicons name={leading} size={compact ? 14 : 15} color={selected ? onInk : ink} />}
      <Text style={{ fontSize: compact ? 13 : 14, fontWeight: selected ? "700" : "500", color: selected ? onInk : ink }}>
        {label}
      </Text>
      {!!count && (
        <View
          style={{
            minWidth: 18,
            height: 18,
            paddingHorizontal: 5,
            borderRadius: 9,
            backgroundColor: selected ? onInk : "#CB6A36",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: "800", color: selected ? ink : "#fff" }}>{count}</Text>
        </View>
      )}
    </PressScale>
  );
}

/** Wrapping (sheet) or one-line scrolling (inline) group of single-choice chips. */
export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  scroll,
  compact,
  contentPadding = 0,
  labelFor,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  scroll?: boolean;
  compact?: boolean;
  /** Horizontal padding for a scrolling row that bleeds to the screen edge. */
  contentPadding?: number;
  labelFor?: (value: T) => string;
}) {
  const chips = options.map((opt) => (
    <FilterChip
      key={opt}
      label={labelFor ? labelFor(opt) : opt}
      selected={value === opt}
      onPress={() => onChange(opt)}
      compact={compact}
    />
  ));
  if (scroll) {
    return (
      <TabSafeScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingHorizontal: contentPadding }}
      >
        {chips}
      </TabSafeScrollView>
    );
  }
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chips}</View>;
}

// ─── Sort switch ─────────────────────────────────────────────────────────────
// Same look as the app's tab bars (My Pantry / Meals / Grocery): a light
// green track with the active option filled edge to edge.

export function SortSwitch<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { key: T; label: string; icon?: keyof typeof Ionicons.glyphMap }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  const { ink } = useFilterInk();
  return (
    <View
      style={{
        flexDirection: "row",
        borderRadius: 16,
        overflow: "hidden",
        backgroundColor: theme.isDark ? "#2f4438" : "#9CB5A5",
      }}
      accessibilityRole="radiogroup"
    >
      {options.map((opt) => {
        const on = opt.key === value;
        return (
          <TouchableOpacity
            key={opt.key}
            onPress={() => onChange(opt.key)}
            activeOpacity={0.8}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{
              flex: 1,
              height: 46,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "row",
              gap: 6,
              backgroundColor: on ? (theme.isDark ? "#2D5A45" : ink) : "transparent",
            }}
          >
            {opt.icon && <Ionicons name={opt.icon} size={15} color="#ffffff" />}
            <Text style={{ fontSize: 14, fontWeight: on ? "700" : "600", color: "#ffffff" }}>{opt.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── Toggle row (e.g. "Expiring soon only") ─────────────────────────────────

export function FilterToggleRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { ink, onInk, muted } = useFilterInk();
  return (
    <TouchableOpacity
      onPress={() => onChange(!value)}
      activeOpacity={0.75}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
    >
      <Ionicons name={icon} size={20} color={ink} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: ink }}>{title}</Text>
        {!!subtitle && <Text style={{ fontSize: 12.5, color: muted, marginTop: 2 }}>{subtitle}</Text>}
      </View>
      {/* Ink-outlined switch that fills when on */}
      <View
        style={{
          width: 46,
          height: 28,
          borderRadius: 14,
          borderWidth: 1.25,
          borderColor: ink,
          backgroundColor: value ? ink : "transparent",
          padding: 3,
          alignItems: value ? "flex-end" : "flex-start",
          justifyContent: "center",
        }}
      >
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: value ? onInk : ink }} />
      </View>
    </TouchableOpacity>
  );
}

// ─── Preference link rows (icon without a background) ──────────────────────

export function FilterLinkRow({
  icon,
  title,
  summary,
  onPress,
  first,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  summary?: string;
  onPress: () => void;
  first?: boolean;
}) {
  const { ink, muted, hairline } = useFilterInk();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${title}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingVertical: 13,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: hairline,
      }}
    >
      <Ionicons name={icon} size={20} color={ink} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: ink }}>{title}</Text>
        {!!summary && (
          <Text style={{ fontSize: 12.5, color: muted, marginTop: 2 }} numberOfLines={1}>
            {summary}
          </Text>
        )}
      </View>
      <Ionicons name="arrow-forward" size={18} color={ink} />
    </TouchableOpacity>
  );
}

// ─── Footer ──────────────────────────────────────────────────────────────────
// Same pair as the app's dialogs (Cancel / Save): a soft secondary button and
// a solid green Apply. Apply also says how many results the filters give.

export function FilterSheetFooter({
  onClear,
  canClear,
  onApply,
  resultText,
  bottomInset = 0,
}: {
  onClear: () => void;
  canClear: boolean;
  onApply: () => void;
  /** e.g. "12 meals" or "No matches" — shown under "Apply". */
  resultText?: string;
  bottomInset?: number;
}) {
  const theme = useTheme();
  const { ink, onInk, hairline } = useFilterInk();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 22,
        paddingTop: 14,
        paddingBottom: 14 + bottomInset,
        borderTopWidth: 1,
        borderTopColor: hairline,
      }}
    >
      <TouchableOpacity
        onPress={onClear}
        disabled={!canClear}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Clear all filters"
        style={{
          flex: 1,
          height: 54,
          borderRadius: 14,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.bgSubtle,
          opacity: canClear ? 1 : 0.5,
        }}
      >
        <Text style={{ fontSize: 15, fontWeight: "700", color: theme.textSecondary }}>Clear all</Text>
      </TouchableOpacity>
      <PressScale
        onPress={onApply}
        containerStyle={{ flex: 1.6 }}
        style={{
          height: 54,
          borderRadius: 14,
          backgroundColor: ink,
          alignItems: "center",
          justifyContent: "center",
        }}
        accessibilityLabel={resultText ? `Apply, ${resultText}` : "Apply"}
      >
        <Text style={{ fontSize: 16, fontWeight: "700", color: onInk }}>Apply</Text>
        {!!resultText && (
          <Text style={{ fontSize: 12, fontWeight: "500", color: onInk, opacity: 0.75, marginTop: 1 }}>
            {resultText}
          </Text>
        )}
      </PressScale>
    </View>
  );
}

// ─── Trigger button badge ────────────────────────────────────────────────────

/** Number badge for the button that opens a filter sheet. */
export function FilterCountBadge({ count, ringColor }: { count: number; ringColor: string }) {
  if (count <= 0) return null;
  return (
    <View
      style={{
        position: "absolute",
        top: -5,
        right: -5,
        minWidth: 20,
        height: 20,
        paddingHorizontal: 5,
        borderRadius: 10,
        backgroundColor: "#CB6A36",
        borderWidth: 2,
        borderColor: ringColor,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: "800", color: "#fff" }}>{count}</Text>
    </View>
  );
}
