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
  StyleSheet,
  PanResponder,
} from "react-native";
import Image from "../components/CachedImage";
import { Ionicons } from "@expo/vector-icons";
import { createAudioPlayer, setIsAudioActiveAsync } from "expo-audio";
import { rootNavigationRef } from "../navigation/RootNavigator";

// ─── Types ────────────────────────────────────────────────────────────────────

interface NavigationTarget {
  postId: string;
  postType: string;
  moderationType?: "POST_UNDER_REVIEW" | "POST_ACCEPTED" | "POST_REJECTED" | "POST_NEEDS_REVISION";
  adminRemarks?: string | null;
}

interface QueuedToast {
  message: string;
  accentColor: string;
  iconName: keyof typeof Ionicons.glyphMap | null;
  isInformational: boolean;
  navigationTarget: NavigationTarget | null;
  duration: number;
  showBorder: boolean;
}

interface ToastState {
  message: string;
  accentColor: string;
  iconName: keyof typeof Ionicons.glyphMap | null; // null = use bell image
  isInformational: boolean; // true = X button (no nav), false = chevron (nav)
  navigationTarget: NavigationTarget | null;
  showBorder: boolean;
}

interface NotificationToastContextValue {
  showNotificationToast: (data: Record<string, any>, body?: string) => void;
  showLaunchToast: (count: number) => void;
  showPostSubmittedToast: () => void;
  setToastEnabled: (enabled: boolean) => void;
  resetLaunchToast: () => void;
}

// ─── Category Classification ──────────────────────────────────────────────────

