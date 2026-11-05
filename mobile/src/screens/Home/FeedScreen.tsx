import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ScrollView,
  TextInput,
  Modal,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
  Keyboard,
  Dimensions,
  AppState,
  Animated,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useNavigation, useFocusEffect, useIsFocused } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNotificationToast } from "../../context/NotificationToastContext";
import { useFeedStore } from "../../store/feedStore";
import { useAuthStore } from "../../store/authStore";
import { useFabStore } from "../../store/fabStore";
import { useFeedRefreshStore } from "../../store/feedRefreshStore";
import { useUIStore } from "../../store/uiStore";
import {
  FeedPost,
  PostComment,
  ReportReason,
  SearchResults,
  OfficialRecipe,
  feedApi,
} from "../../api/feedApi";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../../api/uploadApi";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";
import CommentModal from "../../components/CommentModal";
import UserBadge from "../../components/UserBadge";
import FeedAdCard from "../../components/FeedAdCard";
import { planLimits } from "../../constants/planLimits";
import { useNotificationPolling } from "../../hooks/useNotificationPolling";
import {
  POST_REPORT_REASONS,
  USER_REPORT_REASONS,
} from "../../constants/reportReasons";
import { formatTimeAgo } from "../../utils/date";
import { useTheme } from "../../hooks/useTheme";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetSlide, SheetPage } from "../../components/SheetModal";
import { useFormatAmount } from "../../utils/formatAmount";
import AmountInput from "../../components/AmountInput";
import { SkeletonList, SkeletonPosts } from "../../components/Skeleton";
import { useAppLoading } from "../../components/AppLoadingHost";
import InoMascot, { InoMascotHandle } from "../../components/mascot/InoMascot";
import InoStroller, { InoStrollerHandle, measureWindow } from "../../components/mascot/InoStroller";
import SafeBoundary from "../../components/SafeBoundary";
import { INO_FEATURES } from "../../config/inoFeatures";
import type { HostInstance } from "react-native";
import { userStorageKey } from "../../utils/userStorageKey";

// Freemium sees one ad card after every N posts (Basic and Pro are ad-free).
const ADS_EVERY_N_POSTS = 5;

// ── What Ino says on the Feed ────────────────────────────────────────────
const INO_LIKE_LINES = ["Ooh, looks tasty!", "Yum! Great pick!", "Sarap!", "I'd eat that!"];
const INO_POST_LINES = ["Your post is live!", "Posted! Ang galing!", "Nice one, chef!"];
const INO_RETURN_LINES = ["Welcome back!", "Hi again!", "Missed you!"];
const INO_POST_VISIT_LINES = ["Ooh, what's this?", "Looks delicious!", "Hi! Nice post!", "Mukhang masarap!"];
const INO_RECIPE_VISIT_LINES = ["A recipe! Let me peek!", "Ooh, steps! I'll learn this.", "Saving this one in my brain!"];
const pickLine = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)];
function greetingForNow() {
  const h = new Date().getHours();
  if (h < 11) return "Magandang umaga! What's for breakfast?";
  if (h < 14) return "Lunch time! Kain tayo!";
  if (h < 18) return "Merienda time? Let's look!";
  return "Good evening! What's for dinner?";
}

