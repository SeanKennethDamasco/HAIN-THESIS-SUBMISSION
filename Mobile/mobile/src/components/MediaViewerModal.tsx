import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  TouchableOpacity,
  Modal,
  StatusBar,
  StyleSheet,
  Dimensions,
  ScrollView,
  Pressable,
  TextInput,
  Keyboard,
  Platform,
  ActivityIndicator,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import KeyboardAvoidingView from "./KeyboardAvoidingView";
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
import { FeedPost, PostComment, feedApi } from "../api/feedApi";
import { useMediaViewerStore } from "../store/mediaViewerStore";
import { rootNavigationRef } from "../navigation/RootNavigator";

import { useFormatAmount } from "../utils/formatAmount";
/**
 * On Android a VideoView inside a React Native <Modal> (separate dialog
 * window) plays audio without a picture, and an overlay can't reliably sit
 * above react-native-screens' native views. So on Android the viewer opens
 * as its own full-screen route ("MediaViewer" in the root stack) and this
 * container is just a full-size view; the route handles the back button.
 * iOS keeps the Modal.
 */
const ViewerContainer: React.FC<{ onRequestClose: () => void; children: React.ReactNode }> = ({
  onRequestClose,
  children,
}) => {
  if (Platform.OS === "android") {
    return <View style={{ flex: 1, backgroundColor: "#ffffff" }}>{children}</View>;
  }

  return (
    <Modal
      visible
      animationType="fade"
      onRequestClose={onRequestClose}
      statusBarTranslucent
      hardwareAccelerated
    >
      {children}
    </Modal>
  );
};

