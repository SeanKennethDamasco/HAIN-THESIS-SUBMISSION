import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  Image,
  TouchableOpacity,
  Modal,
  StatusBar,
  StyleSheet,
  Text,
  Dimensions,
  ScrollView,
  Pressable,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withSequence,
  withTiming,
  withDelay,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FeedPost } from "../api/feedApi";

// ─── Constants ───────────────────────────────────────────────────────────────
const { width: W, height: H } = Dimensions.get("window");
const GREEN_DARK    = "#194132";
const GREEN_ACCENT  = "#4ade80";
const BG            = "#060d0b";
const RECIPE_PANEL  = Math.round(H * 0.56);
const PILL_H        = 60;          // approximate pill height
const HIDE_DELAY_MS = 3200;

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmtCount(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000)     return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}
function fmtTime(s: number): string {
  if (!s || !isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
}

// ─── Props ───────────────────────────────────────────────────────────────────
interface Props {
  visible:    boolean;
  post:       FeedPost | null;
  onDismiss:  () => void;
  onLike:     () => void;
  onComment:  () => void;
  onBookmark: () => void;
  onShare:    () => void;
}

// ─── Component ───────────────────────────────────────────────────────────────
const MediaViewerModal: React.FC<Props> = ({
  visible, post, onDismiss, onLike, onComment, onBookmark, onShare,
}) => {
  const insets = useSafeAreaInsets();

  // ── Video player ─────────────────────────────────────────────────────────
  const player = useVideoPlayer(post?.video ?? "", (p) => {
    p.loop = false; p.muted = false;
  });
  const [isPlaying,   setIsPlaying]   = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration,    setDuration]    = useState(0);
  const pollRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Recipe peek ──────────────────────────────────────────────────────────
  const [peekOpen, setPeekOpen] = useState(false);

  // ── Reanimated values ────────────────────────────────────────────────────
  const heartScale    = useSharedValue(1);
  const peekY         = useSharedValue(RECIPE_PANEL);
  const ctrlOpacity   = useSharedValue(1);
  const pillSlide     = useSharedValue(48);
  const pillFade      = useSharedValue(0);
  const triggerFade   = useSharedValue(0);
  const headerFade    = useSharedValue(0);

  const heartStyle   = useAnimatedStyle(() => ({ transform: [{ scale: heartScale.value }] }));
  const peekStyle    = useAnimatedStyle(() => ({ transform: [{ translateY: peekY.value }] }));
  const ctrlStyle    = useAnimatedStyle(() => ({ opacity: ctrlOpacity.value }));
  const pillStyle    = useAnimatedStyle(() => ({
    transform: [{ translateY: pillSlide.value }],
    opacity: pillFade.value,
  }));
  const triggerStyle = useAnimatedStyle(() => ({ opacity: triggerFade.value }));
  const headerStyle  = useAnimatedStyle(() => ({ opacity: headerFade.value }));

  // ── Entrance animation on open ───────────────────────────────────────────
  useEffect(() => {
    if (visible) {
      // Header fades in immediately
      headerFade.value = withTiming(1, { duration: 280 });
      // Pill slides up with a slight delay
      pillSlide.value  = withDelay(120, withSpring(0, { damping: 15, stiffness: 180 }));
      pillFade.value   = withDelay(120, withTiming(1, { duration: 300 }));
      // Recipe trigger fades in last
      triggerFade.value = withDelay(350, withTiming(1, { duration: 350 }));
    } else {
      headerFade.value  = 0;
      pillSlide.value   = 48;
      pillFade.value    = 0;
      triggerFade.value = 0;
    }
  }, [visible]); // eslint-disable-line

  // ── Heart ────────────────────────────────────────────────────────────────
  const handleLike = useCallback(() => {
    heartScale.value = withSequence(
      withSpring(1.55, { damping: 3, stiffness: 420 }),
      withSpring(1,    { damping: 7, stiffness: 220 }),
    );
    onLike();
  }, [heartScale, onLike]);

  // ── Recipe peek ──────────────────────────────────────────────────────────
  const openPeek = useCallback(() => {
    setPeekOpen(true);
    peekY.value = withSpring(0, { damping: 18, stiffness: 160 });
  }, [peekY]);

  const closePeek = useCallback(() => {
    peekY.value = withTiming(RECIPE_PANEL, { duration: 280 });
    setTimeout(() => setPeekOpen(false), 300);
  }, [peekY]);

  // ── Video controls ───────────────────────────────────────────────────────
  const scheduleHide = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      ctrlOpacity.value = withTiming(0, { duration: 500 });
    }, HIDE_DELAY_MS);
  }, [ctrlOpacity]);

  const revealControls = useCallback(() => {
    ctrlOpacity.value = withTiming(1, { duration: 180 });
    scheduleHide();
  }, [ctrlOpacity, scheduleHide]);

  const togglePlay = useCallback(() => {
    player.playing ? player.pause() : player.play();
    revealControls();
  }, [player, revealControls]);

  // ── Video polling ────────────────────────────────────────────────────────
  useEffect(() => {
    if (visible && post?.video) {
      pollRef.current = setInterval(() => {
        try {
          setIsPlaying(player.playing ?? false);
          setCurrentTime(player.currentTime ?? 0);
          setDuration(player.duration ?? 0);
        } catch {}
      }, 250);
      ctrlOpacity.value = 1;
      scheduleHide();
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [visible, post?.video]); // eslint-disable-line

  // ── Cleanup on close ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!visible) {
      try { player.pause(); } catch {}
      setPeekOpen(false);
      peekY.value = RECIPE_PANEL;
      if (timerRef.current) clearTimeout(timerRef.current);
    }
  }, [visible, player, peekY]);

  if (!visible || !post) return null;

  // ── Post-type flags ──────────────────────────────────────────────────────
  const hasImage     = !!post.image;
  const hasVideo     = !!post.video && !post.image;
  const splitInstructionText = (text: string): string[] =>
    text
      .split(/\r?\n+/)
      .map((line) =>
        line
          .replace(/^\s*(?:step\s*)?\d+[\.\)]\s*/i, "")
          .replace(/^\s*[-*•]\s*/, "")
          .trim()
      )
      .filter(Boolean);

  const recipeSteps = (post.steps ?? post.instructions ?? [])
    .flatMap((step: any) =>
      splitInstructionText(
        typeof step === "string"
          ? step
          : String(step?.text ?? step?.step ?? step ?? "").trim()
      )
    );

  const isRecipePost = !!(
    (post.ingredients?.length  ?? 0) > 0 ||
    recipeSteps.length > 0
  );
  const progress   = duration > 0 ? Math.min(currentTime / duration, 1) : 0;
  const bottomBase = insets.bottom + 24;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onDismiss}
      statusBarTranslucent
      hardwareAccelerated
    >
      <StatusBar hidden translucent backgroundColor="transparent" />

      <View style={s.root}>

        {/* ══ MEDIA ════════════════════════════════════════════════════════ */}
        {hasImage && (
          <Image source={{ uri: post.image! }} style={s.media} resizeMode="contain" />
        )}

        {hasVideo && (
          <View style={s.media}>
            <VideoView
              player={player}
              style={StyleSheet.absoluteFillObject}
              nativeControls={false}
              contentFit="contain"
              allowsFullscreen={false}
              allowsPictureInPicture={false}
            />
            <Pressable style={StyleSheet.absoluteFillObject} onPress={revealControls} />

            {/* Fading video controls */}
            <Animated.View style={[StyleSheet.absoluteFillObject, ctrlStyle]} pointerEvents="box-none">
              {/* Play / Pause */}
              <TouchableOpacity style={s.playWrap} onPress={togglePlay} activeOpacity={0.8}>
                <BlurView intensity={26} tint="dark" style={s.playCircle}>
                  <Ionicons
                    name={isPlaying ? "pause" : "play"}
                    size={28}
                    color="white"
                    style={isPlaying ? undefined : { marginLeft: 3 }}
                  />
                </BlurView>
              </TouchableOpacity>

              {/* Progress row */}
              <View style={[s.progressRow, { bottom: bottomBase + PILL_H + 50 }]}>
                <Text style={s.timeText}>{fmtTime(currentTime)}</Text>
                <View style={s.trackWrap}>
                  <View style={s.trackBg} />
                  <View style={[s.trackFill, { width: `${Math.round(progress * 100)}%` as any }]} />
                  <View style={[s.trackThumb, { left: `${Math.round(progress * 100)}%` as any }]} />
                </View>
                <Text style={s.timeText}>{fmtTime(duration)}</Text>
              </View>
            </Animated.View>
          </View>
        )}

        {/* ══ TOP GRADIENT ════════════════════════════════════════════════ */}
        <LinearGradient
          colors={[`${BG}DD`, `${BG}99`, "transparent"]}
          style={s.topGrad}
          pointerEvents="none"
        />

        {/* ══ HEADER ROW (back btn + author) ══════════════════════════════ */}
        <Animated.View style={[s.headerRow, { top: insets.top + 10 }, headerStyle]}>
          {/* Back button */}
          <TouchableOpacity onPress={onDismiss} activeOpacity={0.85} style={s.backHit}>
            <BlurView intensity={22} tint="dark" style={s.backCircle}>
              <Ionicons name="arrow-back" size={18} color="white" />
            </BlurView>
          </TouchableOpacity>

          {/* Author info */}
          <View style={s.authorRow}>
            <View style={s.avatarWrap}>
              {post.user.avatar
                ? <Image source={{ uri: post.user.avatar }} style={s.avatarImg} />
                : <Ionicons name="person" size={13} color="#9ca3af" />
              }
            </View>
            <View>
              <Text style={s.authorName} numberOfLines={1}>{post.user.name}</Text>
              {isRecipePost && (
                <View style={s.recipeBadge}>
                  <Ionicons name="restaurant-outline" size={9} color="rgba(255,255,255,0.6)" />
                  <Text style={s.recipeBadgeText}>Recipe</Text>
                </View>
              )}
            </View>
          </View>
        </Animated.View>

        {/* ══ RECIPE PEEK TRIGGER (right side, recipe posts only) ═════════ */}
        {isRecipePost && (
          <Animated.View style={[s.peekTrigger, { top: H * 0.40 }, triggerStyle]}>
            <TouchableOpacity onPress={peekOpen ? closePeek : openPeek} activeOpacity={0.85}>
              <BlurView intensity={28} tint="dark" style={s.peekTriggerBlur}>
                <Ionicons
                  name={peekOpen ? "chevron-down" : "list-outline"}
                  size={18}
                  color="white"
                />
                {!peekOpen && (
                  <Text style={s.peekTriggerLabel}>Recipe{"\n"}Card</Text>
                )}
              </BlurView>
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* ══ BOTTOM GRADIENT ══════════════════════════════════════════════ */}
        <LinearGradient
          colors={["transparent", `${BG}AA`, `${BG}EE`]}
          style={s.bottomGrad}
          pointerEvents="none"
        />

        {/* ══ POST TITLE (above engagement pill) ══════════════════════════ */}
        {!!post.title && (
          <Animated.View
            style={[s.titleWrap, { bottom: bottomBase + PILL_H + 12 }, headerStyle]}
          >
            <Text style={s.titleText} numberOfLines={2}>{post.title}</Text>
            {post.tags && post.tags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, paddingTop: 6 }}
              >
                {post.tags.slice(0, 4).map((tag, i) => (
                  <View key={i} style={s.tagChip}>
                    <Text style={s.tagText}>#{tag}</Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </Animated.View>
        )}

        {/* ══ FLOATING ENGAGEMENT PILL ════════════════════════════════════ */}
        <Animated.View style={[s.pillWrap, { bottom: bottomBase }, pillStyle]}>
          <BlurView intensity={30} tint="dark" style={s.pill}>

            {/* ── Heart ── */}
            <TouchableOpacity style={s.pillBtn} onPress={handleLike} activeOpacity={0.75}>
              <Animated.View style={heartStyle}>
                <Ionicons
                  name={post.isLiked ? "heart" : "heart-outline"}
                  size={22}
                  color={post.isLiked ? "#f87171" : "white"}
                />
              </Animated.View>
              <Text style={[s.pillCount, post.isLiked && s.likedCount]}>
                {fmtCount(post.likesCount)}
              </Text>
            </TouchableOpacity>

            <View style={s.pillDivider} />

            {/* ── Comment ── */}
            <TouchableOpacity style={s.pillBtn} onPress={onComment} activeOpacity={0.75}>
              <Ionicons name="chatbubble-outline" size={21} color="white" />
              <Text style={s.pillCount}>{fmtCount(post.commentsCount)}</Text>
            </TouchableOpacity>

            <View style={s.pillDivider} />

            {/* ── Bookmark ── */}
            <TouchableOpacity style={s.pillBtn} onPress={onBookmark} activeOpacity={0.75}>
              <Ionicons
                name={post.isBookmarked ? "bookmark" : "bookmark-outline"}
                size={21}
                color={post.isBookmarked ? "white" : "white"}
              />
            </TouchableOpacity>

            <View style={s.pillDivider} />

            {/* ── Share ── */}
            <TouchableOpacity style={s.pillBtn} onPress={onShare} activeOpacity={0.75}>
              <Ionicons name="share-outline" size={21} color="white" />
            </TouchableOpacity>

          </BlurView>
        </Animated.View>

        {/* ══ RECIPE PEEK PANEL ════════════════════════════════════════════ */}
        {isRecipePost && (
          <Animated.View
            style={[s.peekPanel, peekStyle]}
            pointerEvents={peekOpen ? "auto" : "none"}
          >
            <BlurView intensity={50} tint="dark" style={s.peekBlur}>

              {/* Top accent line */}
              <View style={s.peekAccentLine} />

              {/* Drag handle */}
              <View style={s.peekDragHandle} />

              {/* Header */}
              <View style={s.peekHeader}>
                <View style={s.peekIconBadge}>
                  <Ionicons name="restaurant-outline" size={14} color={GREEN_ACCENT} />
                </View>
                <Text style={s.peekTitle} numberOfLines={1}>
                  {post.title ?? "Recipe"}
                </Text>
                <TouchableOpacity onPress={closePeek} style={s.peekCloseBtn} activeOpacity={0.7}>
                  <BlurView intensity={16} tint="dark" style={s.peekCloseBlur}>
                    <Ionicons name="close" size={14} color="rgba(255,255,255,0.7)" />
                  </BlurView>
                </TouchableOpacity>
              </View>

              {/* Content */}
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[s.peekScroll, { paddingBottom: insets.bottom + 32 }]}
              >
                {/* Ingredients */}
                {(post.ingredients?.length ?? 0) > 0 && (
                  <View style={s.peekSection}>
                    <Text style={s.peekSectionLabel}>Ingredients</Text>
                    {post.ingredients!.map((ing, i) => (
                      <View key={i} style={s.ingRow}>
                        <View style={s.ingDot} />
                        <Text style={s.ingName}>{ing.name}</Text>
                        <Text style={s.ingAmt}>{ing.amount}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {/* Steps */}
                {recipeSteps.length > 0 && (
                  <View style={s.peekSection}>
                    <Text style={s.peekSectionLabel}>Steps</Text>
                    {recipeSteps.map((step, i) => (
                      <View key={i} style={s.stepRow}>
                        <View style={s.stepBadge}>
                          <Text style={s.stepNum}>{i + 1}</Text>
                        </View>
                        <Text style={s.stepText}>{step}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            </BlurView>
          </Animated.View>
        )}

      </View>
    </Modal>
  );
};

// ─── Styles ──────────────────────────────────────────────────────────────────
const s = StyleSheet.create({

  // Root
  root: { flex: 1, backgroundColor: BG },

  // Media
  media: { position: "absolute", width: W, height: H, top: 0, left: 0 },

  // ── Video controls ─────────────────────────────────────────────────────────
  playWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  playCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.2)",
  },
  progressRow: {
    position: "absolute",
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
  },
  timeText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11,
    fontWeight: "500",
    minWidth: 36,
    textAlign: "center",
  },
  trackWrap: {
    flex: 1,
    height: 18,
    justifyContent: "center",
    marginHorizontal: 8,
  },
  trackBg: {
    position: "absolute",
    left: 0, right: 0,
    height: 3,
    backgroundColor: "rgba(255,255,255,0.22)",
    borderRadius: 2,
  },
  trackFill: {
    position: "absolute",
    left: 0,
    height: 3,
    backgroundColor: "white",
    borderRadius: 2,
  },
  trackThumb: {
    position: "absolute",
    top: 3,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "white",
    marginLeft: -6,
    shadowColor: "white",
    shadowOpacity: 0.6,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },

  // ── Gradients ──────────────────────────────────────────────────────────────
  topGrad: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    height: 160,
  },
  bottomGrad: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    height: 240,
  },

  // ── Header row ─────────────────────────────────────────────────────────────
  headerRow: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
  },
  backHit: { padding: 2 },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 12,
    flex: 1,
  },
  avatarWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.12)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.2)",
  },
  avatarImg: { width: "100%", height: "100%" },
  authorName: {
    color: "white",
    fontSize: 13,
    fontWeight: "600",
    maxWidth: W * 0.45,
  },
  recipeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginTop: 2,
  },
  recipeBadgeText: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 0.3,
  },

  // ── Recipe peek trigger ────────────────────────────────────────────────────
  peekTrigger: {
    position: "absolute",
    right: 0,
  },
  peekTriggerBlur: {
    paddingVertical: 14,
    paddingLeft: 11,
    paddingRight: 9,
    borderTopLeftRadius: 22,
    borderBottomLeftRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    gap: 6,
    borderLeftWidth: 1,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  peekTriggerLabel: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 0.3,
    textAlign: "center",
    lineHeight: 13,
  },

  // ── Post title overlay ─────────────────────────────────────────────────────
  titleWrap: {
    position: "absolute",
    left: 24,
    right: 80,
  },
  titleText: {
    color: "white",
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  tagText: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 10,
    fontWeight: "500",
  },

  // ── Engagement pill ────────────────────────────────────────────────────────
  pillWrap: {
    position: "absolute",
    left: 40,
    right: 40,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    borderRadius: 40,
    overflow: "hidden",
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  pillBtn: {
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  pillCount: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 10,
    fontWeight: "500",
    marginTop: 3,
  },
  likedCount: { color: "#f87171" },
  pillDivider: {
    width: 1,
    height: 20,
    backgroundColor: "rgba(255,255,255,0.08)",
  },

  // ── Recipe peek panel ──────────────────────────────────────────────────────
  peekPanel: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    height: RECIPE_PANEL,
    overflow: "hidden",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  peekBlur: {
    flex: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  peekAccentLine: {
    height: 1,
    marginHorizontal: 40,
    marginTop: 12,
    borderRadius: 1,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  peekDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 14,
  },
  peekHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 22,
    marginBottom: 16,
  },
  peekIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(74,222,128,0.14)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  peekTitle: {
    flex: 1,
    color: "white",
    fontSize: 15,
    fontWeight: "700",
  },
  peekCloseBtn: { marginLeft: 8 },
  peekCloseBlur: {
    width: 28,
    height: 28,
    borderRadius: 14,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  peekScroll: { paddingHorizontal: 22 },
  peekSection: { marginBottom: 20 },
  peekSectionLabel: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: 12,
  },

  // Ingredients
  ingRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  ingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: GREEN_ACCENT,
    marginRight: 12,
    flexShrink: 0,
  },
  ingName: {
    flex: 1,
    color: "rgba(255,255,255,0.88)",
    fontSize: 14,
    lineHeight: 19,
  },
  ingAmt: {
    color: "rgba(255,255,255,0.42)",
    fontSize: 13,
    marginLeft: 8,
  },

  // Steps
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: GREEN_DARK,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
    marginTop: 1,
    flexShrink: 0,
  },
  stepNum: { color: "white", fontSize: 11, fontWeight: "700" },
  stepText: {
    flex: 1,
    color: "rgba(255,255,255,0.82)",
    fontSize: 14,
    lineHeight: 21,
  },
});

export default MediaViewerModal;