const FeedScreen = () => {
  const fmtAmount = useFormatAmount();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const {
    posts,
    isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    fetchFeed,
    pollFeed,
    refreshFeed,
    loadMorePosts,
    fetchSuggestedUsers,
    toggleLike,
    toggleBookmark,
    toggleFollow,
    postJustSubmitted,
    clearPostSubmittedBanner,
  } = useFeedStore();

  // Refreshing (pull-to-refresh, after posting, re-tapping Feed): little
  // feed posts slide past, centred over a dimmed, blurred screen like the
  // other loaders (drawn at the app root by AppLoadingHost).
  const isFeedFocused = useIsFocused();
  useAppLoading("feedRefresh", isRefreshing && isFeedFocused);

  // ── Ino, the live mascot in the header ──────────────────────────────
  // Reacts to the feed: greets on open / return, celebrates a new post,
  // gets excited when you like something, watches while you scroll.
  const inoRef = useRef<InoMascotHandle>(null);
  const { width: screenW } = useWindowDimensions();
  const inoSize = screenW < 360 ? 46 : 58;
  const feedVisits = useRef(0);
  const likeWithIno = useCallback(
    (id: string) => {
      const wasLiked = useFeedStore.getState().posts.find((p) => p.id === id)?.isLiked;
      if (!wasLiked) {
        // Sometimes Ino walks over to the post you liked; otherwise it cheers from the header.
        const walked = INO_FEATURES.strollInFeed && Math.random() < 0.5 && strollToPostRef.current(id, "excited", pickLine(INO_LIKE_LINES));
        if (!walked) inoRef.current?.play("excited", pickLine(INO_LIKE_LINES));
      }
      return toggleLike(id);
    },
    [toggleLike],
  );
  const scrollSettle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inoScrollStart = useCallback(() => {
    if (scrollSettle.current) clearTimeout(scrollSettle.current);
    isScrollingRef.current = true;
    strollerRef.current?.cancel(); // the post it was visiting is moving away
    inoRef.current?.setScrolling(true);
  }, []);
  const inoScrollEnd = useCallback(() => {
    if (scrollSettle.current) clearTimeout(scrollSettle.current);
    // Wait a beat: a fling keeps going after the finger lifts.
    scrollSettle.current = setTimeout(() => {
      isScrollingRef.current = false;
      inoRef.current?.setScrolling(false);
    }, 450);
  }, []);
  useEffect(() => () => {
    if (scrollSettle.current) clearTimeout(scrollSettle.current);
  }, []);

  // ── Ino strolls (INO_FEATURES.strollInFeed) ───────────────────────────
  // Now and then Ino hops out of the header, visits a post on screen and
  // hops back. Any scroll / leaving the Feed / refresh cancels it instantly.
  const strollerRef = useRef<InoStrollerHandle>(null);
  const inoHomeRef = useRef<HostInstance>(null);
  const headerInoOpacity = useState(() => new Animated.Value(1))[0];
  const rowRefs = useRef(new Map<string, HostInstance>());
  const rowRefCallbacks = useRef(new Map<string, (node: HostInstance | null) => void>());
  const visibleIds = useRef<string[]>([]);
  const isScrollingRef = useRef(false);
  // One stable ref callback per post id (no new functions each render).
  const setRowRef = (id: string) => {
    let cb = rowRefCallbacks.current.get(id);
    if (!cb) {
      cb = (node: HostInstance | null) => {
        if (node) rowRefs.current.set(id, node);
        else rowRefs.current.delete(id);
      };
      rowRefCallbacks.current.set(id, cb);
    }
    return cb;
  };
  const getInoHome = useCallback(() => measureWindow(inoHomeRef.current), []);
  const onStrollStart = useCallback(() => {
    inoRef.current?.play("idle"); // wake the home Ino if it dozed off
    headerInoOpacity.setValue(0);
  }, [headerInoOpacity]);
  const onStrollEnd = useCallback(() => {
    Animated.timing(headerInoOpacity, { toValue: 1, duration: 140, useNativeDriver: true }).start();
  }, [headerInoOpacity]);
  /** Walk Ino to a post that's on screen. Returns false if it can't go now. */
  // Only reads refs + store getters, so it never needs re-creating.
  const strollToPost = useCallback((id: string, mood?: "happy" | "excited", message?: string): boolean => {
    const stroller = strollerRef.current;
    const row = rowRefs.current.get(id);
    if (!INO_FEATURES.strollInFeed || !stroller || !row || stroller.isBusy() || isScrollingRef.current) return false;
    const post = useFeedStore.getState().posts.find((p) => p.id === id);
    const isRecipe = post?.postType === "recipe" || !!(post?.ingredients?.length || post?.instructions?.length);
    measureWindow(row).then((box) => {
      if (!box || isScrollingRef.current) return;
      // Only cards whose top edge is comfortably on screen (below the header, above the tab bar).
      const winH = Dimensions.get("window").height;
      if (box.y < 170 || box.y > winH - 260) return;
      stroller
        .visit({
          x: box.x,
          y: box.y,
          width: box.width,
          mood: mood ?? (isRecipe ? "excited" : "happy"),
          message: message ?? pickLine(isRecipe ? INO_RECIPE_VISIT_LINES : INO_POST_VISIT_LINES),
        })
        .catch(() => {});
    });
    return true;
  }, []);
  const strollToPostRef = useRef(strollToPost);
  // Idle strolls while the Feed is open: first after ~20s, then every ~1–1.5 min.
  useEffect(() => {
    if (!INO_FEATURES.strollInFeed || !isFeedFocused) {
      strollerRef.current?.cancel();
      return;
    }
    let t: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      t = setTimeout(() => {
        if (!isScrollingRef.current && AppState.currentState === "active") {
          const ids = visibleIds.current.filter((pid) => rowRefs.current.has(pid));
          if (ids.length) strollToPostRef.current(ids[Math.floor(Math.random() * ids.length)]);
        }
        schedule(60000 + Math.random() * 30000);
      }, ms);
    };
    schedule(18000 + Math.random() * 10000);
    return () => clearTimeout(t);
  }, [isFeedFocused]);

  const { user: currentUser, loadUser } = useAuthStore();
  const fabTrigger = useFabStore((state) => state.trigger);
  const fabActiveTab = useFabStore((state) => state.activeTab);
  const feedRefreshTrigger = useFeedRefreshStore((state) => state.trigger);
  const feedListRef = useRef<FlatList<FeedPost>>(null);
  const { showToast } = useUIStore();

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [searchData, setSearchData] = useState<SearchResults | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [hasSubmittedSearch, setHasSubmittedSearch] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Comments modal state
  const [showComments, setShowComments] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);

  const navigation =
    useNavigation<NativeStackNavigationProp<FeedStackParamList>>();

  // Notifications state
  const [unreadCount, setUnreadCount] = useState(0);
  const { showPostSubmittedToast, setToastEnabled } = useNotificationToast();

  // Fetch feed once on initial mount only
  useEffect(() => {
    loadData();
  }, []);

  // Reload when the Feed tab icon is re-tapped while already on Feed (fired
  // by CustomTabBar via feedRefreshStore). Switching to Feed from another
  // tab doesn't fire it. Skip the initial trigger value so this doesn't
  // double-fetch alongside the mount effect above.
  const isFirstFeedRefreshTrigger = useRef(true);
  useEffect(() => {
    if (isFirstFeedRefreshTrigger.current) {
      isFirstFeedRefreshTrigger.current = false;
      return;
    }
    // loadData(true) → isRefreshing (visible pull-to-refresh spinner) even
    // when the list already has posts. loadData()/loadData(false) sets
    // isLoading instead, which this screen only renders a spinner for when
    // the list is empty — with posts already showing, that path reloads
    // with zero visible feedback, which is why this looked like nothing
    // was happening.
    // randomize: true asks the backend for a fresh random order (same
    // mechanism already used after creating a post) instead of always the
    // same latest-first list, so re-tapping Feed actually surfaces
    // different content, not just the identical top page again.
    // Back to the top first, so the reloaded posts are what the user sees.
    feedListRef.current?.scrollToOffset({ offset: 0, animated: true });
    loadData(true, { randomize: true });
  }, [feedRefreshTrigger]);

  // Coming back to the app after 2+ minutes away loads new posts on top
  // (existing posts stay). Shorter trips don't reload.
  const backgroundedAt = useRef<number | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        const awayMs = backgroundedAt.current ? Date.now() - backgroundedAt.current : 0;
        backgroundedAt.current = null;
        if (awayMs > 2 * 60 * 1000) {
          refreshFeed({ silent: true }).catch(() => {});
        }
      } else if (backgroundedAt.current === null) {
        backgroundedAt.current = Date.now();
      }
    });
    return () => sub.remove();
  }, [refreshFeed]);

  // Poll for new posts/likes/comments every 5s while Food Feed is the
  // focused tab, so the feed feels live without a manual pull-to-refresh.
  // Paused (not just skipped) while the app is backgrounded, and torn down
  // on blur, so it never runs against a screen the user isn't looking at.
  useFocusEffect(
    useCallback(() => {
      let intervalId: ReturnType<typeof setInterval> | null = null;

      const start = () => {
        if (intervalId) return;
        intervalId = setInterval(() => {
          pollFeed().catch(() => {});
        }, 5000);
      };
      const stop = () => {
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
      };

      if (AppState.currentState === "active") start();

      const appStateSub = AppState.addEventListener("change", (state) => {
        if (state === "active") start();
        else stop();
      });

      return () => {
        stop();
        appStateSub.remove();
      };
    }, [pollFeed]),
  );

  // Enable toast only while Food Feed is focused; disable when user switches tabs
  useFocusEffect(
    useCallback(() => {
      setToastEnabled(true);
      return () => setToastEnabled(false);
    }, [setToastEnabled]),
  );

  // Ino: celebrate a post that was just shared, otherwise say hi (a fuller
  // greeting the first time, a small wave when coming back). Runs before the
  // effect below, which clears postJustSubmitted.
  useFocusEffect(
    useCallback(() => {
      const justPosted = useFeedStore.getState().postJustSubmitted;
      const first = feedVisits.current === 0;
      feedVisits.current += 1;
      const t = setTimeout(
        () => {
          if (justPosted) inoRef.current?.play("celebrating", pickLine(INO_POST_LINES));
          else inoRef.current?.play("greeting", first ? greetingForNow() : pickLine(INO_RETURN_LINES));
        },
        first ? 700 : 350,
      );
      return () => clearTimeout(t);
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      if (!postJustSubmitted) return;
      showPostSubmittedToast();
      clearPostSubmittedBanner();
    }, [postJustSubmitted]),
  );

  // Caption "See More" expand
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(
    new Set(),
  );
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());

  // Dropdown & report state
  const [activeDropdown, setActiveDropdown] = useState<FeedPost | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportType, setReportType] = useState<"post" | "user" | null>(null);
  const [selectedReason, setSelectedReason] = useState<ReportReason | "">("");
  const [submittingReport, setSubmittingReport] = useState(false);

  // Delete confirmation
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);

  // Privacy picker
  const [showPrivacyPicker, setShowPrivacyPicker] = useState(false);
  const [updatingPrivacy, setUpdatingPrivacy] = useState(false);

  // Edit post modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editIngredients, setEditIngredients] = useState<
    { name: string; amount: string }[]
  >([]);
  const [editInstructions, setEditInstructions] = useState<string[]>([]);
  const [editMedia, setEditMedia] = useState<
    { uri: string; type: "image" | "video" } | "keep" | null
  >(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Block
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);

  // Report "Other" reason
  const [otherReasonText, setOtherReasonText] = useState("");

  // Share modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareModalPost, setShareModalPost] = useState<FeedPost | null>(null);

  // Media viewer
  const [showMediaViewer, setShowMediaViewer] = useState(false);
  const [mediaViewerPost, setMediaViewerPost] = useState<FeedPost | null>(null);

  // Post detail modal
  const [showPostDetail, setShowPostDetail] = useState(false);
  const [detailPost, setDetailPost] = useState<FeedPost | null>(null);
  const [detailComments, setDetailComments] = useState<PostComment[]>([]);
  const [loadingDetailComments, setLoadingDetailComments] = useState(false);
  const [detailNewComment, setDetailNewComment] = useState("");
  const [submittingDetailComment, setSubmittingDetailComment] = useState(false);
  const detailCommentInputRef = useRef<TextInput>(null);

  const reportReasons =
    reportType === "user" ? USER_REPORT_REASONS : POST_REPORT_REASONS;

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  const loadData = useCallback(
    async (silent = false, options?: { randomize?: boolean }) => {
      await Promise.all([fetchFeed(silent, options), fetchSuggestedUsers()]);
    },
    [fetchFeed, fetchSuggestedUsers],
  );

  // ── Recent searches persistence ────────────────────────────────────────
  // Per account, so another account on this phone doesn't see it.
  const RECENT_KEY = userStorageKey("hain_recent_searches");

  const loadRecentSearches = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(RECENT_KEY);
      if (raw) setRecentSearches(JSON.parse(raw));
    } catch {}
  }, []);

  // Bell count: refreshed on launch, when a push arrives and when the app
  // comes back to the foreground (activity itself shows as phone notifications).
  useNotificationPolling((count) => {
    setUnreadCount(count);
  });

  useFocusEffect(
    useCallback(() => {
      loadRecentSearches();
      if (!currentUser) {
        loadUser().catch(() => {});
      }
    }, [currentUser, loadRecentSearches, loadUser]),
  );

  // Listen for FAB trigger — navigate to CreatePost screen
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (fabActiveTab === "FeedTab") {
      navigation.navigate("CreatePost" as never);
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab, navigation]);

  const onRefresh = useCallback(async () => {
    // Same as tapping Feed: a fresh shuffle with unseen posts first, so the
    // newest post doesn't sit on top every time.
    await loadData(true, { randomize: true });
  }, [loadData]);

  // Posts scrolled past are reported (batched) as seen, so the next shuffle
  // puts unseen ones first.
  const pendingSeenIds = useRef(new Set<string>());
  const seenFlushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushSeen = useCallback(() => {
    seenFlushTimer.current = null;
    const ids = [...pendingSeenIds.current];
    pendingSeenIds.current.clear();
    feedApi.markSeen(ids).catch(() => {});
  }, []);
  useEffect(
    () => () => {
      if (seenFlushTimer.current) clearTimeout(seenFlushTimer.current);
      if (pendingSeenIds.current.size) flushSeen();
    },
    [flushSeen],
  );
  const seenViewabilityConfig = useRef({ itemVisiblePercentThreshold: 60, minimumViewTime: 800 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: FeedPost; isViewable: boolean }> }) => {
      for (const v of viewableItems) {
        if (v.isViewable && v.item?.id) pendingSeenIds.current.add(v.item.id);
      }
      visibleIds.current = viewableItems.filter((v) => v.isViewable && v.item?.id).map((v) => v.item.id);
      if (pendingSeenIds.current.size && !seenFlushTimer.current) {
        seenFlushTimer.current = setTimeout(() => flushSeenRef.current(), 3000);
      }
    },
  ).current;
  const flushSeenRef = useRef(flushSeen);
  flushSeenRef.current = flushSeen;

  const saveRecentSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const next = [trimmed, ...prev.filter((s) => s !== trimmed)].slice(0, 5);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback(async (q: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((s) => s !== q);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  // While typing → fetch lightweight suggestions (does NOT save to recent)
  const handleSearch = useCallback((q: string) => {
    setSearchQuery(q);
    setHasSubmittedSearch(false);
    setSearchData(null);

    if (searchTimeout.current) clearTimeout(searchTimeout.current);

    if (q.trim().length < 2) {
      setSuggestions([]);
      setIsSuggesting(false);
      return;
    }

    setIsSuggesting(true);
    searchTimeout.current = setTimeout(async () => {
      try {
        const s = await feedApi.searchSuggestions(q);
        setSuggestions(s);
      } catch {
        setSuggestions([]);
      } finally {
        setIsSuggesting(false);
      }
    }, 250);
  }, []);

  // On Enter or suggestion click → run full search AND save to recent
  const handleSubmitSearch = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) return;
      Keyboard.dismiss();
      setSearchQuery(trimmed);
      setSuggestions([]);
      setHasSubmittedSearch(true);
      setIsSearching(true);
      try {
        const results = await feedApi.search(trimmed);
        setSearchData(results);
        saveRecentSearch(trimmed);
      } catch {
        setSearchData(null);
      } finally {
        setIsSearching(false);
      }
    },
    [saveRecentSearch],
  );

  const handleFollowFromSearch = async (userId: string) => {
    await toggleFollow(userId);
    setSearchData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, isFollowing: !u.isFollowing } : u,
        ),
      };
    });
  };

  // Comments functions
  const openComments = (post: FeedPost) => {
    setSelectedPost(post);
    setShowComments(true);
  };

  const formatCount = (count: number): string => {
    if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
    if (count >= 1000)
      return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
    return count.toString();
  };

  const toggleCaption = (postId: string) => {
    setExpandedCaptions((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const isOwnPost = (userId: string): boolean =>
    currentUser?.user_id === userId;

  const reportTargetRef = useRef<FeedPost | null>(null);
  const activeDropdownRef = useRef<FeedPost | null>(null);

  const openReportModal = (type: "post" | "user") => {
    reportTargetRef.current = activeDropdown;
    setReportType(type);
    setSelectedReason("");
    setOtherReasonText("");
    setActiveDropdown(null);
    setShowReportModal(true);
  };

  const openOptionsMenu = (post: FeedPost) => {
    activeDropdownRef.current = post;
    setActiveDropdown(post);
  };

  const submitReport = async () => {
    const target = reportTargetRef.current;
    if (!selectedReason || !target || submittingReport) return;
    if (selectedReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      if (reportType === "post") {
        await feedApi.reportPost(
          target.id,
          selectedReason as ReportReason,
          selectedReason === "other" ? otherReasonText.trim() : undefined,
        );
      } else if (reportType === "user") {
        await feedApi.reportUser(
          target.user.id,
          selectedReason as ReportReason,
          selectedReason === "other" ? otherReasonText.trim() : undefined,
        );
      }
      setShowReportModal(false);
      hainAlert(
        "Report Submitted",
        "Thank you for your report. We will review it shortly.",
      );
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        "Failed to submit report. Please try again.";
      hainAlert("Error", msg);
    } finally {
      setSubmittingReport(false);
    }
  };

  // ─── Owner: open edit modal ──────────────────────────────────────────────
  const openEditModal = (post: FeedPost) => {
    setEditTitle(post.title ?? "");
    setEditDescription(post.description ?? "");
    setEditIngredients(
      post.ingredients && post.ingredients.length > 0
        ? (post.ingredients as { name: string; amount: string }[])
        : [],
    );
    setEditInstructions(
      (() => {
        const splitInstructionText = (text: string): string[] =>
          text
            .split(/\r?\n+/)
            .map((line) =>
              line
                .replace(/^\s*(?:step\s*)?\d+[\.\)]\s*/i, "")
                .replace(/^\s*[-*•]\s*/, "")
                .trim(),
            )
            .filter(Boolean);

        const sources = [post.instructions, post.steps, (post as any).methods];
        for (const value of sources) {
          if (!Array.isArray(value)) continue;
          const steps = value
            .flatMap((s: any) =>
              splitInstructionText(
                typeof s === "string"
                  ? s
                  : String(s?.text ?? s?.step ?? s ?? "").trim(),
              ),
            )
            .filter((step) => step.length > 0);
          if (steps.length > 0) return steps;
        }
        return [];
      })(),
    );
    setEditMedia(post.image || post.video ? "keep" : null);
    setActiveDropdown(null);
    setShowEditModal(true);
  };

  const pickEditMedia = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      allowsEditing: false,
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setEditMedia({
        uri: asset.uri,
        type: asset.type === "video" ? "video" : "image",
      });
    }
  };

  const saveEdit = async () => {
    const target = activeDropdownRef.current;
    if (!target || savingEdit) return;
    setSavingEdit(true);
    try {
      const isRecipe =
        (target.ingredients && target.ingredients.length > 0) ||
        (target.instructions && target.instructions.length > 0) ||
        (target.steps && target.steps.length > 0);

      // Resolve media changes
      let imageUpdate: string | null | undefined = undefined; // undefined = no change
      let videoUpdate: string | null | undefined = undefined;

      if (editMedia === null) {
        // User explicitly removed media
        if (target.image) imageUpdate = null;
        if (target.video) videoUpdate = null;
      } else if (editMedia !== "keep") {
        // New media picked — upload it first
        setUploadingMedia(true);
        try {
          if (editMedia.type === "image") {
            const uploaded = await uploadApi.uploadImage(editMedia.uri);
            imageUpdate = uploaded.url;
            if (target.video) videoUpdate = null;
          } else {
            const uploaded = await uploadApi.uploadVideo(editMedia.uri);
            videoUpdate = uploaded.url;
            if (target.image) imageUpdate = null;
          }
        } finally {
          setUploadingMedia(false);
        }
      }

      const updated = await feedApi.updatePost(target.id, {
        title: isRecipe ? editTitle || null : null,
        description: editDescription || null,
        ingredients: isRecipe
          ? editIngredients.filter((i) => i.name.trim())
          : null,
        instructions: isRecipe
          ? editInstructions.filter((s) => s.trim())
          : null,
        ...(imageUpdate !== undefined && { image: imageUpdate }),
        ...(videoUpdate !== undefined && { video: videoUpdate }),
      });

      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === target.id ? { ...p, ...updated } : p,
        ),
      }));
      setShowEditModal(false);
    } catch {
      hainAlert("Error", "Failed to save changes. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  // ─── Owner: delete post ──────────────────────────────────────────────────
  const confirmDelete = async () => {
    const target = activeDropdownRef.current;
    if (!target || deletingPost) return;
    setDeletingPost(true);
    try {
      await feedApi.deletePost(target.id);
      useFeedStore.setState((state) => ({
        posts: state.posts.filter((p) => p.id !== target.id),
      }));
      setShowDeleteConfirm(false);
    } catch {
      hainAlert("Error", "Failed to delete post. Please try again.");
    } finally {
      setDeletingPost(false);
    }
  };

  // ─── Owner: update visibility ────────────────────────────────────────────
  const handleUpdateVisibility = async (
    v: "public" | "followers" | "private",
  ) => {
    const target = activeDropdownRef.current;
    if (!target || updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await feedApi.updatePostVisibility(target.id, v);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === target.id ? { ...p, visibility: v } : p,
        ),
      }));
      setShowPrivacyPicker(false);
      setActiveDropdown(null);
    } catch {
      hainAlert("Error", "Failed to update privacy. Please try again.");
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  // ─── Viewer: block user ──────────────────────────────────────────────────
  const confirmBlock = async () => {
    const target = activeDropdownRef.current;
    if (!target || blockingUser) return;
    setBlockingUser(true);
    try {
      await feedApi.blockUser(target.user.id);
      // Remove all posts from this user from the feed
      useFeedStore.setState((state) => ({
        posts: state.posts.filter((p) => p.user.id !== target.user.id),
      }));
      setShowBlockConfirm(false);
    } catch {
      hainAlert("Error", "Failed to block user. Please try again.");
    } finally {
      setBlockingUser(false);
    }
  };

  // ─── Viewer: unfollow ────────────────────────────────────────────────────
  const handleUnfollow = async () => {
    const target = activeDropdownRef.current;
    if (!target) return;
    setActiveDropdown(null);

    const prevStatus = target.user.followStatus;
    const prevIsFollowing = target.user.isFollowing;

    // Optimistic update — all posts by this user update immediately
    useFeedStore.setState((state) => ({
      posts: state.posts.map((p) =>
        p.user.id === target.user.id
          ? {
              ...p,
              user: { ...p.user, isFollowing: false, followStatus: "none" },
            }
          : p,
      ),
      suggestedUsers: state.suggestedUsers.map((u) =>
        u.id === target.user.id
          ? { ...u, isFollowing: false, followStatus: "none" }
          : u,
      ),
    }));

    try {
      await feedApi.unfollowUser(target.user.id);
    } catch {
      // Rollback on error
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.user.id === target.user.id
            ? {
                ...p,
                user: {
                  ...p.user,
                  isFollowing: prevIsFollowing,
                  followStatus: prevStatus,
                },
              }
            : p,
        ),
        suggestedUsers: state.suggestedUsers.map((u) =>
          u.id === target.user.id
            ? { ...u, isFollowing: prevIsFollowing, followStatus: prevStatus }
            : u,
        ),
      }));
      hainAlert("Error", "Failed to unfollow. Please try again.");
    }
  };

  // ─── Post detail modal handlers ─────────────────────────────────────────
  const openPostDetail = async (post: FeedPost) => {
    setDetailPost(post);
    setDetailComments([]);
    setDetailNewComment("");
    setShowPostDetail(true);
    setLoadingDetailComments(true);
    try {
      const fetched = await feedApi.getComments(post.id);
      setDetailComments(fetched || []);
    } catch {
    } finally {
      setLoadingDetailComments(false);
    }
  };

  const handleDetailLike = async () => {
    if (!detailPost) return;
    await likeWithIno(detailPost.id);
    // Sync detailPost from store after toggle so count stays consistent
    const updated = useFeedStore
      .getState()
      .posts.find((p) => p.id === detailPost.id);
    if (updated)
      setDetailPost((p) =>
        p
          ? { ...p, isLiked: updated.isLiked, likesCount: updated.likesCount }
          : p,
      );
  };

  const handleDetailBookmark = async () => {
    if (!detailPost) return;
    await toggleBookmark(detailPost.id);
    const updated = useFeedStore
      .getState()
      .posts.find((p) => p.id === detailPost.id);
    if (updated)
      setDetailPost((p) =>
        p ? { ...p, isBookmarked: updated.isBookmarked } : p,
      );
  };

  const handleOpenShare = (post: FeedPost) => {
    setShareModalPost(post);
    setShowShareModal(true);
  };

  const openMediaViewer = (post: FeedPost) => {
    setMediaViewerPost({ ...post });
    setShowMediaViewer(true);
  };

  const handleMediaLike = async () => {
    if (!mediaViewerPost) return;
    const id = mediaViewerPost.id;
    const wasLiked = mediaViewerPost.isLiked;
    // Immediate optimistic update — viewer feels instant
    setMediaViewerPost((p) =>
      p
        ? {
            ...p,
            isLiked: !wasLiked,
            likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1,
          }
        : p,
    );
    await likeWithIno(id);
    // Sync with server-confirmed values from store
    const confirmed = useFeedStore.getState().posts.find((p) => p.id === id);
    if (confirmed)
      setMediaViewerPost((p) =>
        p
          ? {
              ...p,
              isLiked: confirmed.isLiked,
              likesCount: confirmed.likesCount,
            }
          : p,
      );
  };

  const handleMediaBookmark = async () => {
    if (!mediaViewerPost) return;
    const id = mediaViewerPost.id;
    const wasBookmarked = mediaViewerPost.isBookmarked;
    // Immediate optimistic update
    setMediaViewerPost((p) => (p ? { ...p, isBookmarked: !wasBookmarked } : p));
    await toggleBookmark(id);
    // Sync with server-confirmed value
    const confirmed = useFeedStore.getState().posts.find((p) => p.id === id);
    if (confirmed)
      setMediaViewerPost((p) =>
        p ? { ...p, isBookmarked: confirmed.isBookmarked } : p,
      );
  };

  const handleMediaComment = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    // Small delay so viewer closes before comments open
    setTimeout(() => openComments(mediaViewerPost), 200);
  };

  const handleMediaShare = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => handleOpenShare(mediaViewerPost), 200);
  };

  const submitDetailComment = async () => {
    if (!detailNewComment.trim() || !detailPost || submittingDetailComment)
      return;
    Keyboard.dismiss();
    setSubmittingDetailComment(true);
    try {
      const result = await feedApi.addComment(
        detailPost.id,
        detailNewComment.trim(),
      );
      setDetailComments((prev) => [...prev, result.comment]);
      setDetailNewComment("");
      setDetailPost((p) =>
        p ? { ...p, commentsCount: result.commentsCount } : p,
      );
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === detailPost.id
            ? { ...p, commentsCount: result.commentsCount }
            : p,
        ),
      }));
    } catch {
    } finally {
      setSubmittingDetailComment(false);
    }
  };

  // ─── Render: feed row (post + Freemium ad after every few posts) ─────────
  const showAds = planLimits(currentUser?.subscription_tier).showAds;
  const renderFeedRow = ({ item, index }: { item: FeedPost; index: number }) => {
    const adAfter = showAds && (index + 1) % ADS_EVERY_N_POSTS === 0;
    // Wrapper View so Ino can find this card on screen when it strolls.
    const card = INO_FEATURES.strollInFeed ? (
      <View ref={setRowRef(item.id)} collapsable={false}>
        {renderPostCard({ item })}
      </View>
    ) : (
      renderPostCard({ item })
    );
    if (!adAfter) return card;
    return (
      <>
        {card}
        <FeedAdCard slot={(index + 1) / ADS_EVERY_N_POSTS - 1} />
      </>
    );
  };

  // ─── Render: Post card ───────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isCaptionExpanded = expandedCaptions.has(item.id);
    const isOwn = isOwnPost(item.user.id);
    const isRecipePost =
      item.postType === "recipe" ||
      !!(
        (item.ingredients && item.ingredients.length > 0) ||
        (item.instructions && item.instructions.length > 0) ||
        (item.steps && item.steps.length > 0)
      );

    // ── Shared: User Header ──────────────────────────────────────────────
    const UserHeader = (
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <TouchableOpacity
          className="flex-row items-center flex-1"
          activeOpacity={0.7}
          onPress={() => {
            navigateToProfile(navigation, item.user.id, useAuthStore.getState().user?.user_id);
          }}
        >
          <View className="w-12 h-12 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden">
            {item.user.avatar ? (
              <Image
                source={{ uri: item.user.avatar }}
                className="w-full h-full"
              />
            ) : (
              <Ionicons name="person" size={24} color="#9ca3af" />
            )}
          </View>

          <View className="ml-3 justify-center flex-1">
            <View className="flex-row items-center">
              <Text className="text-base font-semibold text-primary-800">
                {item.user.name}
              </Text>
              <UserBadge subscriptionTier={item.user.subscription_tier} />
            </View>
            <View className="flex-row items-center mt-0.5">
              <Text className="text-sm text-gray-400 dark:text-[#8e8e93]">
                {formatTimeAgo(item.createdAt)}
              </Text>
              {item.visibility && (
                <>
                  <View className="w-1 h-1 rounded-full bg-gray-300 dark:bg-[#3a3a3c] mx-1.5" />
                  <Image
                    source={
                      item.visibility === "followers"
                        ? require("../../../assets/images/followers-thin.png")
                        : item.visibility === "private"
                          ? require("../../../assets/images/lock-thin.png")
                          : require("../../../assets/images/globe-thin.png")
                    }
                    style={{ width: 13, height: 13, tintColor: "#9ca3af" }}
                    resizeMode="contain"
                  />
                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-1 capitalize">
                    {item.visibility}
                  </Text>
                </>
              )}
            </View>
          </View>
        </TouchableOpacity>

        {!isOwn && item.user.followStatus !== "accepted" && (
          <TouchableOpacity
            onPress={() => toggleFollow(item.user.id)}
            activeOpacity={0.6}
            className="mr-3"
          >
            <Text
              className={`text-sm font-semibold ${item.user.followStatus === "pending" ? "text-gray-400" : "text-primary-700"}`}
            >
              {item.user.followStatus === "pending" ? "Requested" : "Follow"}
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          onPress={() => openOptionsMenu(item)}
          activeOpacity={0.6}
          className="p-1"
        >
          <Ionicons name="ellipsis-horizontal" size={22} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    // ── Shared: Caption with "See More" ──────────────────────────────────
    const Caption = !!item.description ? (
      <View className="px-5 mt-3">
        <Text
          className="text-base text-gray-900 dark:text-[#f2f2f7] leading-[26px]"
          numberOfLines={isCaptionExpanded ? undefined : 3}
        >
          {item.description}
        </Text>
        {!isCaptionExpanded && item.description.length > 120 && (
          <TouchableOpacity
            onPress={() => toggleCaption(item.id)}
            activeOpacity={0.6}
          >
            <Text className="text-sm font-semibold text-primary-700 mt-1.5">
              See more
            </Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity
            onPress={() => toggleCaption(item.id)}
            activeOpacity={0.6}
          >
            <Text className="text-sm font-semibold text-gray-400 dark:text-[#8e8e93] mt-1.5">
              See less
            </Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    // ── Shared: Media (tappable → opens full-screen media viewer) ──────────
    const feedCardW = Dimensions.get("window").width - 40; // px5 each side
    // One entry per step ("" when that step has no photo).
    const stepImages: string[] = item.stepImages ?? [];
    const instructions = item.instructions ?? item.steps ?? [];
    const stepSlides = stepImages.flatMap((uri, i) =>
      uri ? [{ uri, label: `Step ${i + 1}${instructions[i] ? `: ${instructions[i]}` : ""}` }] : [],
    );
    const slides = item.image
      ? [{ uri: item.image, label: stepSlides.length > 0 ? "Thumbnail" : undefined }, ...stepSlides]
      : [];

    const Media = item.image ? (
      slides.length > 1 ? (
        <View style={{ marginTop: 16 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={feedCardW + 10}
            snapToAlignment="start"
            decelerationRate="fast"
            style={{ height: feedCardW }}
            contentContainerStyle={{ paddingHorizontal: 20 }}
          >
            {slides.map((slide, i) => (
              <TouchableOpacity
                key={i}
                activeOpacity={0.92}
                onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                style={{ width: feedCardW, height: feedCardW, borderRadius: 20, overflow: "hidden", backgroundColor: "#f3f4f6", marginRight: i < slides.length - 1 ? 10 : 0 }}
              >
                <Image source={{ uri: slide.uri }} style={{ width: feedCardW, height: feedCardW }} resizeMode="cover" />
                {slide.label && (
                  <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 14, paddingVertical: 10 }}>
                    <Text style={{ color: "white", fontSize: 12, fontWeight: "600", lineHeight: 17 }} numberOfLines={2}>{slide.label}</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
          {/* dot indicators */}
          <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 8, gap: 5 }}>
            {slides.map((_, i) => (
              <View key={i} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#194132", opacity: i === 0 ? 1 : 0.3 }} />
            ))}
          </View>
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
          className="px-5 mt-4"
        >
          <Image
            source={{ uri: item.image }}
            style={{ width: "100%", height: 340, borderRadius: 20 }}
            resizeMode="cover"
          />
        </TouchableOpacity>
      )
    ) : item.video ? (
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
        className="px-5 mt-4"
      >
        <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }}>
          <Image
            source={{
              uri: item.video
                .replace(
                  "/video/upload/",
                  "/video/upload/so_0,w_600,q_auto,f_jpg/",
                )
                .replace(/\.(mp4|mov|avi|webm)$/i, ".jpg"),
            }}
            style={{ width: "100%", height: "100%" }}
            resizeMode="cover"
          />
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(0,0,0,0.25)",
            }}
          >
            <View
              className="w-16 h-16 rounded-full items-center justify-center"
              style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
            >
              <Ionicons name="play" size={30} color="white" />
            </View>
          </View>
        </View>
      </TouchableOpacity>
    ) : null;

    // ── Shared: Engagement Bar ────────────────────────────────────────────
    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => likeWithIno(item.id)}
          activeOpacity={0.6}
        >
          <Ionicons
            name={item.isLiked ? "heart" : "heart-outline"}
            size={24}
            color={item.isLiked ? "#ef4444" : "#9ca3af"}
          />
          <Text
            className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400 dark:text-[#8e8e93]"}`}
          >
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => openComments(item)}
          activeOpacity={0.6}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 dark:text-[#8e8e93] ml-2">
            {formatCount(item.commentsCount)}
          </Text>
        </TouchableOpacity>

        <View className="flex-1" />

        <TouchableOpacity
          className="mr-6"
          onPress={() => toggleBookmark(item.id)}
          activeOpacity={0.6}
        >
          <Ionicons
            name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
            size={24}
            color={item.isBookmarked ? "#194132" : "#9ca3af"}
          />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.6}
          onPress={() => handleOpenShare(item)}
        >
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    return (
      <View className="bg-white dark:bg-[#0f0f0f]">
        {UserHeader}

        {/* ════════════════════════════════════════
            RECIPE POST
            Order: Title → Tags → Caption → Media
            ════════════════════════════════════════ */}
        {isRecipePost ? (
          <>
            {/* 1. Food title — tappable → RecipeDetailScreen */}
            {!!item.title && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() =>
                  navigation.navigate("RecipeDetail", { postId: item.id })
                }
                className="px-5 mt-2 mb-2"
              >
                <Text
                  className="text-2xl font-bold text-gray-900 dark:text-[#f2f2f7]"
                  numberOfLines={2}
                >
                  {item.title}
                </Text>
              </TouchableOpacity>
            )}

            {/* 2. Ingredient tag chips */}
            {item.tags && item.tags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: 20,
                  paddingBottom: 6,
                }}
              >
                {item.tags.map((tag, index) => (
                  <View
                    key={index}
                    className="bg-primary-50 px-4 py-1.5 rounded-full mr-2"
                  >
                    <Text className="text-sm font-medium text-primary-700">
                      {tag}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            )}

            {/* 3. Caption */}
            {Caption}

            {/* 4. Media — tappable → RecipeDetailScreen */}
            {item.image ? (
              slides.length > 1 ? (
                <View style={{ marginTop: 16 }}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    snapToInterval={feedCardW + 10}
                    snapToAlignment="start"
                    decelerationRate="fast"
                    style={{ height: feedCardW }}
                    contentContainerStyle={{ paddingHorizontal: 20 }}
                  >
                    {slides.map((slide, i) => (
                      <TouchableOpacity
                        key={i}
                        activeOpacity={0.92}
                        onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                        style={{ width: feedCardW, height: feedCardW, borderRadius: 20, overflow: "hidden", backgroundColor: "#f3f4f6", marginRight: i < slides.length - 1 ? 10 : 0 }}
                      >
                        <Image source={{ uri: slide.uri }} style={{ width: feedCardW, height: feedCardW }} resizeMode="cover" />
                        {slide.label && (
                          <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 14, paddingVertical: 10 }}>
                            <Text style={{ color: "white", fontSize: 12, fontWeight: "600", lineHeight: 17 }} numberOfLines={2}>{slide.label}</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 8, gap: 5 }}>
                    {slides.map((_, i) => (
                      <View key={i} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#194132", opacity: i === 0 ? 1 : 0.3 }} />
                    ))}
                  </View>
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={0.92}
                  onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                  className="px-5 mt-4"
                >
                  <Image
                    source={{ uri: item.image }}
                    style={{ width: "100%", height: 340, borderRadius: 20 }}
                    resizeMode="cover"
                  />
                </TouchableOpacity>
              )
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() =>
                  navigation.navigate("RecipeDetail", { postId: item.id })
                }
                className="px-5 mt-4"
              >
                <View
                  style={{ height: 340, borderRadius: 20, overflow: "hidden" }}
                  className="bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-2">
                    Tap to view recipe
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          /* ════════════════════════════════════════
             NORMAL POST
             Order: Caption → Media  (no title, no tags, no recipe sections)
             ════════════════════════════════════════ */
          <>
            {Caption}
            {Media}
          </>
        )}

        {EngagementBar}

        {/* Post spacer */}
        <View className="h-4 bg-gray-50 dark:bg-[#1c1c1e]" />
      </View>
    );
  };

  // ─── Render: Search result row (people) ─────────────────────────────────
  const renderSearchResult = ({ item }: { item: any }) => (
    <TouchableOpacity
      className="flex-row items-center px-4 py-3"
      activeOpacity={0.7}
      onPress={() => {
        setShowSearchResults(false);
        setSearchData(null);
        setSearchQuery("");
        setHasSubmittedSearch(false);
        navigateToProfile(navigation, item.id, useAuthStore.getState().user?.user_id);
      }}
    >
      {/* User avatar */}
      <View className="w-12 h-12 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden">
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={24} color="#9ca3af" />
        )}
      </View>

      {/* Name + badges */}
      <View className="flex-1 ml-3">
        <View className="flex-row items-center flex-wrap">
          <Text
            className="font-montserrat-semibold text-gray-900 dark:text-[#f2f2f7] text-base"
            numberOfLines={1}
          >
            {item.name}
          </Text>
          <UserBadge subscriptionTier={item.subscription_tier} />
        </View>
        <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-0.5">
          {item.isFollowing ? "Following" : "Suggested for you"}
        </Text>
      </View>

      {/* Latest recipe post thumbnail — image if available, food icon if not */}
      {item.latestPost !== undefined && (
        <View
          className="w-12 h-12 rounded-xl overflow-hidden mx-3"
          style={{ backgroundColor: theme.bgSubtle }}
        >
          {item.latestPost?.image ? (
            <Image
              source={{ uri: item.latestPost.image }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="cover"
            />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Ionicons name="restaurant-outline" size={20} color="#9ca3af" />
            </View>
          )}
        </View>
      )}

      {/* Follow / Following button */}
      <TouchableOpacity
        className={`px-3 py-2 rounded-xl ${item.isFollowing ? "bg-gray-100 dark:bg-[#2c2c2e]" : "bg-primary-600"}`}
        onPress={(e) => {
          e.stopPropagation();
          handleFollowFromSearch(item.id);
        }}
        activeOpacity={0.8}
      >
        <Text
          className={`text-sm font-semibold ${item.isFollowing ? "text-gray-600 dark:text-[#ebebf5]" : "text-white"}`}
        >
          {item.followStatus === "pending"
            ? "Requested"
            : item.isFollowing
              ? "Following"
              : "Follow"}
        </Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  // ─── Main Render ─────────────────────────────────────────────────────────
  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-[#0f0f0f]" edges={["top"]}>
      {/* Strolling Ino: an overlay above the feed that never takes touches */}
      {INO_FEATURES.strollInFeed && (
        <SafeBoundary name="InoStroller">
          <InoStroller
            ref={strollerRef}
            size={inoSize}
            getHome={getInoHome}
            onStart={onStrollStart}
            onEnd={onStrollEnd}
          />
        </SafeBoundary>
      )}
      {/* ── Top Bar ── */}
      {/* zIndex: Ino's speech bubble floats over the top of the feed */}
      <View className="flex-row items-center justify-between px-6 pt-2 pb-1" style={{ zIndex: 20 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          {/* Tapping the title jumps to the top and reloads, like re-tapping the Feed tab */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              strollerRef.current?.cancel();
              useFeedRefreshStore.getState().fire();
            }}
          >
            <Text className="text-3xl font-montserrat-bold text-[#194132]">
              Food Feed
            </Text>
          </TouchableOpacity>
          {/* Ino lives here: blinks, breathes, reacts. Slight negative
              margins so the hat doesn't make the header taller. */}
          <Animated.View
            ref={inoHomeRef}
            collapsable={false}
            style={{ marginTop: -16, marginBottom: -6, opacity: headerInoOpacity }}
          >
            <InoMascot ref={inoRef} size={inoSize} active={isFeedFocused} />
          </Animated.View>
        </View>
        <View className="flex-row items-center gap-3">
          {/* Search icon with circle background */}
          <TouchableOpacity
            onPress={() => navigation.navigate("Search")}
            activeOpacity={0.7}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                backgroundColor: theme.bgSubtle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Image
                source={require("../../../assets/images/search-feed.png")}
                style={{ width: 24, height: 24 }}
                resizeMode="contain"
              />
            </View>
          </TouchableOpacity>

          {/* Bell icon with circle background */}
          <TouchableOpacity
            onPress={() => {
              setUnreadCount(0);
              navigation.navigate("Notifications" as never);
            }}
            activeOpacity={0.7}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                backgroundColor: theme.bgSubtle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Image
                source={require("../../../assets/images/bell-feed.png")}
                style={{ width: 24, height: 24 }}
                resizeMode="contain"
              />
            </View>
            {unreadCount > 0 && (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  right: 0,
                  backgroundColor: "#ef4444",
                  borderRadius: 9,
                  minWidth: 16,
                  height: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 3,
                }}
              >
                <Text
                  style={{
                    color: "#fff",
                    fontSize: 10,
                    fontWeight: "700",
                    lineHeight: 16,
                  }}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Search Full-Screen Modal ── */}
      <Modal
        visible={showSearchResults}
        animationType="fade"
        statusBarTranslucent
      >
        <SafeAreaView
          className="flex-1 bg-white dark:bg-[#0f0f0f]"
          edges={["top"]}
        >
          {/* Search bar */}
          <View className="flex-row items-center px-4 py-3 border-b border-gray-100 dark:border-[#2c2c2e]">
            <TouchableOpacity
              onPress={() => {
                setShowSearchResults(false);
                setSearchQuery("");
                setSearchData(null);
                setSuggestions([]);
                setHasSubmittedSearch(false);
                Keyboard.dismiss();
              }}
              className="p-2 -ml-2"
            >
              <Ionicons
                name="arrow-back"
                size={24}
                color={theme.textSecondary}
              />
            </TouchableOpacity>
            <View className="flex-1 flex-row items-center bg-gray-100 dark:bg-[#2c2c2e] rounded-xl px-4 py-2.5 ml-2">
              <Ionicons name="search" size={18} color={theme.textFaint} />
              <TextInput
                className="flex-1 ml-2 text-base text-gray-800 dark:text-[#f2f2f7]"
                placeholder="Search"
                placeholderTextColor={theme.textFaint}
                value={searchQuery}
                onChangeText={handleSearch}
                onSubmitEditing={() => handleSubmitSearch(searchQuery)}
                autoFocus
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSearchQuery("");
                    setSearchData(null);
                    setSuggestions([]);
                    setHasSubmittedSearch(false);
                  }}
                >
                  <Ionicons name="close-circle" size={20} color="#9ca3af" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View className="flex-1">
            {/* ── Loading spinner ── */}
            {isSearching ? (
              <SkeletonList count={7} avatar={44} />
            ) : hasSubmittedSearch && searchData ? (
              /* ── Full search results (after Enter / click) ── */
              (() => {
                const hasResults =
                  searchData.users.length > 0 ||
                  searchData.posts.length > 0 ||
                  searchData.officialRecipes.length > 0;

                // ── Empty state ────────────────────────────────────────────
                if (!hasResults) {
                  return (
                    <View className="items-center justify-center py-16 px-6">
                      <View className="w-20 h-20 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center mb-4">
                        <Ionicons
                          name="search-outline"
                          size={40}
                          color="#d1d5db"
                        />
                      </View>
                      <Text className="text-lg font-montserrat-semibold text-gray-800 dark:text-[#f2f2f7] text-center">
                        No results found for &quot;{searchQuery}&quot;
                      </Text>
                      <Text className="text-sm font-montserrat-semibold text-gray-400 dark:text-[#8e8e93] mt-1 text-center">
                        Try a different term or check the spelling
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          setSearchQuery("");
                          setSearchData(null);
                          setHasSubmittedSearch(false);
                          setSuggestions([]);
                        }}
                        className="mt-5 px-6 py-2.5 rounded-full border border-gray-300 dark:border-[#3a3a3c]"
                        activeOpacity={0.7}
                      >
                        <Text className="text-sm font-montserrat-semibold text-gray-600 dark:text-[#ebebf5]">
                          Clear Search
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                }

                // ── Weighted section order ─────────────────────────────────
                // If people score > recipe scores → People first
                // User recipe posts ALWAYS render before official recipes
                const showPeopleFirst =
                  searchData.userScore >
                  searchData.postScore + searchData.officialScore;

                // ── People section ─────────────────────────────────────────
                const PeopleSection =
                  searchData.users.length > 0 ? (
                    <>
                      <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider">
                        People
                      </Text>
                      {searchData.users.map((item) => (
                        <React.Fragment key={item.id}>
                          {renderSearchResult({ item })}
                          <View className="h-px bg-gray-50 dark:bg-[#1c1c1e] mx-4" />
                        </React.Fragment>
                      ))}
                    </>
                  ) : null;

                // ── User recipe posts ──────────────────────────────────────
                const UserPostsSection =
                  searchData.posts.length > 0 ? (
                    <>
                      <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider">
                        Recipes
                      </Text>
                      {searchData.posts.map((item) => (
                        <TouchableOpacity
                          key={item.id}
                          className="flex-row items-center px-4 py-3"
                          activeOpacity={0.7}
                          onPress={() => {
                            setShowSearchResults(false);
                            setHasSubmittedSearch(false);
                            // Same post detail screen as the feed and notifications.
                            navigation.navigate("RecipeDetail", { postId: item.id });
                          }}
                        >
                          {/* Recipe image or food icon */}
                          <View
                            className="w-14 h-14 rounded-xl overflow-hidden"
                            style={{ backgroundColor: theme.bgSubtle }}
                          >
                            {item.image ? (
                              <Image
                                source={{ uri: item.image }}
                                style={{ width: "100%", height: "100%" }}
                                resizeMode="cover"
                              />
                            ) : (
                              <View className="flex-1 items-center justify-center">
                                <Ionicons
                                  name="restaurant-outline"
                                  size={26}
                                  color="#9ca3af"
                                />
                              </View>
                            )}
                          </View>

                          <View className="flex-1 ml-4">
                            <Text
                              className="font-semibold text-gray-900 dark:text-[#f2f2f7] text-base"
                              numberOfLines={1}
                            >
                              {item.title}
                            </Text>
                            <View className="flex-row items-center mt-0.5 flex-wrap">
                              <Text
                                className="text-sm text-gray-400 dark:text-[#8e8e93]"
                                numberOfLines={1}
                              >
                                {item.user.name}
                              </Text>
                              <UserBadge
                                subscriptionTier={item.user.subscription_tier}
                              />
                            </View>
                            {item.tags && item.tags.length > 0 && (
                              <Text
                                className="text-xs text-gray-300 dark:text-[#636366] mt-0.5"
                                numberOfLines={1}
                              >
                                {item.tags.slice(0, 3).join(" · ")}
                              </Text>
                            )}
                          </View>
                          <Ionicons
                            name="chevron-forward"
                            size={16}
                            color="#d1d5db"
                          />
                        </TouchableOpacity>
                      ))}
                    </>
                  ) : null;

                // ── Official HAIN Library (always below user posts) ────────
                const OfficialSection =
                  searchData.officialRecipes.length > 0 ? (
                    <>
                      {/* Only show header if there are no user posts above (to avoid double "Recipes" label) */}
                      {searchData.posts.length === 0 && (
                        <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider">
                          Recipes
                        </Text>
                      )}
                      <Text className="px-4 pt-2 pb-1 text-xs font-medium text-gray-300 dark:text-[#636366]">
                        From HAIN Library
                      </Text>
                      {searchData.officialRecipes.map(
                        (item: OfficialRecipe) => (
                          <TouchableOpacity
                            key={item.id}
                            className="flex-row items-center px-4 py-3"
                            activeOpacity={0.7}
                            onPress={() => {
                              setShowSearchResults(false);
                              setHasSubmittedSearch(false);
                              navigation.navigate("OfficialRecipeDetail", {
                                recipeId: item.id,
                                title: item.title,
                              });
                            }}
                          >
                            {/* Recipe image or HAIN leaf icon */}
                            <View
                              className="w-14 h-14 rounded-xl overflow-hidden items-center justify-center"
                              style={{ backgroundColor: "#e8f5f0" }}
                            >
                              {item.image ? (
                                <Image
                                  source={{ uri: item.image }}
                                  style={{ width: "100%", height: "100%" }}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Ionicons
                                  name="leaf-outline"
                                  size={26}
                                  color="#194132"
                                />
                              )}
                            </View>

                            <View className="flex-1 ml-4">
                              <View className="flex-row items-center flex-wrap">
                                <Text
                                  className="font-semibold text-gray-900 dark:text-[#f2f2f7] text-base mr-2"
                                  numberOfLines={1}
                                  style={{ flexShrink: 1 }}
                                >
                                  {item.title}
                                </Text>
                                <View
                                  className="px-1.5 py-0.5 rounded-full"
                                  style={{ backgroundColor: "#194132" }}
                                >
                                  <Text
                                    style={{
                                      color: "white",
                                      fontSize: 9,
                                      fontWeight: "700",
                                    }}
                                  >
                                    OFFICIAL
                                  </Text>
                                </View>
                              </View>
                              <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-0.5">
                                HAIN Official
                              </Text>
                              {item.cookingTime ? (
                                <Text className="text-xs text-gray-300 dark:text-[#636366] mt-0.5">
                                  {item.cookingTime}
                                  {item.cuisine ? ` · ${item.cuisine}` : ""}
                                </Text>
                              ) : null}
                            </View>

                            {/* "Cook" action — navigates to detail screen */}
                            <View
                              className="px-3 py-1.5 rounded-xl"
                              style={{ backgroundColor: "#194132" }}
                            >
                              <Text
                                style={{
                                  color: "white",
                                  fontSize: 12,
                                  fontWeight: "600",
                                }}
                              >
                                Cook
                              </Text>
                            </View>
                          </TouchableOpacity>
                        ),
                      )}
                    </>
                  ) : null;

                return (
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingBottom: 24 }}
                    showsVerticalScrollIndicator={false}
                  >
                    {showPeopleFirst ? (
                      // People-intent: People → User Recipe Posts → Official
                      <>
                        {PeopleSection}
                        {UserPostsSection}
                        {OfficialSection}
                      </>
                    ) : (
                      // Recipe-intent: User Recipe Posts → Official → People
                      <>
                        {UserPostsSection}
                        {OfficialSection}
                        {PeopleSection}
                      </>
                    )}
                  </ScrollView>
                );
              })()
            ) : !hasSubmittedSearch && searchQuery.length >= 2 ? (
              /* ── Suggestions while typing (no recent save) ── */
              <View className="px-4 pt-2">
                {isSuggesting ? (
                  <ActivityIndicator
                    size="small"
                    color="#194132"
                    style={{ marginTop: 20 }}
                  />
                ) : suggestions.length > 0 ? (
                  suggestions.map((s) => (
                    <TouchableOpacity
                      key={s}
                      className="flex-row items-center py-3.5 border-b border-gray-50 dark:border-[#2c2c2e]"
                      activeOpacity={0.7}
                      onPress={() => handleSubmitSearch(s)}
                    >
                      <Ionicons
                        name="search-outline"
                        size={17}
                        color={theme.textFaint}
                      />
                      <Text className="flex-1 ml-3 text-sm text-gray-700 dark:text-[#ebebf5]">
                        {s}
                      </Text>
                      {/* Diagonal arrow = fill search bar with this term */}
                      <TouchableOpacity
                        onPress={() => {
                          setSearchQuery(s);
                          handleSearch(s);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name="arrow-up-outline"
                          size={16}
                          color="#d1d5db"
                          style={{ transform: [{ rotate: "45deg" }] }}
                        />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  ))
                ) : (
                  /* No suggestions — offer direct search */
                  <TouchableOpacity
                    className="flex-row items-center py-3.5"
                    activeOpacity={0.7}
                    onPress={() => handleSubmitSearch(searchQuery)}
                  >
                    <Ionicons
                      name="search-outline"
                      size={17}
                      color={theme.textFaint}
                    />
                    <Text className="flex-1 ml-3 text-sm text-gray-700 dark:text-[#ebebf5]">
                      Search for &quot;
                      <Text className="font-semibold">{searchQuery}</Text>&quot;
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              /* ── Default: Recent searches (up to 5) ── */
              <View className="px-4 pt-4">
                {recentSearches.length > 0 ? (
                  <>
                    <Text className="text-sm font-semibold text-gray-700 dark:text-[#ebebf5] mb-2">
                      Recent
                    </Text>
                    {recentSearches.slice(0, 5).map((s) => (
                      <TouchableOpacity
                        key={s}
                        className="flex-row items-center py-3 border-b border-gray-50 dark:border-[#2c2c2e]"
                        activeOpacity={0.7}
                        onPress={() => handleSubmitSearch(s)}
                      >
                        {/* Clock icon on left */}
                        <Ionicons
                          name="time-outline"
                          size={18}
                          color={theme.textFaint}
                        />
                        <Text className="flex-1 ml-3 text-sm text-gray-700 dark:text-[#ebebf5]">
                          {s}
                        </Text>
                        {/* Diagonal arrow on right (tap to fill the search bar) */}
                        <TouchableOpacity
                          onPress={() => {
                            setSearchQuery(s);
                            handleSearch(s);
                          }}
                          hitSlop={{ top: 8, bottom: 8, left: 12, right: 8 }}
                        >
                          <Ionicons
                            name="arrow-up-outline"
                            size={16}
                            color="#9ca3af"
                            style={{ transform: [{ rotate: "45deg" }] }}
                          />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : (
                  <View className="items-center justify-center py-12">
                    <View className="w-20 h-20 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center mb-4">
                      <Ionicons name="search" size={36} color="#d1d5db" />
                    </View>
                    <Text className="text-lg font-semibold text-gray-800 dark:text-[#f2f2f7]">
                      Search Hain
                    </Text>
                    <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1">
                      Find people and recipes
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* ── Feed List ── */}
      <FlatList
        ref={feedListRef}
        onScrollBeginDrag={inoScrollStart}
        onMomentumScrollBegin={inoScrollStart}
        onScrollEndDrag={inoScrollEnd}
        onMomentumScrollEnd={inoScrollEnd}
        data={posts}
        renderItem={renderFeedRow}
        extraData={showAds}
        keyExtractor={(item) => item.id}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={seenViewabilityConfig}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          // The native spinner is made invisible; the centred feed loader
          // (useAppLoading("feedRefresh") above) shows in its place.
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={["transparent"]}
            progressBackgroundColor="transparent"
            tintColor="transparent"
          />
        }
        ListHeaderComponent={
          // Create-post shortcut — first row of the list, so it scrolls away
          // with the posts instead of hiding/reappearing as you scroll.
          <View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingHorizontal: 16,
                paddingTop: 8,
                paddingBottom: 12,
              }}
            >
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() =>
                  (navigation as any).getParent()?.navigate("ProfileTab")
                }
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  backgroundColor: theme.bgSubtle,
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                {currentUser?.profile_image_url ? (
                  <Image
                    source={{ uri: currentUser.profile_image_url }}
                    style={{ width: "100%", height: "100%" }}
                    resizeMode="cover"
                  />
                ) : (
                  <Ionicons name="person" size={26} color="#9ca3af" />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => navigation.navigate("CreatePost")}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    backgroundColor: theme.bgSubtle,
                    borderRadius: 24,
                    paddingHorizontal: 20,
                    paddingVertical: 16,
                  }}
                >
                  <Text className="text-base font-montserrat text-gray-400 dark:text-[#8e8e93]">
                    What&apos;s today&apos;s meals?
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
            <View className="h-px bg-gray-100 dark:bg-[#2c2c2e]" />
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <SkeletonPosts count={2} />
          ) : (
            <View className="items-center justify-center py-24 px-8">
              <Ionicons name="people-outline" size={48} color="#d1d5db" />
              <Text className="text-base font-semibold text-gray-500 dark:text-[#8e8e93] mt-4 text-center">
                No posts yet
              </Text>
              <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-2 text-center leading-6">
                Follow people to see their posts here
              </Text>
            </View>
          )
        }
        onEndReached={() => {
          if (hasMore && !isLoadingMore) loadMorePosts();
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          isLoadingMore ? (
            <View className="py-6 items-center">
              <ActivityIndicator size="small" color="#194132" />
            </View>
          ) : !hasMore && posts.length > 0 ? (
            <View className="py-6 items-center">
              <Text className="text-xs text-gray-300 dark:text-[#636366]">
                You&apos;re all caught up
              </Text>
            </View>
          ) : null
        }
        removeClippedSubviews={true}
        maxToRenderPerBatch={5}
        windowSize={5}
        initialNumToRender={5}
      />

      {/* ── Comments Modal ── */}
      <CommentModal
        visible={showComments}
        onClose={() => setShowComments(false)}
        post={selectedPost}
        currentUser={currentUser}
        onCommentsCountChange={(postId, count) => {
          useFeedStore.setState((state) => ({
            posts: state.posts.map((p) =>
              p.id === postId ? { ...p, commentsCount: count } : p,
            ),
          }));
        }}
      />

      {/* ── Post Options Bottom Sheet ── */}
      <SheetModal
        visible={!!activeDropdown}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveDropdown(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setActiveDropdown(null)}
        >
          <SheetSlide className="absolute bottom-0 left-0 right-0 bg-white dark:bg-[#1c1c1e] rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 dark:bg-[#3a3a3c] rounded-full self-center mt-3 mb-4" />
            {activeDropdown && (
              <Text className="text-xs text-gray-400 dark:text-[#8e8e93] px-5 mb-3 uppercase tracking-widest font-medium">
                {activeDropdown.title || "Post options"}
              </Text>
            )}

            {activeDropdown && isOwnPost(activeDropdown.user.id) ? (
              /* ── OWNER ACTIONS ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                  onPress={() => {
                    const post = activeDropdown;
                    setActiveDropdown(null);
                    setTimeout(() => openEditModal(post), 300);
                  }}
                >
                  <View
                    className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                  >
                    <Image
                      source={require("../../../assets/images/edit-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">
                      Edit Post
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      {(activeDropdown.ingredients?.length ?? 0) > 0 ||
                      (activeDropdown.instructions?.length ?? 0) > 0 ||
                      (activeDropdown.steps?.length ?? 0) > 0
                        ? "Edit title, caption, ingredients & steps"
                        : "Edit your caption"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                  onPress={() => {
                    setShowPrivacyPicker(true);
                  }}
                >
                  <View
                    className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                  >
                    <Image
                      source={require("../../../assets/images/eye-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">
                      Change Privacy
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5 capitalize">
                      Currently: {activeDropdown.visibility ?? "public"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4"
                  onPress={() => {
                    setShowDeleteConfirm(true);
                  }}
                >
                  <View
                    className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                  >
                    <Image
                      source={require("../../../assets/images/trash-xmark-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-red-500">
                      Delete Post
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      This cannot be undone
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              /* ── VIEWER ACTIONS ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                  onPress={() => openReportModal("post")}
                >
                  <View
                    className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                    style={{ backgroundColor: "#fee2e2" }}
                  >
                    <Ionicons name="flag-outline" size={20} color="#dc2626" />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">
                      Report Post
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      Report this post
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                  onPress={() => openReportModal("user")}
                >
                  <View
                    className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                    style={{ backgroundColor: "#ffedd5" }}
                  >
                    <Ionicons name="person-remove-outline" size={20} color="#f97316" />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">
                      Report User
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      Report {activeDropdown?.user.name}
                    </Text>
                  </View>
                </TouchableOpacity>

                {activeDropdown?.user.followStatus === "none" ? (
                  <TouchableOpacity
                    className="flex-row items-center px-5 py-4"
                    onPress={() => {
                      const target = activeDropdownRef.current;
                      setActiveDropdown(null);
                      if (target) toggleFollow(target.user.id);
                    }}
                  >
                    <View
                      className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                      style={{ backgroundColor: "#EEF8F5" }}
                    >
                      <Ionicons name="person-add-outline" size={20} color="#194132" />
                    </View>
                    <View>
                      <Text className="font-semibold text-primary-700">
                        Follow
                      </Text>
                      <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                        Follow {activeDropdown?.user.name}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    className="flex-row items-center px-5 py-4"
                    onPress={handleUnfollow}
                  >
                    <View
                      className="w-10 h-10 rounded-2xl items-center justify-center mr-3"
                      style={{ backgroundColor: theme.bgSubtle }}
                    >
                      <Ionicons name="person-outline" size={20} color={theme.textSecondary} />
                    </View>
                    <View>
                      <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">
                        Unfollow
                      </Text>
                      <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                        Stop seeing {activeDropdown?.user.name}&apos;s posts
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}
              </>
            )}

            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 dark:bg-[#2c2c2e] items-center"
              onPress={() => setActiveDropdown(null)}
            >
              <Text className="font-semibold text-gray-600 dark:text-[#ebebf5]">
                Cancel
              </Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Privacy Picker Modal ── */}
      <SheetModal
        visible={showPrivacyPicker}
        animationType="slide"
        transparent
        onRequestClose={() => setShowPrivacyPicker(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setShowPrivacyPicker(false)}
        >
          <SheetSlide className="absolute bottom-0 left-0 right-0 bg-white dark:bg-[#1c1c1e] rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 dark:bg-[#3a3a3c] rounded-full self-center mt-3 mb-2" />
            <View className="px-5 py-3 border-b border-gray-100 dark:border-[#2c2c2e]">
              <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7]">
                Change Privacy
              </Text>
              <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                Who can see this post?
              </Text>
            </View>
            {(["public", "followers", "private"] as const).map((v) => {
              const icons = {
                public: "globe-outline",
                followers: "people-outline",
                private: "lock-closed-outline",
              } as const;
              const labels = {
                public: "Public",
                followers: "Followers only",
                private: "Only me",
              };
              const descs = {
                public: "Anyone can see this post",
                followers: "Only your accepted followers",
                private: "Only visible to you",
              };
              const isCurrent =
                activeDropdown?.visibility === v ||
                (!activeDropdown?.visibility && v === "public");
              return (
                <TouchableOpacity
                  key={v}
                  className="flex-row items-center px-5 py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                  onPress={() => handleUpdateVisibility(v)}
                  disabled={updatingPrivacy}
                >
                  <View
                    className={`w-10 h-10 rounded-2xl items-center justify-center mr-3 ${isCurrent ? "bg-primary-50" : "bg-gray-100 dark:bg-[#2c2c2e]"}`}
                  >
                    {updatingPrivacy && isCurrent ? (
                      <ActivityIndicator size="small" color="#194132" />
                    ) : (
                      <Ionicons
                        name={icons[v]}
                        size={20}
                        color={isCurrent ? "#194132" : "#9ca3af"}
                      />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text
                      className={`font-semibold ${isCurrent ? "text-primary-800" : "text-gray-800 dark:text-[#f2f2f7]"}`}
                    >
                      {labels[v]}
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      {descs[v]}
                    </Text>
                  </View>
                  {isCurrent && (
                    <Ionicons name="checkmark" size={18} color="#194132" />
                  )}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 dark:bg-[#2c2c2e] items-center"
              onPress={() => setShowPrivacyPicker(false)}
            >
              <Text className="font-semibold text-gray-600 dark:text-[#ebebf5]">
                Cancel
              </Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Delete Confirmation Modal ── */}
      <Modal
        visible={showDeleteConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowDeleteConfirm(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.65)",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View className="bg-white dark:bg-[#1c1c1e] rounded-3xl p-6 w-full">
            <View
              className="w-14 h-14 rounded-full items-center justify-center self-center mb-4"
              style={{ backgroundColor: "#fef2f2" }}
            >
              <Image
                source={require("../../../assets/images/trash-xmark-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text className="text-lg font-bold text-gray-900 dark:text-[#f2f2f7] text-center">
              Delete Post?
            </Text>
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] text-center mt-2 leading-5">
              This will permanently remove the post
              {activeDropdown &&
              ((activeDropdown.ingredients?.length ?? 0) > 0 ||
                (activeDropdown.instructions?.length ?? 0) > 0 ||
                (activeDropdown.steps?.length ?? 0) > 0)
                ? " and its recipe"
                : ""}
              . This cannot be undone.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-gray-100 dark:bg-[#2c2c2e] items-center"
                onPress={() => setShowDeleteConfirm(false)}
                disabled={deletingPost}
              >
                <Text className="font-semibold text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-red-500 items-center"
                onPress={confirmDelete}
                disabled={deletingPost}
              >
                {deletingPost ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text className="font-semibold text-white">Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Block Confirmation Modal ── */}
      <Modal
        visible={showBlockConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowBlockConfirm(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.65)",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <View className="bg-white dark:bg-[#1c1c1e] rounded-3xl p-6 w-full">
            <View
              className="w-14 h-14 rounded-full items-center justify-center self-center mb-4"
              style={{ backgroundColor: "#fff7ed" }}
            >
              <Image
                source={require("../../../assets/images/user-forbidden-alt-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text className="text-lg font-bold text-gray-900 dark:text-[#f2f2f7] text-center">
              Block {activeDropdownRef.current?.user.name}?
            </Text>
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] text-center mt-2 leading-5">
              Their posts will no longer appear in your feed. You can unblock
              them later from your settings.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-gray-100 dark:bg-[#2c2c2e] items-center"
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
              >
                <Text className="font-semibold text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl items-center"
                style={{ backgroundColor: "#f97316" }}
                onPress={confirmBlock}
                disabled={blockingUser}
              >
                {blockingUser ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text className="font-semibold text-white">Block</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Edit Post Modal ── */}
      <SheetModal
        visible={showEditModal}
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={() => setShowEditModal(false)}>
        <SafeAreaView
          className="flex-1 bg-white dark:bg-[#0f0f0f]"
          edges={[]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={{ flex: 1 }}
          >
            {/* Header */}
            <View className="flex-row items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-[#2c2c2e]">
              <TouchableOpacity
                onPress={() => setShowEditModal(false)}
                disabled={savingEdit}
              >
                <Text className="text-base text-gray-400 dark:text-[#8e8e93]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7]">
                Edit Post
              </Text>
              <TouchableOpacity onPress={saveEdit} disabled={savingEdit}>
                {savingEdit ? (
                  <ActivityIndicator size="small" color="#194132" />
                ) : (
                  <Text className="text-base font-semibold text-primary-800">
                    Save
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              {/* ── Media Section ── */}
              <View className="px-5 pt-5 pb-4">
                <Text className="text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider mb-3">
                  Media
                </Text>
                {editMedia !== null ? (
                  <View>
                    {/* Preview */}
                    <View style={{ borderRadius: 16, overflow: "hidden" }}>
                      {(() => {
                        const post = activeDropdownRef.current;
                        const isVideo =
                          editMedia === "keep"
                            ? !post?.image && !!post?.video
                            : (editMedia as { uri: string; type: string })
                                .type === "video";
                        const uri =
                          editMedia === "keep"
                            ? post?.image || post?.video || ""
                            : (editMedia as { uri: string }).uri;
                        return isVideo ? (
                          <View
                            style={{
                              height: 180,
                              backgroundColor: theme.bgSubtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <View
                              style={{
                                width: 52,
                                height: 52,
                                borderRadius: 26,
                                backgroundColor: "#194132",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Ionicons name="play" size={22} color="white" />
                            </View>
                            <Text
                              style={{
                                fontSize: 13,
                                color: theme.textFaint,
                                marginTop: 8,
                              }}
                            >
                              Video
                            </Text>
                          </View>
                        ) : (
                          <Image
                            source={{ uri }}
                            style={{ width: "100%", height: 180 }}
                            resizeMode="cover"
                          />
                        );
                      })()}
                    </View>
                    <View className="flex-row gap-2 mt-3">
                      {/* Change */}
                      <TouchableOpacity
                        className="flex-1 flex-row items-center justify-center py-2.5 rounded-2xl bg-gray-100 dark:bg-[#2c2c2e]"
                        onPress={pickEditMedia}
                        disabled={savingEdit}
                      >
                        <Ionicons
                          name="swap-horizontal-outline"
                          size={16}
                          color={theme.textSecondary}
                        />
                        <Text className="text-sm font-medium text-gray-700 dark:text-[#ebebf5] ml-1.5">
                          Change
                        </Text>
                      </TouchableOpacity>
                      {/* Remove */}
                      <TouchableOpacity
                        className="flex-1 flex-row items-center justify-center py-2.5 rounded-2xl bg-red-50"
                        onPress={() => setEditMedia(null)}
                        disabled={savingEdit}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={16}
                          color="#ef4444"
                        />
                        <Text className="text-sm font-medium text-red-500 ml-1.5">
                          Remove
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  /* No media — show add button */
                  <TouchableOpacity
                    className="border-2 border-dashed border-gray-200 dark:border-[#3a3a3c] rounded-2xl items-center justify-center py-8"
                    onPress={pickEditMedia}
                    disabled={savingEdit}
                  >
                    <Ionicons
                      name="image-outline"
                      size={28}
                      color={theme.textFaint}
                    />
                    <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-2">
                      Add Photo or Video
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <View className="h-px bg-gray-100 dark:bg-[#2c2c2e] mx-5 mb-1" />

              {/* Recipe post fields */}
              {activeDropdownRef.current &&
              ((activeDropdownRef.current.ingredients?.length ?? 0) > 0 ||
                (activeDropdownRef.current.instructions?.length ?? 0) > 0 ||
                (activeDropdownRef.current.steps?.length ?? 0) > 0) ? (
                <>
                  {/* Title */}
                  <View className="px-5 pt-5 pb-4">
                    <Text className="text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider mb-2">
                      Food Title
                    </Text>
                    <TextInput
                      value={editTitle}
                      onChangeText={setEditTitle}
                      placeholder="Recipe name"
                      placeholderTextColor={theme.textFaint}
                      style={{
                        fontSize: 20,
                        color: theme.text,
                        paddingVertical: 4,
                      }}
                    />
                  </View>
                  <View className="h-px bg-gray-100 dark:bg-[#2c2c2e] mx-5" />

                  {/* Caption */}
                  <View className="px-5 pt-4 pb-4">
                    <Text className="text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider mb-2">
                      Caption
                    </Text>
                    <TextInput
                      value={editDescription}
                      onChangeText={setEditDescription}
                      placeholder="What makes this dish special?"
                      placeholderTextColor={theme.textFaint}
                      multiline
                      textAlignVertical="top"
                      style={{
                        fontSize: 15,
                        color: theme.text,
                        lineHeight: 24,
                        minHeight: 80,
                      }}
                    />
                  </View>
                  <View className="h-px bg-gray-100 dark:bg-[#2c2c2e] mx-5" />

                  {/* Ingredients */}
                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text className="text-base font-semibold text-gray-800 dark:text-[#f2f2f7]">
                        Ingredients
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setEditIngredients((p) => [
                            ...p,
                            { name: "", amount: "" },
                          ])
                        }
                        className="flex-row items-center"
                      >
                        <Ionicons name="add" size={18} color="#194132" />
                        <Text className="text-sm text-primary-800 font-medium ml-0.5">
                          Add
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {editIngredients.map((ing, idx) => (
                      <View key={idx} className="flex-row items-center py-2">
                        <View className="w-1.5 h-1.5 rounded-full bg-gray-300 dark:bg-[#3a3a3c] mr-4 shrink-0" />
                        <TextInput
                          value={ing.name}
                          onChangeText={(v) =>
                            setEditIngredients((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, name: v } : x,
                              ),
                            )
                          }
                          placeholder="Ingredient name"
                          placeholderTextColor={theme.textFaint}
                          style={{
                            flex: 1,
                            fontSize: 15,
                            color: theme.text,
                            paddingVertical: 6,
                          }}
                        />
                        <AmountInput
                          value={ing.amount}
                          onChangeText={(v) =>
                            setEditIngredients((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, amount: v } : x,
                              ),
                            )
                          }
                          placeholder="Amount"
                          placeholderTextColor={theme.textFaint}
                          style={{
                            width: 84,
                            fontSize: 14,
                            color: theme.textMuted,
                            textAlign: "right",
                            paddingVertical: 6,
                            marginRight: 12,
                          }}
                        />
                        <TouchableOpacity
                          onPress={() =>
                            setEditIngredients((p) =>
                              p.filter((_, i) => i !== idx),
                            )
                          }
                          disabled={editIngredients.length === 1}
                        >
                          <Ionicons
                            name="remove-circle-outline"
                            size={20}
                            color={
                              editIngredients.length === 1
                                ? "#e5e7eb"
                                : "#d1d5db"
                            }
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  {/* Steps */}
                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text className="text-base font-semibold text-gray-800 dark:text-[#f2f2f7]">
                        Steps
                      </Text>
                      <TouchableOpacity
                        onPress={() => setEditInstructions((p) => [...p, ""])}
                        className="flex-row items-center"
                      >
                        <Ionicons name="add" size={18} color="#194132" />
                        <Text className="text-sm text-primary-800 font-medium ml-0.5">
                          Add step
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {editInstructions.map((step, idx) => (
                      <View key={idx} className="flex-row items-start py-2">
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "700",
                            color: theme.textFaint,
                            minWidth: 22,
                            paddingTop: 8,
                            marginRight: 14,
                          }}
                        >
                          {idx + 1}
                        </Text>
                        <TextInput
                          value={step}
                          onChangeText={(v) =>
                            setEditInstructions((p) =>
                              p.map((x, i) => (i === idx ? v : x)),
                            )
                          }
                          placeholder={
                            idx === 0
                              ? "First, what do you do?"
                              : `Step ${idx + 1}...`
                          }
                          placeholderTextColor={theme.textFaint}
                          multiline
                          textAlignVertical="top"
                          style={{
                            flex: 1,
                            fontSize: 15,
                            color: theme.text,
                            lineHeight: 24,
                            paddingVertical: 6,
                            marginRight: 12,
                          }}
                        />
                        <TouchableOpacity
                          onPress={() =>
                            setEditInstructions((p) =>
                              p.filter((_, i) => i !== idx),
                            )
                          }
                          disabled={editInstructions.length === 1}
                          style={{ paddingTop: 8 }}
                        >
                          <Ionicons
                            name="remove-circle-outline"
                            size={20}
                            color={
                              editInstructions.length === 1
                                ? "#e5e7eb"
                                : "#d1d5db"
                            }
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                /* Simple post - caption only */
                <View className="px-5 pt-5">
                  <Text className="text-xs font-semibold text-gray-400 dark:text-[#8e8e93] uppercase tracking-wider mb-3">
                    Caption
                  </Text>
                  <TextInput
                    value={editDescription}
                    onChangeText={setEditDescription}
                    placeholder="Share a food memory, tip, or moment..."
                    placeholderTextColor={theme.textFaint}
                    multiline
                    textAlignVertical="top"
                    style={{
                      fontSize: 15,
                      color: theme.text,
                      lineHeight: 24,
                      minHeight: 120,
                    }}
                  />
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
        </SheetPage>
      </SheetModal>

      {/* ── Report Reason Modal ── */}
      <SheetModal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.65)",
            paddingTop: insets.top,
          }}
        >
          <SheetSlide
            style={{
              flex: 1,
              backgroundColor: theme.bgCard,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              overflow: "hidden",
            }}
          >
            <View className="w-10 h-1 bg-gray-200 dark:bg-[#3a3a3c] rounded-full self-center mt-3 mb-1" />
            {/* Header */}
            <View className="flex-row items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-[#2c2c2e]">
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons
                  name="arrow-back"
                  size={24}
                  color={theme.textSecondary}
                />
              </TouchableOpacity>
              <Text className="text-lg font-bold text-gray-900 dark:text-[#f2f2f7]">
                {reportType === "post" ? "Report Post" : "Report User"}
              </Text>
              <View style={{ width: 24 }} />
            </View>
            <Text className="text-base text-gray-500 dark:text-[#8e8e93] px-6 py-4">
              Why are you reporting this {reportType}?
            </Text>
            {/* Scrollable reasons */}
            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
            >
              {reportReasons.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  className="flex-row items-center justify-between px-6 border-b border-gray-50 dark:border-[#2c2c2e]"
                  style={{ paddingVertical: 18 }}
                  onPress={() => setSelectedReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]">
                      {reason.label}
                    </Text>
                    {reason.sublabel && (
                      <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1">
                        {reason.sublabel}
                      </Text>
                    )}
                  </View>
                  <View
                    className={`w-6 h-6 rounded-full border-2 items-center justify-center ${
                      selectedReason === reason.key
                        ? "border-primary-500 bg-primary-500"
                        : "border-gray-300 dark:border-[#3a3a3c]"
                    }`}
                  >
                    {selectedReason === reason.key && (
                      <Ionicons name="checkmark" size={14} color="white" />
                    )}
                  </View>
                </TouchableOpacity>
              ))}
              {selectedReason === "other" && (
                <View
                  style={{
                    paddingHorizontal: 24,
                    paddingTop: 16,
                    paddingBottom: 8,
                  }}
                >
                  <TextInput
                    value={otherReasonText}
                    onChangeText={setOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{
                      borderWidth: 1,
                      borderColor: theme.border,
                      borderRadius: 14,
                      padding: 14,
                      fontSize: 15,
                      color: theme.text,
                      minHeight: 100,
                      lineHeight: 22,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      color: theme.textFaint,
                      textAlign: "right",
                      marginTop: 6,
                    }}
                  >
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            {/* Submit button */}
            <View
              style={{
                paddingHorizontal: 24,
                paddingVertical: 16,
                borderTopWidth: 1,
                borderTopColor: theme.borderSubtle,
              }}
            >
              <TouchableOpacity
                className={`py-4 rounded-2xl items-center ${
                  selectedReason &&
                  !(selectedReason === "other" && !otherReasonText.trim())
                    ? "bg-red-500"
                    : "bg-gray-100 dark:bg-[#2c2c2e]"
                }`}
                onPress={submitReport}
                disabled={
                  !selectedReason ||
                  submittingReport ||
                  (selectedReason === "other" && !otherReasonText.trim())
                }
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text
                    className={`text-base font-semibold ${
                      selectedReason &&
                      !(selectedReason === "other" && !otherReasonText.trim())
                        ? "text-white"
                        : "text-gray-400 dark:text-[#636366]"
                    }`}
                  >
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </SheetSlide>
        </View>
      </SheetModal>
      {/* ── Post Detail Modal ── */}
      <Modal
        visible={showPostDetail}
        animationType="slide"
        onRequestClose={() => setShowPostDetail(false)}
      >
        <SafeAreaView
          className="flex-1 bg-white dark:bg-[#0f0f0f]"
          edges={["top"]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={{ flex: 1 }}
          >
            {/* Header */}
            <View className="flex-row items-center px-4 py-3 border-b border-gray-100 dark:border-[#2c2c2e]">
              <TouchableOpacity
                onPress={() => setShowPostDetail(false)}
                className="p-1 -ml-1"
              >
                <Ionicons
                  name="arrow-back"
                  size={24}
                  color={theme.textSecondary}
                />
              </TouchableOpacity>
              <Text
                className="text-base font-bold text-gray-900 dark:text-[#f2f2f7] ml-3 flex-1"
                numberOfLines={1}
              >
                {detailPost?.title || "Post"}
              </Text>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 24 }}
            >
              {/* Hero image */}
              {detailPost?.image && (
                <Image
                  source={{ uri: detailPost.image }}
                  style={{ width: "100%", height: 300 }}
                  resizeMode="cover"
                />
              )}
              {!detailPost?.image && detailPost?.video && (
                <View
                  style={{
                    height: 300,
                    backgroundColor: theme.bgSubtle,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <View
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 32,
                      backgroundColor: "#194132",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Ionicons name="play" size={28} color="white" />
                  </View>
                  <Text
                    style={{
                      fontSize: 13,
                      color: theme.textFaint,
                      marginTop: 8,
                    }}
                  >
                    Video
                  </Text>
                </View>
              )}

              {/* User info */}
              {detailPost && (
                <View className="flex-row items-center px-5 pt-4 pb-2">
                  <View className="w-10 h-10 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden">
                    {detailPost.user.avatar ? (
                      <Image
                        source={{ uri: detailPost.user.avatar }}
                        className="w-full h-full"
                      />
                    ) : (
                      <Ionicons name="person" size={20} color="#9ca3af" />
                    )}
                  </View>
                  <View className="ml-3 flex-1">
                    <Text className="text-sm font-semibold text-gray-900 dark:text-[#f2f2f7]">
                      {detailPost.user.name}
                    </Text>
                    <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">
                      {formatTimeAgo(detailPost.createdAt)}
                    </Text>
                  </View>
                </View>
              )}

              {/* Engagement bar */}
              {detailPost && (
                <View className="flex-row items-center px-5 py-2">
                  <TouchableOpacity
                    className="flex-row items-center mr-6"
                    onPress={handleDetailLike}
                    activeOpacity={0.6}
                  >
                    <Ionicons
                      name={detailPost.isLiked ? "heart" : "heart-outline"}
                      size={24}
                      color={detailPost.isLiked ? "#ef4444" : "#9ca3af"}
                    />
                    <Text
                      className={`text-sm ml-1.5 ${detailPost.isLiked ? "text-red-400" : "text-gray-400 dark:text-[#8e8e93]"}`}
                    >
                      {formatCount(detailPost.likesCount)}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    className="flex-row items-center mr-6"
                    activeOpacity={0.6}
                    onPress={() => detailCommentInputRef.current?.focus()}
                  >
                    <Ionicons
                      name="chatbubble-outline"
                      size={22}
                      color="#9ca3af"
                    />
                    <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-1.5">
                      {formatCount(detailPost.commentsCount)}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.6}
                    onPress={() => detailPost && handleOpenShare(detailPost)}
                  >
                    <Ionicons name="share-outline" size={22} color="#9ca3af" />
                  </TouchableOpacity>
                  <View className="flex-1" />
                  <TouchableOpacity
                    onPress={handleDetailBookmark}
                    activeOpacity={0.6}
                  >
                    <Ionicons
                      name={
                        detailPost.isBookmarked
                          ? "bookmark"
                          : "bookmark-outline"
                      }
                      size={22}
                      color={detailPost.isBookmarked ? "#194132" : "#9ca3af"}
                    />
                  </TouchableOpacity>
                </View>
              )}

              <View className="h-px bg-gray-100 dark:bg-[#2c2c2e] mx-5 mt-1" />

              {/* Title */}
              {detailPost?.title && (
                <Text className="px-5 pt-5 text-2xl font-bold text-gray-900 dark:text-[#f2f2f7]">
                  {detailPost.title}
                </Text>
              )}

              {/* Tags */}
              {detailPost?.tags && detailPost.tags.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    paddingHorizontal: 20,
                    paddingTop: 10,
                    paddingBottom: 2,
                  }}
                >
                  {detailPost.tags.map((tag, i) => (
                    <View
                      key={i}
                      className="bg-primary-50 px-4 py-1.5 rounded-full mr-2"
                    >
                      <Text className="text-sm font-medium text-primary-700">
                        {tag}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              )}

              {/* Caption */}
              {!!detailPost?.description && (
                <Text className="px-5 pt-3 text-base text-gray-800 dark:text-[#f2f2f7] leading-7">
                  {detailPost.description}
                </Text>
              )}

              {(() => {
                const rawIngredients = Array.isArray(detailPost?.ingredients)
                  ? detailPost!.ingredients
                  : [];
                const recipeIngredients = rawIngredients
                  .map((ing: any) => {
                    if (typeof ing === "string")
                      return { name: ing.trim(), amount: "" };
                    const name = String(
                      ing?.name ?? ing?.ingredient ?? "",
                    ).trim();
                    const raw = String(ing?.amount ?? ing?.qty ?? "").trim();
                    const unit = String(ing?.unit ?? "").trim();
                    const amount =
                      unit && raw.endsWith(unit)
                        ? raw
                        : [raw, unit].filter(Boolean).join(" ").trim();
                    return { name, amount };
                  })
                  .filter((i: any) => i.name.length > 0);

                const splitInstructionText = (text: string): string[] =>
                  text
                    .split(/\r?\n+/)
                    .map((line) =>
                      line
                        .replace(/^\s*(?:step\s*)?\d+[\.\)]\s*/i, "")
                        .replace(/^\s*[-*•]\s*/, "")
                        .trim(),
                    )
                    .filter(Boolean);

                const sourceArrays = [
                  Array.isArray(detailPost?.instructions)
                    ? detailPost!.instructions
                    : [],
                  Array.isArray(detailPost?.steps) ? detailPost!.steps : [],
                ];
                const recipeSteps = (() => {
                  for (const value of sourceArrays) {
                    const steps = value
                      .flatMap((s: any) =>
                        splitInstructionText(
                          typeof s === "string"
                            ? s
                            : String(s?.text ?? s?.step ?? s ?? "").trim(),
                        ),
                      )
                      .filter((s: string) => s.length > 0);
                    if (steps.length > 0) return steps;
                  }
                  return [];
                })();

                const postId = detailPost?.id ?? "";
                const ingOpen = expandedIngredients.has(postId);
                const stepsOpen = expandedSteps.has(postId);
                const detailIsRecipe =
                  detailPost?.postType === "recipe" ||
                  recipeIngredients.length > 0 ||
                  recipeSteps.length > 0;
                const stepsLabel = `${recipeSteps.length} ${recipeSteps.length === 1 ? "step" : "steps"}`;
                const toggleSet = (
                  set: Set<string>,
                  setFn: (v: Set<string>) => void,
                ) => {
                  const next = new Set(set);
                  next.has(postId) ? next.delete(postId) : next.add(postId);
                  setFn(next);
                };

                return (
                  <>
                    {/* Ingredients — collapsible */}
                    {detailIsRecipe && (
                      <View className="px-5 mt-6">
                        <TouchableOpacity
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingVertical: 6,
                          }}
                          onPress={() =>
                            toggleSet(
                              expandedIngredients,
                              setExpandedIngredients,
                            )
                          }
                          activeOpacity={0.7}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "flex-end",
                            }}
                          >
                            <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7]">
                              Ingredients
                            </Text>
                            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-2">
                              {`${recipeIngredients.length} ${recipeIngredients.length === 1 ? "ingredient" : "ingredients"}`}
                            </Text>
                          </View>
                          <Ionicons
                            name={ingOpen ? "chevron-up" : "chevron-down"}
                            size={20}
                            color={theme.text}
                          />
                        </TouchableOpacity>
                        {ingOpen &&
                          (recipeIngredients.length > 0 ? (
                            recipeIngredients.map((ing: any, i: number) => (
                              <View
                                key={i}
                                className="flex-row items-center py-3.5 border-b border-gray-50 dark:border-[#2c2c2e]"
                              >
                                <View
                                  className="w-2 h-2 rounded-full mr-4 shrink-0"
                                  style={{ backgroundColor: "#194132" }}
                                />
                                <Text className="text-base text-gray-900 dark:text-[#f2f2f7] flex-1">
                                  {ing.name}
                                </Text>
                                {!!ing.amount && (
                                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-2">
                                    {fmtAmount(ing.amount)}
                                  </Text>
                                )}
                              </View>
                            ))
                          ) : (
                            <Text className="text-base text-gray-400 dark:text-[#8e8e93] py-3.5">
                              No ingredients added yet.
                            </Text>
                          ))}
                      </View>
                    )}

                    {/* Steps — collapsible */}
                    {detailIsRecipe && (
                      <View className="px-5 mt-6">
                        <TouchableOpacity
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingVertical: 6,
                          }}
                          onPress={() =>
                            toggleSet(expandedSteps, setExpandedSteps)
                          }
                          activeOpacity={0.7}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "flex-end",
                              flex: 1,
                              paddingRight: 12,
                            }}
                          >
                            <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7]">
                              Steps
                            </Text>
                            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-2">
                              {stepsLabel}
                            </Text>
                          </View>
                          <Ionicons
                            name={stepsOpen ? "chevron-up" : "chevron-down"}
                            size={20}
                            color={theme.text}
                          />
                        </TouchableOpacity>
                        {stepsOpen &&
                          (recipeSteps.length > 0 ? (
                            recipeSteps.map((step: string, i: number) => (
                              <View
                                key={i}
                                className="flex-row items-start py-4 border-b border-gray-50 dark:border-[#2c2c2e]"
                              >
                                <View
                                  className="items-center justify-center rounded-full mr-4 shrink-0"
                                  style={{
                                    width: 28,
                                    height: 28,
                                    backgroundColor: "#e8f5f0",
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: "700",
                                      color: "#194132",
                                    }}
                                  >
                                    {i + 1}
                                  </Text>
                                </View>
                                <Text className="text-base text-gray-900 dark:text-[#f2f2f7] flex-1 leading-7 pt-0.5">
                                  {step}
                                </Text>
                              </View>
                            ))
                          ) : (
                            <Text className="text-base text-gray-400 dark:text-[#8e8e93] py-3.5">
                              No steps added yet.
                            </Text>
                          ))}
                      </View>
                    )}
                  </>
                );
              })()}

              {/* Comments */}
              <View className="px-5 mt-6">
                <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7] mb-4">
                  Comments
                  {detailPost?.commentsCount
                    ? ` (${detailPost.commentsCount})`
                    : ""}
                </Text>
                {loadingDetailComments ? (
                  <ActivityIndicator size="small" color="#194132" />
                ) : detailComments.length === 0 ? (
                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] text-center py-4">
                    No comments yet. Be the first!
                  </Text>
                ) : (
                  detailComments.map((comment) => (
                    <View
                      key={comment.id}
                      className="flex-row items-start mb-4"
                    >
                      <View className="w-8 h-8 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden mr-3 shrink-0">
                        {comment.user.avatar ? (
                          <Image
                            source={{ uri: comment.user.avatar }}
                            className="w-full h-full"
                          />
                        ) : (
                          <Ionicons name="person" size={16} color="#9ca3af" />
                        )}
                      </View>
                      <View className="flex-1 bg-gray-50 dark:bg-[#1c1c1e] rounded-2xl px-4 py-3">
                        <Text className="text-sm font-semibold text-gray-800 dark:text-[#f2f2f7] mb-1">
                          {comment.user.name}
                        </Text>
                        <Text className="text-sm text-gray-700 dark:text-[#ebebf5] leading-5">
                          {comment.content}
                        </Text>
                        <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-1.5">
                          {formatTimeAgo(comment.createdAt)}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>

            {/* Comment input — fixed at bottom */}
            <View className="flex-row items-center px-4 py-3 border-t border-gray-100 dark:border-[#2c2c2e]">
              <View className="w-8 h-8 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden mr-3 shrink-0">
                {currentUser?.profile_image_url ? (
                  <Image
                    source={{ uri: currentUser.profile_image_url }}
                    className="w-full h-full"
                  />
                ) : (
                  <Ionicons name="person" size={16} color="#9ca3af" />
                )}
              </View>
              <View className="flex-1 flex-row items-center bg-gray-100 dark:bg-[#2c2c2e] rounded-full px-4 py-2.5">
                <TextInput
                  ref={detailCommentInputRef}
                  value={detailNewComment}
                  onChangeText={setDetailNewComment}
                  placeholder="Add a comment..."
                  placeholderTextColor={theme.textFaint}
                  style={{ flex: 1, fontSize: 14, color: theme.text }}
                  returnKeyType="send"
                  onSubmitEditing={submitDetailComment}
                />
                {detailNewComment.trim().length > 0 && (
                  <TouchableOpacity
                    onPress={submitDetailComment}
                    disabled={submittingDetailComment}
                    style={{ marginLeft: 8 }}
                  >
                    {submittingDetailComment ? (
                      <ActivityIndicator size="small" color="#194132" />
                    ) : (
                      <Ionicons name="send" size={18} color="#194132" />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <ShareBottomSheet
        post={shareModalPost}
        visible={showShareModal}
        onDismiss={() => setShowShareModal(false)}
        onToast={showToast}
      />

      <MediaViewerModal
        visible={showMediaViewer}
        post={mediaViewerPost}
        onDismiss={() => setShowMediaViewer(false)}
        onLike={handleMediaLike}
        onComment={handleMediaComment}
        onBookmark={handleMediaBookmark}
        onShare={handleMediaShare}
      />
    </SafeAreaView>
  );
};

export default FeedScreen;