const CATEGORY_B_TYPE_KEYWORDS = [
  "report",
  "moderation",
  "system",
  "announcement",
  "approved",
  "accepted",
  "rejected",
  "revision",
  "review",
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

// ─── Enforcement Toast Config ─────────────────────────────────────────────────

function getEnforcementConfig(
  actionType: string,
  reportType: string
): { message: string; accentColor: string; iconName: keyof typeof Ionicons.glyphMap } {
  const a = (actionType || "").toLowerCase();
  const r = (reportType || "").toLowerCase();

  // Warn — applies to all report types
  if (a === "warn") {
    if (r === "comment") {
      return {
        message: "Warning: Your comment has received a community guideline violation warning.",
        accentColor: "#E65100",
        iconName: "alert-circle",
      };
    }
    if (r === "user") {
      return {
        message: "Warning: Your account has received a community guideline violation warning.",
        accentColor: "#E65100",
        iconName: "alert-circle",
      };
    }
    // post or default
    return {
      message: "Warning: Your post has received a community guideline violation warning.",
      accentColor: "#E65100",
      iconName: "alert-circle",
    };
  }

  // Post report enforcement
  if (r === "post" || (!r && a !== "remove_comment" && a !== "ban_commenting" && a !== "restrict_profile" && a !== "ban_user")) {
    if (a === "remove_content") {
      return {
        message: "Content Removed: Your post was removed for violating our community guidelines.",
        accentColor: "#C62828",
        iconName: "trash-outline",
      };
    }
    if (a === "temporary_suspend") {
      return {
        message: "Account Suspended: Your account has been temporarily suspended for guideline violations.",
        accentColor: "#B71C1C",
        iconName: "hourglass-outline",
      };
    }
    if (a === "permanently_ban") {
      return {
        message: "Account Banned: Your account has been permanently banned for violating our guidelines.",
        accentColor: "#B71C1C",
        iconName: "close-circle",
      };
    }
  }

  // Comment report enforcement
  if (r === "comment") {
    if (a === "remove_comment") {
      return {
        message: "Comment Removed: Your comment was removed for violating our community guidelines.",
        accentColor: "#C62828",
        iconName: "chatbubble-outline",
      };
    }
    if (a === "ban_commenting") {
      return {
        message: "Commenting Restricted: You are no longer able to post comments on HAIN.",
        accentColor: "#B71C1C",
        iconName: "chatbubbles-outline",
      };
    }
  }

  // User report enforcement
  if (r === "user") {
    if (a === "restrict_profile") {
      return {
        message: "Profile Restricted: Your profile has been restricted by our moderation team.",
        accentColor: "#E65100",
        iconName: "lock-closed-outline",
      };
    }
    if (a === "ban_user") {
      return {
        message: "Account Banned: Your account has been permanently banned for violating our guidelines.",
        accentColor: "#B71C1C",
        iconName: "person-remove-outline",
      };
    }
  }

  // Fallback generic
  return {
    message: "Account Action: An enforcement action has been applied to your account.",
    accentColor: "#C62828",
    iconName: "shield-outline",
  };
}

// ─── Category B Config ────────────────────────────────────────────────────────

function getCategoryBConfig(
  type: string,
  data: Record<string, any>,
  body?: string
): {
  message: string;
  accentColor: string;
  iconName: keyof typeof Ionicons.glyphMap;
  navigationTarget: NavigationTarget | null;
  isInformational: boolean;
} {
  const t = (type || "").toLowerCase();
  const postTitle = data?.post_title ? `"${data.post_title}"` : "your post";

  // Enforcement / report action — check action_type first
  if (t.includes("report_action") || t === "report_action") {
    const actionType = (data?.action_type || "").toLowerCase();
    const reportType = (data?.report_type || "").toLowerCase();

    if (actionType) {
      const enforcement = getEnforcementConfig(actionType, reportType);
      return { ...enforcement, navigationTarget: null, isInformational: false };
    }

    return {
      message: "Account Action: A moderation action has been applied to your account.",
      accentColor: "#C62828",
      iconName: "shield-outline",
      navigationTarget: null,
      isInformational: false,
    };
  }

  // Report status update (sent to reporter)
  if (t.includes("report_sent") || t === "report_sent") {
    const status = (data?.status || "").toLowerCase();
    if (status === "resolved" || status === "closed") {
      return {
        message: "Report Update: Your report has been resolved. Thank you for keeping HAIN safe.",
        accentColor: "#1565C0",
        iconName: "checkmark-circle-outline",
        navigationTarget: null,
        isInformational: false,
      };
    }
    return {
      message: "Report Update: We are now reviewing your report.",
      accentColor: "#F57F17",
      iconName: "time-outline",
      navigationTarget: null,
      isInformational: false,
    };
  }

  // Generic report (fallback for old "report" type keyword)
  if (t.includes("report") && !t.includes("report_action") && !t.includes("report_sent")) {
    return {
      message: "Report Update: We are now reviewing your report.",
      accentColor: "#F57F17",
      iconName: "time-outline",
      navigationTarget: null,
      isInformational: false,
    };
  }

  // Post moderation — tap navigates to the specific post
  const postId = data?.post_id ? String(data.post_id) : null;
  const postType = data?.post_type || "standard";
  const adminRemarks = data?.admin_remarks || null;

  if (
    t.includes("post_accepted") ||
    t === "post_accepted" ||
    (data?.current_status || "").toLowerCase() === "approved"
  ) {
    return {
      message: `Post Approved! ${postTitle} has been approved and is now live in the feed.`,
      accentColor: "#2E7D32",
      iconName: "checkmark-circle",
      navigationTarget: postId ? { postId, postType, moderationType: "POST_ACCEPTED", adminRemarks } : null,
      isInformational: false,
    };
  }

  if (
    t.includes("post_rejected") ||
    t === "post_rejected" ||
    (data?.current_status || "").toLowerCase() === "rejected"
  ) {
    const reason = adminRemarks ? ` Reason: ${adminRemarks}` : "";
    return {
      message: `Post Rejected: ${postTitle} was rejected.${reason}`,
      accentColor: "#C62828",
      iconName: "close-circle",
      navigationTarget: postId ? { postId, postType, moderationType: "POST_REJECTED", adminRemarks } : null,
      isInformational: false,
    };
  }

  if (
    t.includes("post_needs_revision") ||
    t === "post_needs_revision" ||
    t.includes("revision") ||
    (data?.current_status || "").toLowerCase() === "revision" ||
    (data?.current_status || "").toLowerCase() === "needs_revision"
  ) {
    const notes = adminRemarks ? ` Notes: ${adminRemarks}` : "";
    return {
      message: `Needs Revision: ${postTitle} needs changes before it can be approved.${notes}`,
      accentColor: "#E65100",
      iconName: "warning",
      navigationTarget: postId ? { postId, postType, moderationType: "POST_NEEDS_REVISION", adminRemarks } : null,
      isInformational: false,
    };
  }

  if (
    t.includes("post_under_review") ||
    t === "post_under_review" ||
    (data?.current_status || "").toLowerCase() === "pending"
  ) {
    return {
      message: `Under Review: ${postTitle} is being reviewed by our admin team.`,
      accentColor: "#F57F17",
      iconName: "time-outline",
      navigationTarget: postId ? { postId, postType, moderationType: "POST_UNDER_REVIEW", adminRemarks } : null,
      isInformational: false,
    };
  }

  // Summary toast — fired when more than 3 moderation notifications arrive at once
  if (t === "moderation_summary") {
    const counts = (data?.counts || {}) as Record<string, number>;
    const total: number = data?.total || 0;

    const parts: string[] = [];
    if (counts.POST_ACCEPTED)
      parts.push(`${counts.POST_ACCEPTED} post${counts.POST_ACCEPTED > 1 ? "s" : ""} approved`);
    if (counts.POST_UNDER_REVIEW)
      parts.push(`${counts.POST_UNDER_REVIEW} under review`);
    if (counts.POST_NEEDS_REVISION)
      parts.push(`${counts.POST_NEEDS_REVISION} need${counts.POST_NEEDS_REVISION > 1 ? "" : "s"} revision`);
    if (counts.POST_REJECTED)
      parts.push(`${counts.POST_REJECTED} rejected`);

    let message: string;
    if (parts.length === 0)
      message = `${total} post update${total > 1 ? "s" : ""}. Tap to view.`;
    else if (parts.length === 1)
      message = `${parts[0]}. Tap to view all.`;
    else if (parts.length === 2)
      message = `${parts[0]} and ${parts[1]}. Tap to view all.`;
    else
      message = `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}. Tap to view all.`;

    return {
      message,
      accentColor: "#194132",
      iconName: "albums-outline",
      navigationTarget: null, // navigates to Notifications screen
      isInformational: false,
    };
  }

  // Moderation fallback
  if (t.includes("moderation") || t.includes("approved") || t.includes("rejected")) {
    return {
      message: body || "Post Status: Your post has been reviewed.",
      accentColor: "#194132",
      iconName: "shield-checkmark-outline",
      navigationTarget: null,
      isInformational: false,
    };
  }

  // System announcement
  return {
    message: `System Alert: ${body || data?.message || "New system update."}`,
    accentColor: "#1B4332",
    iconName: "megaphone-outline",
    navigationTarget: null,
    isInformational: false,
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
  const isActionToastRef = useRef(false);           // true when a Category B toast is showing
  const toastQueueRef = useRef<QueuedToast[]>([]);  // pending Category B toasts
  const processQueueRef = useRef<() => void>(() => {}); // break circular dep
  const deferredLaunchCountRef = useRef<number>(0); // launch toast deferred while action toasts are showing
  const launchToastShownRef = useRef(false);        // show launch toast only once per session
  const shownSocialIdsRef = useRef<Set<string>>(new Set()); // dedup social push toasts by notification_id
  const toastEnabledRef = useRef(false);            // only true when Food Feed is focused

  const [toastState, setToastState] = useState<ToastState>({
    message: "",
    accentColor: "#194132",
    iconName: null,
    isInformational: false,
    navigationTarget: null,
    showBorder: false,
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
      }).start(({ finished }) => {
        // If another animateOut interrupted this one, finished is false.
        // Skip the callback — the winning animation will handle cleanup.
        if (!finished) return;
        isShowingRef.current = false;
        onDone?.();
      });
    },
    [toastAnim]
  );

  // Internal: show a queued toast immediately (assumes nothing is currently showing)
  const _show = useCallback(
    (item: QueuedToast) => {
      setToastState({
        message: item.message,
        accentColor: item.accentColor,
        iconName: item.iconName,
        isInformational: item.isInformational,
        navigationTarget: item.navigationTarget,
        showBorder: item.showBorder,
      });
      isShowingRef.current = true;
      isActionToastRef.current = true;
      requestAnimationFrame(() => {
        animateIn();
        playSound();
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          socialCountRef.current = 0;
          animateOut(() => processQueueRef.current());
        }, item.duration);
      });
    },
    [animateIn, animateOut, playSound]
  );

  // Shifts next item from queue and shows it, or marks idle.
  // 800 ms pause between toasts gives the user time to read each one.
  // After the queue drains, shows the deferred launch toast if one was held back.
  processQueueRef.current = () => {
    isShowingRef.current = false;
    isActionToastRef.current = false;
    const next = toastQueueRef.current.shift();
    if (next) {
      setTimeout(() => {
        // A foreground push may have started showing during the 800ms pause.
        // Put the item back so its processQueueRef call picks it up when done.
        if (isShowingRef.current) {
          toastQueueRef.current.unshift(next);
          return;
        }
        _show(next);
      }, 800);
    } else if (deferredLaunchCountRef.current > 0) {
      const count = deferredLaunchCountRef.current;
      deferredLaunchCountRef.current = 0;
      setTimeout(() => {
        // Guard: re-defer if something appeared during the 800ms pause,
        // or if the Feed tab is no longer focused (launch toast is social-only).
        if (isShowingRef.current || toastQueueRef.current.length > 0 || !toastEnabledRef.current) {
          if (deferredLaunchCountRef.current === 0) deferredLaunchCountRef.current = count;
          return;
        }
        socialCountRef.current = count;
        setToastState({
          message: `You have ${count} new notification${count > 1 ? "s" : ""}`,
          accentColor: "#194132",
          iconName: null,
          isInformational: false,
          navigationTarget: null,
          showBorder: false,
        });
        // Mark as showing now so any incoming Category B toast sees it and goes
        // to the third branch (queue + dismiss) rather than calling _show directly.
        isShowingRef.current = true;
        // RAF double-check: if a moderation push arrived between the guard above
        // and this frame (and was queued via the third branch), abort the slide-in
        // entirely so the launch toast never visually pops before being dismissed.
        requestAnimationFrame(() => {
          if (toastQueueRef.current.length > 0 || isActionToastRef.current) {
            isShowingRef.current = false;
            if (deferredLaunchCountRef.current === 0) deferredLaunchCountRef.current = count;
            return;
          }
          animateIn();
          playSound();
          resetDismissTimer();
        });
      }, 800);
    }
  };

  const resetDismissTimer = useCallback((duration = 6000) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      socialCountRef.current = 0;
      animateOut(() => processQueueRef.current());
    }, duration);
  }, [animateOut]);

  const dismiss = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    socialCountRef.current = 0;
    animateOut(() => processQueueRef.current());
  }, [animateOut]);

  // Category A — social/account, increments count
  const showSocialToast = useCallback(
    (increment = 1) => {
      socialCountRef.current += increment;
      const count = socialCountRef.current;
      const message = `You have ${count} new update${count > 1 ? "s" : ""}`;

      setToastState({
        message,
        accentColor: "#194132",
        iconName: null,
        isInformational: false,
        navigationTarget: null,
        showBorder: false,
      });

      if (!isShowingRef.current) {
        isShowingRef.current = true;
        animateIn();
        playSound();
      }
      resetDismissTimer();
    },
    [animateIn, playSound, resetDismissTimer]
  );

  // Category B — action feedback / system, queued so multiple toasts show one after another
  const showActionToast = useCallback(
    (
      message: string,
      accentColor: string,
      iconName: keyof typeof Ionicons.glyphMap | null,
      isInformational: boolean,
      navigationTarget: NavigationTarget | null,
      duration = 6000,
      showBorder = false
    ) => {
      const item: QueuedToast = { message, accentColor, iconName, isInformational, navigationTarget, duration, showBorder };

      if (!isShowingRef.current) {
        // Nothing showing — display immediately
        _show(item);
      } else if (isActionToastRef.current) {
        // Another Category B toast is showing — queue this one, it will
        // automatically display when the current toast finishes
        toastQueueRef.current.push(item);
      } else {
        // A social/launch toast is showing — push to queue and dismiss it immediately
        // so the more important Category B toast appears without delay.
        // Preserve the social count so the launch toast re-appears after the queue
        // drains (processQueueRef picks it up from deferredLaunchCountRef).
        if (socialCountRef.current > 0 && deferredLaunchCountRef.current === 0) {
          deferredLaunchCountRef.current = socialCountRef.current;
          socialCountRef.current = 0;
        }
        toastQueueRef.current.push(item);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        animateOut(() => processQueueRef.current());
      }
    },
    [_show, animateOut]
  );

  const setToastEnabled = useCallback((enabled: boolean) => {
    toastEnabledRef.current = enabled;
  }, []);

  // Public: called from Expo foreground push listener and checkOnce in App.tsx
  const showNotificationToast = useCallback(
    (data: Record<string, any>, body?: string) => {
      const type = data?.type || "";
      const category = data?.category || "";

      if (isCategoryB(type, category)) {
        // Category B (moderation/system) — always show regardless of which screen
        // is focused; these are priority notifications the user must not miss
        const config = getCategoryBConfig(type, data, body);
        showActionToast(
          config.message,
          config.accentColor,
          config.iconName,
          config.isInformational,
          config.navigationTarget
        );
      } else {
        // Category A (social: likes, follows, comments) — only show when Food
        // Feed is focused so they don't interrupt other screens
        if (!toastEnabledRef.current) return;
        // Dedup by notification_id — same push must not increment the counter twice
        const notifId = data?.notification_id ? String(data.notification_id) : null;
        if (notifId) {
          if (shownSocialIdsRef.current.has(notifId)) return;
          shownSocialIdsRef.current.add(notifId);
        }
        showSocialToast(1);
      }
    },
    [showSocialToast, showActionToast]
  );

  // Public: called from checkOnce in App.tsx after moderation toasts are queued.
  // Always routes through deferredLaunchCountRef so Category B toasts (moderation,
  // post-submitted, push notifications) always take visual priority — the launch
  // toast never animates in directly and will never race with a moderation toast.
  const showLaunchToast = useCallback(
    (count: number) => {
      if (count <= 0) return;
      if (launchToastShownRef.current) return; // already shown this foreground session
      launchToastShownRef.current = true;
      // Store the count and let processQueueRef show it when the queue is clear.
      // If nothing is showing right now, kick processQueueRef immediately —
      // it will apply the standard 800 ms inter-toast pause before displaying.
      deferredLaunchCountRef.current = count;
      if (!isShowingRef.current && toastQueueRef.current.length === 0) {
        processQueueRef.current();
      }
    },
    []
  );

  // Public: resets the per-foreground-session guard so the launch toast can
  // show again after the app returns from background.
  const resetLaunchToast = useCallback(() => {
    launchToastShownRef.current = false;
  }, []);

  // Public: called after post submission — informational, no navigation, 5s duration
  const showPostSubmittedToast = useCallback(() => {
    showActionToast(
      "Post submitted successfully! Wait for Admin approval before it appears in the feed.",
      "#194132",
      null, // uses chef-wait-post.png image instead
      true,
      null,
      5000,
      false // no left border for post-submitted toast
    );
  }, [showActionToast]);

  const swipePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) => {
        // Capture horizontal swipe-left or vertical swipe-up
        return (
          (gs.dx < -10 && Math.abs(gs.dx) > Math.abs(gs.dy)) ||
          (gs.dy < -10 && Math.abs(gs.dy) > Math.abs(gs.dx))
        );
      },
      onPanResponderRelease: (_, gs) => {
        const isSwipeLeft = gs.dx < -40 && Math.abs(gs.dx) > Math.abs(gs.dy);
        const isSwipeUp = gs.dy < -30 && Math.abs(gs.dy) > Math.abs(gs.dx);
        if (isSwipeLeft || isSwipeUp) {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          socialCountRef.current = 0;
          animateOut(() => processQueueRef.current());
        }
      },
    })
  ).current;

  const handlePress = useCallback(() => {
    const { isInformational: isInfo, navigationTarget: navTarget } = toastState;

    // Informational toasts just close on press
    if (isInfo) {
      dismiss();
      return;
    }

    dismiss();

    // Navigate to specific post if available
    if (navTarget?.postId) {
      try {
        if (navTarget.postType === "recipe") {
          (rootNavigationRef as any).navigate("Main", {
            screen: "FeedTab",
            params: {
              screen: "RecipeDetail",
              params: {
                postId: navTarget.postId,
                directLoad: true,
                moderationType: navTarget.moderationType,
                adminRemarks: navTarget.adminRemarks,
              },
            },
          });
        } else {
          (rootNavigationRef as any).navigate("Main", {
            screen: "FeedTab",
            params: {
              screen: "PostFeed",
              params: {
                postId: navTarget.postId,
                singlePostOnly: true,
                directLoad: true,
                moderationType: navTarget.moderationType,
                adminRemarks: navTarget.adminRemarks,
              },
            },
          });
        }
      } catch {
        navigateToNotifications();
      }
      return;
    }

    navigateToNotifications();
  }, [toastState, dismiss]);

  const navigateToNotifications = () => {
    try {
      (rootNavigationRef as any).navigate("Main", {
        screen: "FeedTab",
        params: { screen: "Notifications" },
      });
    } catch {
      (rootNavigationRef as any).navigate("Notifications");
    }
  };

  return (
    <NotificationToastContext.Provider
      value={{ showNotificationToast, showLaunchToast, showPostSubmittedToast, setToastEnabled, resetLaunchToast }}
    >
      {children}

      {/* Global Notification Toast — rendered above all screens */}
      <Animated.View
        style={[styles.container, { transform: [{ translateY: toastAnim }] }]}
        {...swipePanResponder.panHandlers}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handlePress}
          style={[
            styles.toast,
            toastState.showBorder && { borderLeftColor: toastState.accentColor, borderLeftWidth: 3 },
          ]}
        >
          {/* Icon circle */}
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
            ) : toastState.isInformational ? (
              <Image
                source={require("../../assets/images/chef-wait-post.png")}
                style={styles.bellIcon}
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

          {/* X button for informational toasts, chevron for navigable */}
          {toastState.isInformational ? (
            <TouchableOpacity
              onPress={dismiss}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={16} color="#B0AEBF" />
            </TouchableOpacity>
          ) : (
            <Ionicons name="chevron-forward" size={16} color="#B0AEBF" />
          )}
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
  closeButton: {
    padding: 2,
  },
});
