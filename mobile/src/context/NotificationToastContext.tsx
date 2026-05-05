import React, {
  createContext,
  useContext,
  useRef,
  useCallback,
  useState,
} from "react";
import {
  Animated,
  TouchableOpacity,
  View,
  Text,
  Image,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { createAudioPlayer, setIsAudioActiveAsync } from "expo-audio";
import { rootNavigationRef } from "../navigation/RootNavigator";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ToastState {
  message: string;
  accentColor: string;
  iconName: keyof typeof Ionicons.glyphMap | null; // null = use bell image
}

interface NotificationToastContextValue {
  showNotificationToast: (data: Record<string, any>, body?: string) => void;
  showLaunchToast: (count: number) => void;
}

// ─── Category Classification ──────────────────────────────────────────────────

const CATEGORY_B_TYPE_KEYWORDS = [
  "report",
  "moderation",
  "system",
  "announcement",
  "approved",
  "rejected",
  "revision",
];
const CATEGORY_B_CATEGORIES = ["system", "moderation", "report"];

function isCategoryB(type: string, category?: string): boolean {
  const t = (type || "").toLowerCase();
  const c = (category || "").toLowerCase();
  return (
    CATEGORY_B_TYPE_KEYWORDS.some((k) => t.includes(k)) ||
    CATEGORY_B_CATEGORIES.includes(c)
  );
}

function getCategoryBConfig(
  type: string,
  data: Record<string, any>,
  body?: string
): { message: string; accentColor: string; iconName: keyof typeof Ionicons.glyphMap } {
  const t = (type || "").toLowerCase();
  const status = (data?.status || "").toLowerCase();

  // Report update
  if (t.includes("report")) {
    if (status === "resolved" || status === "closed") {
      return {
        message: "Report Update: We have resolved your report.",
        accentColor: "#1565C0",
        iconName: "checkmark-circle-outline",
      };
    }
    return {
      message: "Report Update: We are now reviewing your report.",
      accentColor: "#F57F17",
      iconName: "time-outline",
    };
  }

  // Post moderation
  if (
    t.includes("moderation") ||
    t.includes("approved") ||
    t.includes("rejected") ||
    t.includes("revision")
  ) {
    if (status === "approved" || t.includes("approved")) {
      return {
        message: "Post Status: Your post has been Approved.",
        accentColor: "#2E7D32",
        iconName: "checkmark-circle",
      };
    }
    if (status === "rejected" || t.includes("rejected")) {
      return {
        message: "Post Status: Your post has been Rejected.",
        accentColor: "#C62828",
        iconName: "close-circle",
      };
    }
    if (
      status === "needs_revision" ||
      status === "revision" ||
      t.includes("revision")
    ) {
      return {
        message: "Post Status: Your post Needs Revision.",
        accentColor: "#E65100",
        iconName: "warning",
      };
    }
    return {
      message: body || "Post Status: Your post has been reviewed.",
      accentColor: "#194132",
      iconName: "shield-checkmark-outline",
    };
  }

  // System announcement
  return {
    message: `System Alert: ${body || data?.message || "New system update."}`,
    accentColor: "#1B4332",
    iconName: "megaphone-outline",
  };
}

// ─── Context ──────────────────────────────────────────────────────────────────

const NotificationToastContext =
  createContext<NotificationToastContextValue | null>(null);

export function useNotificationToast(): NotificationToastContextValue {
  const ctx = useContext(NotificationToastContext);
  if (!ctx)
    throw new Error(
      "useNotificationToast must be used within NotificationToastProvider"
    );
  return ctx;
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export function NotificationToastProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const toastAnim = useRef(new Animated.Value(-200)).current;
  const socialCountRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isShowingRef = useRef(false);

  const [toastState, setToastState] = useState<ToastState>({
    message: "",
    accentColor: "#194132",
    iconName: null,
  });

  const notifPlayerRef = useRef(
    createAudioPlayer(
      require("../../assets/sounds/metallic_clink_notif_sound.mp3")
    )
  );

  const playSound = useCallback(async () => {
    try {
      await setIsAudioActiveAsync(true);
      notifPlayerRef.current.volume = 1.0;
      await notifPlayerRef.current.seekTo(0);
      notifPlayerRef.current.play();
    } catch (_) {}
  }, []);

  const animateIn = useCallback(() => {
    Animated.timing(toastAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, [toastAnim]);

  const animateOut = useCallback(
    (onDone?: () => void) => {
      Animated.timing(toastAnim, {
        toValue: -200,
        duration: 300,
        useNativeDriver: true,
      }).start(() => {
        isShowingRef.current = false;
        onDone?.();
      });
    },
    [toastAnim]
  );

  const resetDismissTimer = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      socialCountRef.current = 0;
      animateOut();
    }, 4000);
  }, [animateOut]);

  // Category A — social/account, increments count
  const showSocialToast = useCallback(
    (increment = 1) => {
      socialCountRef.current += increment;
      const count = socialCountRef.current;
      const message = `You have ${count} new update${count > 1 ? "s" : ""}`;

      setToastState({ message, accentColor: "#194132", iconName: null });

      if (!isShowingRef.current) {
        isShowingRef.current = true;
        animateIn();
        playSound();
      }
      resetDismissTimer();
    },
    [animateIn, playSound, resetDismissTimer]
  );

  // Category B — action feedback / system, replaces any current toast
  const showActionToast = useCallback(
    (
      message: string,
      accentColor: string,
      iconName: keyof typeof Ionicons.glyphMap
    ) => {
      const show = () => {
        setToastState({ message, accentColor, iconName });
        isShowingRef.current = true;
        animateIn();
        playSound();
        resetDismissTimer();
      };

      if (isShowingRef.current) {
        animateOut(show);
      } else {
        show();
      }
    },
    [animateIn, animateOut, playSound, resetDismissTimer]
  );

  // Public: called from Expo foreground push listener
  const showNotificationToast = useCallback(
    (data: Record<string, any>, body?: string) => {
      const type = data?.type || "";
      const category = data?.category || "";

      if (isCategoryB(type, category)) {
        const config = getCategoryBConfig(type, data, body);
        showActionToast(config.message, config.accentColor, config.iconName);
      } else {
        showSocialToast(1);
      }
    },
    [showSocialToast, showActionToast]
  );

  // Public: called once on app launch with total unread count
  const showLaunchToast = useCallback(
    (count: number) => {
      if (count <= 0) return;
      socialCountRef.current = count;
      const message = `You have ${count} new notification${count > 1 ? "s" : ""}`;
      setToastState({ message, accentColor: "#194132", iconName: null });
      isShowingRef.current = true;
      animateIn();
      playSound();
      resetDismissTimer();
    },
    [animateIn, playSound, resetDismissTimer]
  );

  const handlePress = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    socialCountRef.current = 0;
    animateOut();
    try {
      (rootNavigationRef as any).navigate("Main", {
        screen: "FeedTab",
        params: { screen: "Notifications" },
      });
    } catch {
      (rootNavigationRef as any).navigate("Notifications");
    }
  }, [animateOut]);

  return (
    <NotificationToastContext.Provider
      value={{ showNotificationToast, showLaunchToast }}
    >
      {children}

      {/* Global Notification Toast — rendered above all screens */}
      <Animated.View
        style={[styles.container, { transform: [{ translateY: toastAnim }] }]}
        pointerEvents="box-none"
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handlePress}
          style={[
            styles.toast,
            { borderLeftColor: toastState.accentColor, borderLeftWidth: 3 },
          ]}
        >
          {/* Icon circle — dynamic color for Category B, muted for Category A */}
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: toastState.accentColor + "22" },
            ]}
          >
            {toastState.iconName ? (
              <Ionicons
                name={toastState.iconName}
                size={18}
                color={toastState.accentColor}
              />
            ) : (
              <Image
                source={require("../../assets/images/bell-concierge.png")}
                style={styles.bellIcon}
              />
            )}
          </View>

          <Text
            style={[styles.message, { color: toastState.accentColor }]}
            numberOfLines={2}
          >
            {toastState.message}
          </Text>

          <Ionicons name="chevron-forward" size={16} color="#B0AEBF" />
        </TouchableOpacity>
      </Animated.View>
    </NotificationToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 16,
    right: 16,
    zIndex: 9999,
    marginTop: 64,
  },
  toast: {
    backgroundColor: "#F4F3F8",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  bellIcon: {
    width: 18,
    height: 18,
    resizeMode: "contain",
  },
  message: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
});