// ─── Constants ───────────────────────────────────────────────────────────────
const { width: W, height: H } = Dimensions.get("window");
const GREEN_DARK    = "#194132";
const GREEN_ACCENT  = "#4ade80";
const BG            = "#ffffff";
const INK           = "#111827"; // primary text/icon color on the light background
const RECIPE_PANEL   = Math.round(H * 0.56);
const COMMENT_PANEL  = Math.round(H * 0.65);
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
const MediaViewerContent: React.FC<Props> = ({
  visible, post, onDismiss, onLike, onComment, onBookmark, onShare,
}) => {
  const fmtAmount = useFormatAmount();
  const insets = useSafeAreaInsets();

  // ── Video player ─────────────────────────────────────────────────────────
  const [isMuted, setIsMuted] = useState(false);
  const player = useVideoPlayer(null, (p) => {
    p.loop = false; p.muted = false;
  });
  // Drives the loading spinner / error + Retry overlay on the video.
  const [videoStatus, setVideoStatus] = useState<"idle" | "loading" | "readyToPlay" | "error">("idle");
  const [videoError, setVideoError] = useState<string | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  // The player above is created once (before any post is selected, its
  // source is empty). Rather than rely on useVideoPlayer silently swapping
  // the whole player when `post.video` changes — which on Android could
  // race with the view's surface setup and leave it stuck showing nothing —
  // explicitly (re)load the current post's video into the existing player
  // whenever it changes.
  useEffect(() => {
    const sub = player.addListener("statusChange", (payload: any) => {
      console.log("[MediaViewerModal] player statusChange:", payload?.status, payload?.error?.message ?? "");
      setVideoStatus(payload?.status ?? "idle");
      setVideoError(payload?.status === "error" ? payload?.error?.message ?? "Unknown error" : null);
    });
    return () => sub.remove();
  }, [player]);

  const loadVideo = useCallback((uri: string) => {
    setVideoStatus("loading");
    setVideoError(null);
    player.replaceAsync(uri)
      .then(() => {
        // Start playing as soon as it's loaded, if the viewer is still open.
        if (visibleRef.current) player.play();
      })
      .catch((e) => {
        console.log("[MediaViewerModal] replaceAsync FAILED:", uri, e?.message ?? e);
        setVideoStatus("error");
        setVideoError(e?.message ?? String(e));
      });
  }, [player]);

  const lastLoadedVideoRef = useRef<string | null>(null);
  useEffect(() => {
    const uri = post?.video || null;
    if (uri === lastLoadedVideoRef.current) return;
    lastLoadedVideoRef.current = uri;
    if (uri) {
      loadVideo(uri);
    } else {
      setVideoStatus("idle");
      player.replaceAsync(null).catch(() => {});
    }
  }, [post?.video, player, loadVideo]);

  // Reopening the same video: start again from the top.
  useEffect(() => {
    if (visible && post?.video && lastLoadedVideoRef.current === post.video && videoStatus === "readyToPlay") {
      try { player.currentTime = 0; player.play(); } catch {}
    }
  }, [visible]); // eslint-disable-line
  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    player.muted = next;
  };
  const [isPlaying,   setIsPlaying]   = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration,    setDuration]    = useState(0);
  const pollRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Recipe peek ──────────────────────────────────────────────────────────
  const [peekOpen, setPeekOpen] = useState(false);

  // ── Comments panel ────────────────────────────────────────────────────────
  const [commentOpen,       setCommentOpen]       = useState(false);
  const [comments,          setComments]          = useState<PostComment[]>([]);
  const [commentLoading,    setCommentLoading]    = useState(false);
  const [commentText,       setCommentText]       = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  // replies: keyed by comment id
  const [expandedReplies,   setExpandedReplies]   = useState<Record<string, PostComment[]>>({});
  const [loadingReplies,    setLoadingReplies]    = useState<Record<string, boolean>>({});

  // ── Reanimated values ────────────────────────────────────────────────────
  const heartScale         = useSharedValue(1);
  const peekY              = useSharedValue(RECIPE_PANEL);
  const commentY           = useSharedValue(COMMENT_PANEL);
  const commentPanelBottom = useSharedValue(0);
  const ctrlOpacity   = useSharedValue(1);
  const pillSlide     = useSharedValue(48);
  const pillFade      = useSharedValue(0);
  const triggerFade   = useSharedValue(0);
  const headerFade    = useSharedValue(0);

  const heartStyle   = useAnimatedStyle(() => ({ transform: [{ scale: heartScale.value }] }));
  const peekStyle    = useAnimatedStyle(() => ({ transform: [{ translateY: peekY.value }] }));
  const commentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: commentY.value }],
    bottom: commentPanelBottom.value,
  }));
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

  // ── Comments panel ────────────────────────────────────────────────────────
  const openComment = useCallback(async () => {
    setCommentOpen(true);
    commentY.value = withSpring(0, { damping: 18, stiffness: 160 });
    if (!post) return;
    setCommentLoading(true);
    try {
      const data = await feedApi.getComments(post.id);
      setComments(data);
    } catch {}
    setCommentLoading(false);
  }, [commentY, post]);

  const closeComment = useCallback(() => {
    commentY.value = withTiming(COMMENT_PANEL, { duration: 280 });
    setTimeout(() => { setCommentOpen(false); setCommentText(""); setExpandedReplies({}); setLoadingReplies({}); }, 300);
  }, [commentY]);

  // ── Keyboard listeners for comment panel ─────────────────────────────────
  useEffect(() => {
    if (!commentOpen) return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (e) => {
      commentPanelBottom.value = withTiming(e.endCoordinates.height, { duration: 250 });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      commentPanelBottom.value = withTiming(0, { duration: 250 });
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, [commentOpen]); // eslint-disable-line

  const submitComment = useCallback(async () => {
    if (!post || !commentText.trim() || commentSubmitting) return;
    setCommentSubmitting(true);
    try {
      const res = await feedApi.addComment(post.id, commentText.trim());
      setComments((prev) => [res.comment, ...prev]);
      setCommentText("");
    } catch {}
    setCommentSubmitting(false);
  }, [post, commentText, commentSubmitting]);

  const toggleReplies = useCallback(async (comment: PostComment) => {
    const cid = comment.id;
    if (expandedReplies[cid]) {
      setExpandedReplies((prev) => { const next = { ...prev }; delete next[cid]; return next; });
      return;
    }
    if (!post) return;
    setLoadingReplies((prev) => ({ ...prev, [cid]: true }));
    try {
      const replies = await feedApi.getReplies(post.id, cid);
      setExpandedReplies((prev) => ({ ...prev, [cid]: replies }));
    } catch {}
    setLoadingReplies((prev) => ({ ...prev, [cid]: false }));
  }, [expandedReplies, post]);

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
      setCommentOpen(false);
      commentY.value = COMMENT_PANEL;
      commentPanelBottom.value = 0;
      setComments([]);
      setCommentText("");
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
  // Flat, flush-to-bottom engagement bar (no floating pill) — this is the
  // distance from the screen's bottom edge to the bar's top edge, used to
  // stack the video progress row / post title above it without overlap.
  // Extra breathing room above the device's home indicator / gesture area,
  // and above any 3-button Android nav bar (insets.bottom already accounts
  // for that bar's height — we just add more margin on top of it).
  const barBottomPad  = insets.bottom + 28;
  const barTopOffset  = barBottomPad + 12 /* paddingTop */ + 24 /* icon size */;

  return (
    <ViewerContainer onRequestClose={onDismiss}>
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
              style={StyleSheet.absoluteFill}
              nativeControls={false}
              contentFit="contain"
              allowsFullscreen={false}
              allowsPictureInPicture={false}
              // Android's default SurfaceView often renders black inside a
              // React Native <Modal>; TextureView composes correctly there.
              surfaceType="textureView"
            />
            <Pressable style={StyleSheet.absoluteFill} onPress={revealControls} />

            {videoStatus === "loading" && (
              <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]} pointerEvents="none">
                <ActivityIndicator size="large" color={INK} />
              </View>
            )}

            {videoStatus === "error" && (
              <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", paddingHorizontal: 32, zIndex: 5 }]}>
                <Ionicons name="alert-circle-outline" size={36} color={INK} />
                <Text style={{ marginTop: 8, fontSize: 15, fontWeight: "700", color: INK, textAlign: "center" }}>
                  Couldn't play this video
                </Text>
                <Text style={{ marginTop: 4, fontSize: 12, color: "#6b7280", textAlign: "center" }} numberOfLines={3}>
                  {videoError ?? "Check your connection and try again."}
                </Text>
                <TouchableOpacity
                  onPress={() => post.video && loadVideo(post.video)}
                  activeOpacity={0.85}
                  style={{ marginTop: 14, backgroundColor: "#194132", borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10 }}
                >
                  <Text style={{ color: "#fff", fontWeight: "700" }}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Fading video controls */}
            <Animated.View style={[StyleSheet.absoluteFill, ctrlStyle]} pointerEvents="box-none">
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

              {/* Mute / Unmute */}
              <TouchableOpacity
                onPress={toggleMute}
                activeOpacity={0.8}
                style={{ position: "absolute", bottom: 90, right: 20 }}
              >
                <BlurView intensity={26} tint="dark" style={{ width: 40, height: 40, borderRadius: 20, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name={isMuted ? "volume-mute" : "volume-high"} size={18} color="white" />
                </BlurView>
              </TouchableOpacity>

              {/* Progress row */}
              <View style={[s.progressRow, { bottom: barTopOffset + 50 }]}>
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
            <BlurView intensity={22} tint="light" style={s.backCircle}>
              <Ionicons name="arrow-back" size={18} color={INK} />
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
                  <Ionicons name="restaurant-outline" size={9} color="rgba(17,24,39,0.6)" />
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
              <BlurView intensity={28} tint="light" style={s.peekTriggerBlur}>
                <Ionicons
                  name={peekOpen ? "chevron-down" : "list-outline"}
                  size={18}
                  color={INK}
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
            style={[s.titleWrap, { bottom: barTopOffset + 12 }, headerStyle]}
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

        {/* ══ ENGAGEMENT BAR — flat, flush to the bottom edge (no floating pill) ══ */}
        <Animated.View style={[s.pillWrap, { paddingBottom: barBottomPad }, pillStyle]}>
          <View style={s.pill}>

            {/* ── Heart ── */}
            <TouchableOpacity style={s.pillBtn} onPress={handleLike} activeOpacity={0.7}>
              <Animated.View style={heartStyle}>
                <Ionicons
                  name={post.isLiked ? "heart" : "heart-outline"}
                  size={24}
                  color={post.isLiked ? "#f87171" : INK}
                />
              </Animated.View>
              <Text style={[s.pillCount, post.isLiked && s.likedCount]}>
                {fmtCount(post.likesCount)}
              </Text>
            </TouchableOpacity>

            {/* ── Comment ── */}
            <TouchableOpacity style={s.pillBtn} onPress={openComment} activeOpacity={0.7}>
              <Ionicons name="chatbubble-outline" size={24} color={INK} />
              <Text style={s.pillCount}>{fmtCount(post.commentsCount)}</Text>
            </TouchableOpacity>

            <View style={{ flex: 1 }} />

            {/* ── Bookmark ── */}
            <TouchableOpacity style={s.pillBtnIconOnly} onPress={onBookmark} activeOpacity={0.7}>
              <Ionicons
                name={post.isBookmarked ? "bookmark" : "bookmark-outline"}
                size={24}
                color={INK}
              />
            </TouchableOpacity>

            {/* ── Share ── */}
            <TouchableOpacity style={s.pillBtnIconOnlyLast} onPress={onShare} activeOpacity={0.7}>
              <Ionicons name="share-outline" size={24} color={INK} />
            </TouchableOpacity>

          </View>
        </Animated.View>

        {/* ══ COMMENTS PANEL ═══════════════════════════════════════════════ */}
        <Animated.View
          style={[s.commentPanel, commentStyle]}
          pointerEvents={commentOpen ? "auto" : "none"}
        >
          {/* Lifts the comment box above the keyboard */}
          <KeyboardAvoidingView style={s.commentBlur}>
            <View style={s.peekAccentLine} />
            <View style={s.peekDragHandle} />

            {/* Header */}
            <View style={s.peekHeader}>
              <View style={[s.peekIconBadge, { backgroundColor: "rgba(96,165,250,0.16)" }]}>
                <Ionicons name="chatbubble-outline" size={14} color="#60a5fa" />
              </View>
              <Text style={s.peekTitle}>
                Comments {comments.length > 0 ? `(${fmtCount(comments.length)})` : ""}
              </Text>
              <TouchableOpacity onPress={closeComment} style={s.peekCloseBtn} activeOpacity={0.7}>
                <BlurView intensity={16} tint="light" style={s.peekCloseBlur}>
                  <Ionicons name="close" size={14} color="rgba(17,24,39,0.6)" />
                </BlurView>
              </TouchableOpacity>
            </View>

            {/* Comment list */}
            <View style={{ flex: 1 }}>
              {commentLoading ? (
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                  <ActivityIndicator color="#60a5fa" />
                </View>
              ) : (
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={[s.peekScroll, { paddingBottom: 12 }]}
                >
                  {comments.length === 0 ? (
                    <View style={{ alignItems: "center", paddingVertical: 32 }}>
                      <Ionicons name="chatbubble-outline" size={40} color="rgba(17,24,39,0.15)" />
                      <Text style={{ color: "rgba(17,24,39,0.35)", fontSize: 13, marginTop: 10 }}>
                        No comments yet. Be the first!
                      </Text>
                    </View>
                  ) : (
                    comments.map((c) => (
                      <View key={c.id}>
                        <View style={s.commentRow}>
                          <View style={s.commentAvatar}>
                            {c.user.avatar
                              ? <Image source={{ uri: c.user.avatar }} style={{ width: "100%", height: "100%", borderRadius: 16 }} />
                              : <Ionicons name="person" size={12} color="#9ca3af" />
                            }
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.commentAuthor}>{c.user.name}</Text>
                            {!!c.content && <Text style={s.commentContent}>{c.content}</Text>}
                            {c.mediaUrl && c.mediaType === "image" && (
                              <Image
                                source={{ uri: c.mediaUrl }}
                                style={{ width: 160, height: 120, borderRadius: 8, marginTop: 4 }}
                                resizeMode="cover"
                              />
                            )}
                            {c.repliesCount > 0 && (
                              <TouchableOpacity
                                onPress={() => toggleReplies(c)}
                                style={{ flexDirection: "row", alignItems: "center", marginTop: 4 }}
                                activeOpacity={0.7}
                              >
                                {loadingReplies[c.id]
                                  ? <ActivityIndicator size="small" color="#60a5fa" />
                                  : <Text style={{ color: "#60a5fa", fontSize: 12 }}>
                                      {expandedReplies[c.id] ? "Hide replies" : `View ${c.repliesCount} ${c.repliesCount === 1 ? "reply" : "replies"}`}
                                    </Text>
                                }
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                        {/* Inline replies */}
                        {expandedReplies[c.id]?.map((r) => (
                          <View key={r.id} style={[s.commentRow, { marginLeft: 36, marginTop: 4 }]}>
                            <View style={[s.commentAvatar, { width: 24, height: 24 }]}>
                              {r.user.avatar
                                ? <Image source={{ uri: r.user.avatar }} style={{ width: "100%", height: "100%", borderRadius: 12 }} />
                                : <Ionicons name="person" size={10} color="#9ca3af" />
                              }
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={s.commentAuthor}>{r.user.name}</Text>
                              {!!r.content && <Text style={s.commentContent}>{r.content}</Text>}
                              {r.mediaUrl && r.mediaType === "image" && (
                                <Image
                                  source={{ uri: r.mediaUrl }}
                                  style={{ width: 140, height: 100, borderRadius: 8, marginTop: 4 }}
                                  resizeMode="cover"
                                />
                              )}
                            </View>
                          </View>
                        ))}
                      </View>
                    ))
                  )}
                </ScrollView>
              )}

              {/* Input row */}
              <View style={[s.commentInputRow, { paddingBottom: insets.bottom + 12 }]}>
                <TextInput
                  style={s.commentInput}
                  placeholder="Add a comment..."
                  placeholderTextColor="rgba(17,24,39,0.35)"
                  value={commentText}
                  onChangeText={setCommentText}
                  multiline
                  maxLength={500}
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!commentText.trim() || commentSubmitting}
                  style={[s.commentSendBtn, { opacity: commentText.trim() && !commentSubmitting ? 1 : 0.4 }]}
                >
                  {commentSubmitting
                    ? <ActivityIndicator size="small" color="white" />
                    : <Ionicons name="send" size={16} color="white" />
                  }
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Animated.View>

        {/* ══ RECIPE PEEK PANEL ════════════════════════════════════════════ */}
        {isRecipePost && (
          <Animated.View
            style={[s.peekPanel, peekStyle]}
            pointerEvents={peekOpen ? "auto" : "none"}
          >
            <BlurView intensity={90} tint="light" style={s.peekBlur}>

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
                  <BlurView intensity={16} tint="light" style={s.peekCloseBlur}>
                    <Ionicons name="close" size={14} color="rgba(17,24,39,0.6)" />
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
                        <Text style={s.ingAmt}>{fmtAmount(ing.amount)}</Text>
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
    </ViewerContainer>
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
    ...StyleSheet.absoluteFill,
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
    backgroundColor: "rgba(17,24,39,0.06)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 9,
    borderWidth: 1.5,
    borderColor: "rgba(17,24,39,0.15)",
  },
  avatarImg: { width: "100%", height: "100%" },
  authorName: {
    color: INK,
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
    color: "rgba(17,24,39,0.6)",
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
    borderColor: "rgba(17,24,39,0.12)",
  },
  peekTriggerLabel: {
    color: "rgba(17,24,39,0.75)",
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
    color: INK,
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
    textShadowColor: "rgba(255,255,255,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: "rgba(17,24,39,0.06)",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(17,24,39,0.15)",
  },
  tagText: {
    color: "rgba(17,24,39,0.75)",
    fontSize: 10,
    fontWeight: "500",
  },

  // ── Engagement pill ────────────────────────────────────────────────────────
  pillWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: BG,
    paddingTop: 12,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(17,24,39,0.08)",
  },
  pillBtn: {
    flexDirection: "row",
    alignItems: "center",
    marginRight: 24,
    paddingVertical: 4,
  },
  pillBtnIconOnly: {
    marginRight: 20,
    paddingVertical: 4,
  },
  pillBtnIconOnlyLast: {
    paddingVertical: 4,
  },
  pillCount: {
    color: "rgba(17,24,39,0.7)",
    fontSize: 14,
    fontWeight: "500",
    marginLeft: 6,
  },
  likedCount: { color: "#f87171" },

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
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  peekAccentLine: {
    height: 1,
    marginHorizontal: 40,
    marginTop: 12,
    borderRadius: 1,
    backgroundColor: "rgba(17,24,39,0.1)",
  },
  peekDragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(17,24,39,0.15)",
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
    color: INK,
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
    color: "rgba(17,24,39,0.5)",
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
    color: "rgba(17,24,39,0.88)",
    fontSize: 14,
    lineHeight: 19,
  },
  ingAmt: {
    color: "rgba(17,24,39,0.45)",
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
    color: "rgba(17,24,39,0.82)",
    fontSize: 14,
    lineHeight: 21,
  },

  // ── Comments panel ─────────────────────────────────────────────────────────
  commentPanel: {
    position: "absolute",
    bottom: 0, left: 0, right: 0,
    height: COMMENT_PANEL,
    overflow: "hidden",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  commentBlur: {
    flex: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
    backgroundColor: BG,
  },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 16,
    gap: 10,
  },
  commentAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(17,24,39,0.06)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    overflow: "hidden",
  },
  commentAuthor: {
    color: "rgba(17,24,39,0.85)",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 3,
  },
  commentContent: {
    color: "rgba(17,24,39,0.72)",
    fontSize: 14,
    lineHeight: 20,
  },
  commentInputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(17,24,39,0.08)",
    gap: 10,
  },
  commentInput: {
    flex: 1,
    backgroundColor: "rgba(17,24,39,0.05)",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: INK,
    fontSize: 14,
    maxHeight: 80,
    borderWidth: 1,
    borderColor: "rgba(17,24,39,0.12)",
  },
  commentSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#60a5fa",
    alignItems: "center",
    justifyContent: "center",
  },
});

