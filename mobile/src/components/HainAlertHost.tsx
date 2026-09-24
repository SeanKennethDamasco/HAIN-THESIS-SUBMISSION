import React, { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import Image from "./CachedImage";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import {
  HainAlertButton,
  HainAlertRequest,
  HainAlertVariant,
  useHainAlertStore,
} from "./hainAlert";

// ─── HAIN theme ───────────────────────────────────────────────────────────────
const BRAND = "#194132";
const BRAND_SOFT = "#EEF8F5";
const INK = "#111827";
const MUTED = "#6B7280";
const DANGER = "#C0392B";

const VARIANTS: Record<
  HainAlertVariant,
  { icon: keyof typeof Ionicons.glyphMap; color: string; soft: string; ring: string }
> = {
  info:    { icon: "information-circle-outline", color: BRAND,     soft: BRAND_SOFT, ring: "#D4ECE5" },
  confirm: { icon: "help-circle-outline",        color: BRAND,     soft: BRAND_SOFT, ring: "#D4ECE5" },
  success: { icon: "checkmark-circle-outline",   color: "#1D9E75", soft: "#E7F6EF", ring: "#CDEBDD" },
  warning: { icon: "alert-circle-outline",       color: "#C77712", soft: "#FDF3E4", ring: "#F6E2C2" },
  error:   { icon: "close-circle-outline",       color: DANGER,    soft: "#FBECEA", ring: "#F4D3CF" },
  danger:  { icon: "trash-outline",              color: DANGER,    soft: "#FBECEA", ring: "#F4D3CF" },
};

const FONT = {
  regular: "Montserrat_400Regular",
  semibold: "Montserrat_600SemiBold",
  bold: "Montserrat_700Bold",
};

/**
 * Renders the dialog requested through `hainAlert()`. Mount once at the app
 * root. Alerts queue: an alert opened from another alert's button shows next.
 */
export default function HainAlertHost() {
  const current = useHainAlertStore((s) => s.queue[0]);
  const shift = useHainAlertStore((s) => s.shift);

  return (
    <Modal
      visible={!!current}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        // Android back button — same as tapping outside.
        if (current?.options.cancelable) {
          shift();
          current.options.onDismiss?.();
        }
      }}
    >
      {current ? <AlertCard key={current.id} request={current} onClose={shift} /> : null}
    </Modal>
  );
}

function AlertCard({ request, onClose }: { request: HainAlertRequest; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(lift, { toValue: 1, damping: 18, stiffness: 220, mass: 0.8, useNativeDriver: true }),
    ]).start();
  }, [fade, lift]);

  const close = (after?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(fade, { toValue: 0, duration: 130, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      onClose();
      // Run the button's action after this alert is gone, so an action that
      // opens another alert (or navigates) doesn't fight this one.
      after?.();
    });
  };

  const { title, message, buttons, options } = request;
  const theme = VARIANTS[options.variant];

  // Cancel always reads first (left / bottom); the main action goes last.
  const ordered = [
    ...buttons.filter((b) => b.style === "cancel"),
    ...buttons.filter((b) => b.style !== "cancel"),
  ];
  const stacked = ordered.length > 2;

  const cardWidth = Math.min(width - 48, 360);

  return (
    <View style={styles.fill}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => options.cancelable && close(options.onDismiss)}
          accessibilityLabel="Close dialog"
        />
      </Animated.View>

      <Animated.View
        accessibilityViewIsModal
        accessibilityRole="alert"
        style={[
          styles.card,
          {
            width: cardWidth,
            opacity: fade,
            transform: [
              { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
              { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
            ],
          },
        ]}
      >
        {/* Badge */}
        {options.imageUrl ? (
          <Image source={{ uri: options.imageUrl }} style={styles.image} />
        ) : (
          <View style={[styles.badgeRing, { backgroundColor: theme.ring }]}>
            <View style={[styles.badge, { backgroundColor: theme.soft }]}>
              <Ionicons
                name={(options.icon as keyof typeof Ionicons.glyphMap) ?? theme.icon}
                size={26}
                color={theme.color}
              />
            </View>
          </View>
        )}

        <Text style={styles.title}>{title}</Text>
        {!!message && <Text style={styles.message}>{message}</Text>}

        <View style={[styles.actions, stacked ? styles.actionsStacked : styles.actionsRow]}>
          {(stacked ? [...ordered].reverse() : ordered).map((button, index) => (
            <AlertAction
              key={`${button.text}-${index}`}
              button={button}
              primary={button.style !== "cancel" && (ordered.length === 1 || button === ordered[ordered.length - 1])}
              stacked={stacked}
              onPress={() => close(button.onPress ? () => button.onPress?.() : undefined)}
            />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

function AlertAction({
  button,
  primary,
  stacked,
  onPress,
}: {
  button: HainAlertButton;
  primary: boolean;
  stacked: boolean;
  onPress: () => void;
}) {
  const destructive = button.style === "destructive";
  const cancel = button.style === "cancel";

  const background = destructive
    ? DANGER
    : primary
      ? BRAND
      : cancel
        ? "#F3F4F6"
        : BRAND_SOFT;
  const color = destructive || primary ? "#FFFFFF" : cancel ? "#374151" : BRAND;

  // Stacked cancel reads as a quiet text link under the real actions.
  if (stacked && cancel) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.6} style={styles.linkButton}>
        <Text style={[styles.buttonText, { color: MUTED }]}>{button.text ?? "Cancel"}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      style={[
        styles.button,
        stacked ? styles.buttonStacked : styles.buttonRow,
        { backgroundColor: background },
      ]}
    >
      <Text style={[styles.buttonText, { color }]} numberOfLines={1}>
        {button.text ?? "OK"}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  backdrop: {
    backgroundColor: "rgba(9, 24, 18, 0.48)",
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingTop: 26,
    paddingHorizontal: 22,
    paddingBottom: 20,
    alignItems: "center",
    shadowColor: "#0B1F17",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 28,
    elevation: 16,
  },
  badgeRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    padding: 4,
    marginBottom: 16,
  },
  badge: {
    flex: 1,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  image: {
    width: 64,
    height: 64,
    borderRadius: 32,
    marginBottom: 16,
    backgroundColor: "#F3F4F6",
  },
  title: {
    fontFamily: FONT.bold,
    fontSize: 18,
    lineHeight: 24,
    color: INK,
    textAlign: "center",
  },
  message: {
    fontFamily: FONT.regular,
    fontSize: 14,
    lineHeight: 21,
    color: MUTED,
    textAlign: "center",
    marginTop: 8,
  },
  actions: {
    width: "100%",
    marginTop: 22,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  actionsStacked: {
    flexDirection: "column",
    gap: 10,
  },
  button: {
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  buttonRow: {
    flex: 1,
  },
  buttonStacked: {
    alignSelf: "stretch",
  },
  linkButton: {
    alignSelf: "center",
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  buttonText: {
    fontFamily: FONT.semibold,
    fontSize: 15,
  },
});