const isMediaViewerRouteActive = () =>
  rootNavigationRef.isReady() && rootNavigationRef.getCurrentRoute()?.name === "MediaViewer";

/**
 * What screens render. On iOS it's the viewer itself. On Android it opens
 * the "MediaViewer" route (see MediaViewerScreen) with its props and renders
 * nothing in place — see ViewerContainer for why.
 */
const MediaViewerModal: React.FC<Props> = (props) => {
  const ownerRef = useRef<symbol>(Symbol("media-viewer"));
  const openedRef = useRef(false);

  // Runs every render: keeps the route's props fresh (likes, bookmarks,
  // callbacks) while open, and opens/closes the route as `visible` changes.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const owner = ownerRef.current;
    const store = useMediaViewerStore.getState();
    if (props.visible && props.post) {
      store.show(owner, props);
      if (!openedRef.current && rootNavigationRef.isReady()) {
        openedRef.current = true;
        rootNavigationRef.navigate("MediaViewer" as never);
      }
    } else if (openedRef.current) {
      openedRef.current = false;
      // Closed from inside the viewer (back arrow, comment, share): pop the
      // route. If the user already popped it (hardware back), it's gone.
      if (store.owner === owner && isMediaViewerRouteActive()) rootNavigationRef.goBack();
      store.release(owner);
    }
  });
  useEffect(() => {
    const owner = ownerRef.current;
    return () => {
      if (useMediaViewerStore.getState().owner === owner && isMediaViewerRouteActive()) {
        rootNavigationRef.goBack();
      }
      useMediaViewerStore.getState().release(owner);
    };
  }, []);

  if (Platform.OS === "android") return null;
  return <MediaViewerContent {...props} />;
};

/**
 * Android: the "MediaViewer" route. Renders the viewer that a screen's
 * <MediaViewerModal> opened; leaving the route (hardware back / gesture)
 * tells that screen the viewer was dismissed.
 */
export const MediaViewerScreen: React.FC = () => {
  const props = useMediaViewerStore((s) => s.props) as Props | null;

  useEffect(() => {
    return () => {
      // Route popped while the owning screen still thinks it's open.
      useMediaViewerStore.getState().props?.onDismiss?.();
    };
  }, []);

  if (!props) return <View style={{ flex: 1, backgroundColor: "#ffffff" }} />;
  return <MediaViewerContent {...props} visible />;
};

export default MediaViewerModal;
