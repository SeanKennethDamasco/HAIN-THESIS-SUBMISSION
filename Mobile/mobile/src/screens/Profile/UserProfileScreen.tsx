import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  Share,
  Animated,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp, useFocusEffect, useIsFocused } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { BlurTargetView, BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, ReportReason } from "../../api/feedApi";
import { useFeedStore } from "../../store/feedStore";
import { FeedStackParamList } from "../../navigation/types";
import { useAuthStore } from "../../store/authStore";
import CommentModal from "../../components/CommentModal";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";
import UserBadge from "../../components/UserBadge";
import { CircleIconButton, ProfileTopBar, ProfileInfo, ProfilePillButton, ProfilePostsSectionHeader, PROFILE_PANEL } from "../../components/ProfileHeader";
import { ProfilePhotoViewer } from "../../components/ProfilePhotoSheet";
import ProfilePostGridCard, { GRID_SIDE_PADDING, GRID_GAP } from "../../components/ProfilePostGridCard";
import { POST_REPORT_REASONS, USER_REPORT_REASONS } from "../../constants/reportReasons";
import { formatTimeAgo } from "../../utils/date";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import { SkeletonProfile } from "../../components/Skeleton";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
type UserProfileRouteProp = RouteProp<FeedStackParamList, "UserProfile">;

const UserProfileScreen = () => {
  const navigation = useNavigation();
  const route = useRoute<UserProfileRouteProp>();
  const { userId } = route.params;

  // ── Profile state ─────────────────────────────────────────────────────────
  const [guestProfile, setGuestProfile] = useState<{
    id: string;
    name: string;
    username?: string | null;
    bio?: string;
    avatar?: string;
    cover?: string | null;
    subscription_tier?: string | null;
  } | null>(null);

  const [stats, setStats] = useState({
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
  });

  const [followStatus, setFollowStatus] = useState<"none" | "pending" | "accepted">("none");
  const [followsYou, setFollowsYou] = useState(false);
  const [isFollowLoading, setIsFollowLoading] = useState(false);
  const [isRemovingFollower, setIsRemovingFollower] = useState(false);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  // "Recipes by …" sort / filter for the grid.
  const [postSort, setPostSort] = useState<"latest" | "popular" | "oldest" | "recipes">("latest");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Set when the profile couldn't be loaded at all — shown instead of an
  // empty "U / 0 followers" profile that looks like a real account.
  const [loadError, setLoadError] = useState<{ title: string; message: string } | null>(null);

  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());

  const { user: currentUser } = useAuthStore();
  // Opened your own profile here (e.g. from a comment): no Follow / report.
  const isSelf = !!currentUser?.user_id && currentUser.user_id === userId;

  // ── Collapsible header animation ──────────────────────────────────────────
  const scrollY = useRef(new Animated.Value(0)).current;
  const blurTargetRef = useRef<View>(null);
  const flatListRef = useRef<any>(null);
  const [profileInfoHeight, setProfileInfoHeight] = useState(0);
  const postsOpacity = useRef(new Animated.Value(0)).current;
  const headerMeasured = useRef(false);

  // ── Comment / Share / Media viewer state ─────────────────────────────────
  const [showComments, setShowComments]         = useState(false);
  const [selectedPost, setSelectedPost]         = useState<FeedPost | null>(null);
  const [showShareModal, setShowShareModal]     = useState(false);
  const [sharePost, setSharePost]               = useState<FeedPost | null>(null);
  const [showMediaViewer, setShowMediaViewer]   = useState(false);
  const [mediaViewerPost, setMediaViewerPost]   = useState<FeedPost | null>(null);
  // Tapping the profile picture or cover photo opens it full screen.
  const [photoViewer, setPhotoViewer]           = useState<"profile" | "cover" | null>(null);

  // ── Per-post options (three dots) ─────────────────────────────────────────
  const [postOptions, setPostOptions]           = useState<FeedPost | null>(null);
  const [showPostDeleteConfirm, setShowPostDeleteConfirm] = useState(false);
  const [deletingPost, setDeletingPost]         = useState(false);
  const [showPrivacyPicker, setShowPrivacyPicker] = useState(false);
  const [updatingPrivacy, setUpdatingPrivacy]   = useState(false);
  const insets = useSafeAreaInsets();
  // Floating dark glass top bar (same as your own profile): its height, and
  // white status bar icons while this screen shows.
  const [topBarHeight, setTopBarHeight] = useState(insets.top + 56);
  const isFocused = useIsFocused();

  const [showPostReportSheet, setShowPostReportSheet] = useState(false);
  const [postReportReason, setPostReportReason] = useState<ReportReason | "">("");
  const [postOtherReasonText, setPostOtherReasonText] = useState("");
  const [submittingPostReport, setSubmittingPostReport] = useState(false);

  // ── Options / Report / Block state ───────────────────────────────────────
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [togglingMute, setTogglingMute] = useState(false);

  // ── Data fetching ─────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    try {
      const [profile, userStats, userPosts] = await Promise.all([
        feedApi.getUserProfile(userId),
        feedApi.getUserStats(userId),
        feedApi.getUserPosts(userId),
      ]);
      setGuestProfile(profile);
      setLoadError(null);
      setStats({
        followersCount: userStats.followersCount,
        followingCount: userStats.followingCount,
        postsCount: userStats.postsCount,
      });
      setFollowStatus(userStats.followStatus);
      setFollowsYou(userStats.followsYou ?? false);
      setIsMuted(userStats.isMuted ?? false);
      setPosts(userPosts);
    } catch (err: any) {
      console.error("UserProfileScreen fetch error:", err);
      const status = err?.response?.status;
      if (status === 404 || status === 410) {
        setGuestProfile(null);
        setLoadError({
          title: "Profile not available",
          message: "This account may have been deleted or is no longer available.",
        });
      } else if (!err?.response) {
        setLoadError({
          title: "No connection",
          message: "We couldn't load this profile. Check your internet connection and try again.",
        });
      } else {
        setLoadError({
          title: "Couldn't load profile",
          message: "Something went wrong while loading this profile. Please try again.",
        });
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [userId]);

  const retryLoad = () => {
    setIsLoading(true);
    setLoadError(null);
    fetchData();
  };

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData])
  );

  // Sync follow button when feedStore changes (e.g. unfollow from a feed post)
  const feedPostUser = useFeedStore((s) => s.posts.find((p) => p.user.id === userId)?.user);
  const feedSuggestedUser = useFeedStore((s) => s.suggestedUsers.find((u) => u.id === userId));
  useEffect(() => {
    const storeUser = feedPostUser || feedSuggestedUser;
    if (!storeUser) return;
    setFollowStatus(storeUser.followStatus ?? "none");
  }, [feedPostUser, feedSuggestedUser]);

  // Fade posts in after header height is first measured so paddingTop is
  // already correct before any content becomes visible — prevents layout jump.
  useEffect(() => {
    if (profileInfoHeight > 0 && !headerMeasured.current) {
      headerMeasured.current = true;
      Animated.timing(postsOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }).start();
    }
  }, [profileInfoHeight]);

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchData();
  }, [fetchData]);

  // ── Follow / Unfollow ─────────────────────────────────────────────────────
  const handleFollowToggle = async () => {
    if (isFollowLoading) return;
    setIsFollowLoading(true);
    const prev = followStatus;
    if (prev === "accepted" || prev === "pending") {
      setFollowStatus("none");
      if (prev === "accepted") {
        setStats((s) => ({ ...s, followersCount: Math.max(0, s.followersCount - 1) }));
      }
      try {
        await feedApi.unfollowUser(userId);
        useFeedStore.setState((state) => ({
          posts: state.posts.map((p) =>
            p.user.id === userId
              ? { ...p, user: { ...p.user, isFollowing: false, followStatus: "none" } }
              : p
          ),
          suggestedUsers: state.suggestedUsers.map((u) =>
            u.id === userId ? { ...u, isFollowing: false, followStatus: "none" } : u
          ),
        }));
      } catch {
        setFollowStatus(prev);
        if (prev === "accepted") {
          setStats((s) => ({ ...s, followersCount: s.followersCount + 1 }));
        }
      }
    } else {
      setFollowStatus("pending");
      try {
        const result = await feedApi.followUser(userId);
        const newStatus = result.status as "none" | "pending" | "accepted";
        setFollowStatus(newStatus);
        useFeedStore.setState((state) => ({
          posts: state.posts.map((p) =>
            p.user.id === userId
              ? { ...p, user: { ...p.user, isFollowing: result.status === "accepted", followStatus: newStatus } }
              : p
          ),
          suggestedUsers: state.suggestedUsers.map((u) =>
            u.id === userId ? { ...u, isFollowing: result.status === "accepted", followStatus: newStatus } : u
          ),
        }));
      } catch {
        setFollowStatus("none");
      }
    }
    setIsFollowLoading(false);
  };

  // ── Remove follower ───────────────────────────────────────────────────────
  const handleRemoveFollower = async () => {
    if (isRemovingFollower) return;
    setShowOptionsMenu(false);
    setIsRemovingFollower(true);
    const prevFollowsYou = followsYou;
    const prevFollowersCount = stats.followersCount;
    setFollowsYou(false);
    setStats((s) => ({ ...s, followersCount: Math.max(0, s.followersCount - 1) }));
    try {
      await feedApi.removeFollower(userId);
    } catch {
      setFollowsYou(prevFollowsYou);
      setStats((s) => ({ ...s, followersCount: prevFollowersCount }));
      hainAlert("Error", "Could not remove follower.");
    } finally {
      setIsRemovingFollower(false);
    }
  };

  // ── Report user ───────────────────────────────────────────────────────────
  const handleSubmitReport = async () => {
    if (!reportReason || submittingReport) return;
    if (reportReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      await feedApi.reportUser(
        userId,
        reportReason as ReportReason,
        reportReason === "other" ? otherReasonText.trim() : undefined,
      );
      setShowReportModal(false);
      setReportReason("");
      setOtherReasonText("");
      hainAlert("Report Submitted", "Thank you for your report. We will review it shortly.");
    } catch (err: any) {
      const msg = err?.response?.data?.error || "Failed to submit report. Please try again.";
      hainAlert("Error", msg);
    } finally {
      setSubmittingReport(false);
    }
  };

  // ── Block user ────────────────────────────────────────────────────────────
  const handleBlockUser = async () => {
    if (blockingUser) return;
    setBlockingUser(true);
    try {
      await feedApi.blockUser(userId);
      setShowBlockConfirm(false);
      hainAlert("User Blocked", `${guestProfile?.name} has been blocked.`);
      navigation.goBack();
    } catch {
      hainAlert("Error", "Failed to block user. Please try again.");
    } finally {
      setBlockingUser(false);
    }
  };

  // ── Mute / Unmute user ────────────────────────────────────────────────────
  const handleToggleMute = async () => {
    if (togglingMute) return;
    const wasMuted = isMuted;
    setTogglingMute(true);
    setIsMuted(!wasMuted);
    setShowOptionsMenu(false);
    try {
      if (wasMuted) await feedApi.unmuteUser(userId);
      else await feedApi.muteUser(userId);
    } catch {
      setIsMuted(wasMuted);
      hainAlert("Error", "Failed to update mute status. Please try again.");
    } finally {
      setTogglingMute(false);
    }
  };

  // ── Share profile ─────────────────────────────────────────────────────────
  const handleShareProfile = async () => {
    setShowOptionsMenu(false);
    try {
      await Share.share({
        message: `Check out ${guestProfile?.name}'s profile on Hain!`,
      });
    } catch {}
  };

  // ── Post interaction helpers ──────────────────────────────────────────────
  const updatePost = useCallback((id: string, updater: (p: FeedPost) => FeedPost) => {
    setPosts((prev) => prev.map((p) => p.id === id ? updater(p) : p));
    setMediaViewerPost((prev) => prev?.id === id ? updater(prev) : prev);
  }, []);

  const handleLike = useCallback(async (post: FeedPost) => {
    const wasLiked = post.isLiked;
    updatePost(post.id, (p) => ({
      ...p,
      isLiked: !wasLiked,
      likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1,
    }));
    try {
      const result = wasLiked
        ? await feedApi.unlikePost(post.id)
        : await feedApi.likePost(post.id);
      updatePost(post.id, (p) => ({ ...p, isLiked: result.isLiked, likesCount: result.likesCount }));
    } catch {
      updatePost(post.id, (p) => ({ ...p, isLiked: wasLiked, likesCount: post.likesCount }));
    }
  }, [updatePost]);

  const handleBookmark = useCallback(async (post: FeedPost) => {
    const wasBookmarked = post.isBookmarked;
    updatePost(post.id, (p) => ({ ...p, isBookmarked: !wasBookmarked }));
    try {
      wasBookmarked
        ? await feedApi.removeBookmark(post.id)
        : await feedApi.bookmarkPost(post.id);
    } catch {
      updatePost(post.id, (p) => ({ ...p, isBookmarked: wasBookmarked }));
    }
  }, [updatePost]);

  // ── Media viewer callbacks ────────────────────────────────────────────────
  const handleMediaLike = useCallback(() => {
    if (!mediaViewerPost) return;
    handleLike(mediaViewerPost);
  }, [mediaViewerPost, handleLike]);

  const handleMediaBookmark = useCallback(() => {
    if (!mediaViewerPost) return;
    handleBookmark(mediaViewerPost);
  }, [mediaViewerPost, handleBookmark]);

  const handleMediaComment = useCallback(() => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => {
      setSelectedPost(mediaViewerPost);
      setShowComments(true);
    }, 200);
  }, [mediaViewerPost]);

  const handleMediaShare = useCallback(() => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => {
      setSharePost(mediaViewerPost);
      setShowShareModal(true);
    }, 200);
  }, [mediaViewerPost]);

  // ── Post three-dots handlers ──────────────────────────────────────────────
  const handleDeletePost = useCallback(async () => {
    if (!postOptions || deletingPost) return;
    setDeletingPost(true);
    try {
      await feedApi.deletePost(postOptions.id);
      setPosts((prev) => prev.filter((p) => p.id !== postOptions.id));
      setShowPostDeleteConfirm(false);
      setPostOptions(null);
    } catch {
      hainAlert("Error", "Could not delete post.");
    } finally {
      setDeletingPost(false);
    }
  }, [postOptions, deletingPost]);

  const handleUpdateVisibility = useCallback(async (v: "public" | "followers" | "private") => {
    if (!postOptions || updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await feedApi.updatePostVisibility(postOptions.id, v);
      updatePost(postOptions.id, (p) => ({ ...p, visibility: v }));
      setShowPrivacyPicker(false);
    } catch {
      hainAlert("Error", "Could not update privacy.");
    } finally {
      setUpdatingPrivacy(false);
    }
  }, [postOptions, updatingPrivacy, updatePost]);

  const handleUnfollowFromPost = useCallback(async () => {
    setPostOptions(null);
    const prevCount = stats.followersCount;
    setFollowStatus("none");
    setStats((s) => ({ ...s, followersCount: Math.max(0, s.followersCount - 1) }));
    try {
      await feedApi.unfollowUser(userId);
    } catch {
      setFollowStatus("accepted");
      setStats((s) => ({ ...s, followersCount: prevCount }));
      hainAlert("Error", "Could not unfollow.");
    }
  }, [userId, stats.followersCount]);

  const handleBlockFromPost = useCallback(async () => {
    setPostOptions(null);
    try {
      await feedApi.blockUser(userId);
      hainAlert("User Blocked", `${guestProfile?.name} has been blocked.`);
      navigation.goBack();
    } catch {
      hainAlert("Error", "Could not block user.");
    }
  }, [userId, guestProfile, navigation]);

  const handleSubmitPostReport = useCallback(async () => {
    if (!postOptions || !postReportReason || submittingPostReport) return;
    if (postReportReason === "other" && !postOtherReasonText.trim()) return;
    setSubmittingPostReport(true);
    try {
      await feedApi.reportPost(
        postOptions.id,
        postReportReason as ReportReason,
        postReportReason === "other" ? postOtherReasonText.trim() : undefined,
      );
      setShowPostReportSheet(false);
      setPostReportReason("");
      setPostOtherReasonText("");
      setPostOptions(null);
      hainAlert("Report Submitted", "Thank you. We will review it shortly.");
    } catch {
      hainAlert("Error", "Failed to submit report.");
    } finally {
      setSubmittingPostReport(false);
    }
  }, [postOptions, postOtherReasonText, postReportReason, submittingPostReport]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  const formatCount = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
    return n.toString();
  };

  const toggle = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  };

  const displayName   = guestProfile?.name ?? "";
  const displayBio    = guestProfile?.bio;
  const displayAvatar = guestProfile?.avatar;

  // ── Follow button config ──────────────────────────────────────────────────
  // Like Instagram: "Follow Back" when they follow you and you don't yet.
  const followLabel =
    followStatus === "accepted" ? "Following" :
    followStatus === "pending"  ? "Requested" :
    followsYou                  ? "Follow Back" : "Follow";

  // ── Post card ─────────────────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isCaptionExpanded = expandedCaptions.has(item.id);
    const isRecipePost = item.postType === "recipe" ||
      !!(item.ingredients && item.ingredients.length > 0) ||
      !!(item.instructions && item.instructions.length > 0) ||
      !!(item.steps && item.steps.length > 0);

    const UserHeader = (
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <View className="w-12 h-12 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
          {item.user.avatar ? (
            <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
          ) : (
            <Ionicons name="person" size={24} color="#9ca3af" />
          )}
        </View>
        <View className="flex-1 ml-3 justify-center">
          <View className="flex-row items-center">
            <Text className="text-base font-semibold text-primary-800">{item.user.name}</Text>
            <UserBadge subscriptionTier={item.user.subscription_tier} />
          </View>
          <View className="flex-row items-center mt-0.5">
            <Text className="text-sm text-gray-400">{formatTimeAgo(item.createdAt)}</Text>
            {item.visibility && (
              <>
                <View className="w-1 h-1 rounded-full bg-gray-300 mx-1.5" />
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
                <Text className="text-sm text-gray-400 ml-1 capitalize">{item.visibility}</Text>
              </>
            )}
          </View>
        </View>
        <TouchableOpacity
          onPress={() => setPostOptions(item)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.6}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    const Caption = !!item.description ? (
      <View className="px-5 mt-3">
        <Text className="text-base text-gray-900 leading-[26px]" numberOfLines={isCaptionExpanded ? undefined : 3}>
          {item.description}
        </Text>
        {!isCaptionExpanded && item.description.length > 120 && (
          <TouchableOpacity onPress={() => setExpandedCaptions(toggle(expandedCaptions, item.id))} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-primary-700 mt-1.5">See more</Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity onPress={() => setExpandedCaptions(toggle(expandedCaptions, item.id))} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-gray-400 mt-1.5">See less</Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    const openMedia = () => {
      setMediaViewerPost({ ...item });
      setShowMediaViewer(true);
    };

    const Media = item.image ? (
      <TouchableOpacity activeOpacity={0.92} onPress={openMedia} className="px-5 mt-4">
        <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
      </TouchableOpacity>
    ) : item.video ? (
      <TouchableOpacity activeOpacity={0.92} onPress={openMedia} className="px-5 mt-4">
        <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }} className="bg-gray-100 items-center justify-center">
          <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
            <Ionicons name="play" size={30} color="white" />
          </View>
          <Text className="text-sm text-gray-400 mt-2">Tap to play</Text>
        </View>
      </TouchableOpacity>
    ) : null;

    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity
          className="flex-row items-center mr-7"
          activeOpacity={0.6}
          onPress={() => handleLike(item)}
        >
          <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={24} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>{formatCount(item.likesCount)}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          className="flex-row items-center mr-7"
          activeOpacity={0.6}
          onPress={() => { setSelectedPost(item); setShowComments(true); }}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>
        <View className="flex-1" />
        <TouchableOpacity className="mr-6" activeOpacity={0.6} onPress={() => handleBookmark(item)}>
          <Ionicons name={item.isBookmarked ? "bookmark" : "bookmark-outline"} size={24} color={item.isBookmarked ? "#194132" : "#9ca3af"} />
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.6} onPress={() => { setSharePost(item); setShowShareModal(true); }}>
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    const goToRecipeDetail = () =>
      (navigation as any).navigate("RecipeDetail", { postId: item.id });

    // Recipe posts → title + media tap opens RecipeDetail
    if (isRecipePost) {
      return (
        <View className="bg-white">
          {UserHeader}
          {!!item.title && (
            <TouchableOpacity activeOpacity={0.75} onPress={goToRecipeDetail} className="px-5 mt-2 mb-2">
              <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>{item.title}</Text>
            </TouchableOpacity>
          )}
          {item.tags && item.tags.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 6 }}>
              {item.tags.map((tag, i) => (
                <View key={i} className="bg-primary-50 px-4 py-1.5 rounded-full mr-2">
                  <Text className="text-sm font-medium text-primary-700">{tag}</Text>
                </View>
              ))}
            </ScrollView>
          )}
          {Caption}
          {/* Recipe media → RecipeDetail */}
          {item.image ? (
            <TouchableOpacity activeOpacity={0.92} onPress={goToRecipeDetail} className="px-5 mt-4">
              <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
            </TouchableOpacity>
          ) : item.video ? (
            <TouchableOpacity activeOpacity={0.92} onPress={goToRecipeDetail} className="px-5 mt-4">
              <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }} className="bg-gray-100 items-center justify-center">
                <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                  <Ionicons name="play" size={30} color="white" />
                </View>
                <Text className="text-sm text-gray-400 mt-2">Tap to view recipe</Text>
              </View>
            </TouchableOpacity>
          ) : null}
          {EngagementBar}
          <View className="h-4" />
        </View>
      );
    }

    // Standard posts — media opens MediaViewerModal
    return (
      <View className="bg-white">
        {UserHeader}
        {Caption}
        {Media}
        {EngagementBar}
        <View className="h-4" />
      </View>
    );
  };

  const POST_SORT_OPTIONS = [
    { value: "latest" as const, label: "Latest" },
    { value: "popular" as const, label: "Popular" },
    { value: "oldest" as const, label: "Oldest" },
    { value: "recipes" as const, label: "Recipes only" },
  ];
  const time = (p: FeedPost) => new Date(p.createdAt).getTime() || 0;
  const isRecipe = (p: FeedPost) =>
    p.postType === "recipe" || !!(p.ingredients?.length || p.instructions?.length || p.steps?.length);
  const sortedPosts = useMemo(() => {
    const list = postSort === "recipes" ? posts.filter(isRecipe) : [...posts];
    if (postSort === "popular") {
      // Most liked first; comments count double since they take more effort.
      const score = (p: FeedPost) => (p.likesCount ?? 0) + 2 * (p.commentsCount ?? 0);
      return list.sort((a, b) => score(b) - score(a) || time(b) - time(a));
    }
    if (postSort === "oldest") return list.sort((a, b) => time(a) - time(b));
    return list.sort((a, b) => time(b) - time(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, postSort]);
  const firstName = (displayName || "").split(" ")[0] || displayName;

  // Grid tile — tap opens the post.
  const renderGridCard = ({ item }: { item: FeedPost }) => (
    <ProfilePostGridCard
      post={item}
      onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
      onLike={() => handleLike(item)}
    />
  );

  // ── Collapsible header interpolations ────────────────────────────────────
  // Use 1 as minimum to avoid invalid interpolation range when height is 0
  const h = profileInfoHeight || 1;
  const headerTranslate = scrollY.interpolate({
    inputRange: [0, h],
    outputRange: [0, -h],
    extrapolate: "clamp",
  });
  const headerOpacity = scrollY.interpolate({
    inputRange: [0, h * 0.6],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });

  // ── Loading ────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
        <SkeletonProfile />
      </SafeAreaView>
    );
  }

  // ── Error (nothing loaded) ────────────────────────────────────────────────
  if (loadError && !guestProfile) {
    return (
      <SafeAreaView className="flex-1 bg-white">
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.7} style={{ padding: 4, alignSelf: "flex-start" }}>
            <Ionicons name="chevron-back" size={26} color="#194132" />
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
            <Ionicons name="person-remove-outline" size={32} color="#9ca3af" />
          </View>
          <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827", textAlign: "center" }}>
            {loadError.title}
          </Text>
          <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginTop: 6, lineHeight: 20 }}>
            {loadError.message}
          </Text>
          <TouchableOpacity
            onPress={retryLoad}
            activeOpacity={0.85}
            style={{ marginTop: 20, backgroundColor: "#194132", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 32, flexDirection: "row", alignItems: "center", gap: 6 }}
          >
            <Ionicons name="refresh" size={18} color="#fff" />
            <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["left", "right", "bottom"]}>
      {isFocused && <StatusBar style="light" />}

      {/* Top bar: back · name · more options — dark frosted glass floating
          over the cover (and over posts as they scroll under it). */}
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 }}
        onLayout={(e) => {
          const height = Math.ceil(e.nativeEvent.layout.height);
          if (height > 0 && height !== topBarHeight) setTopBarHeight(height);
        }}
      >
        <BlurView
          intensity={55}
          tint="dark"
          blurTarget={blurTargetRef}
          blurMethod="dimezisBlurViewSdk31Plus"
          style={{ paddingTop: insets.top, backgroundColor: "rgba(10,20,15,0.35)" }}
        >
          <ProfileTopBar
            transparent
            lightText
            title={displayName}
            left={
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={{ padding: 6 }}
                accessibilityRole="button"
                accessibilityLabel="Back"
              >
                <Ionicons name="arrow-back" size={24} color="#fff" />
              </TouchableOpacity>
            }
            right={
              isSelf ? undefined : (
                <TouchableOpacity
                  onPress={() => setShowOptionsMenu(true)}
                  style={{ padding: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel="More options"
                >
                  <Ionicons name="ellipsis-vertical" size={22} color="#fff" />
                </TouchableOpacity>
              )
            }
          />
        </BlurView>
      </View>

      {/* Blur target: the frosted top bar blurs this content on Android too
          (iOS blurs whatever is behind it). */}
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1, overflow: "hidden", backgroundColor: PROFILE_PANEL }}>
        {/* Collapsible profile info */}
        <Animated.View
          style={{
            position: "absolute",
            top: 0, left: 0, right: 0,
            backgroundColor: PROFILE_PANEL,
            zIndex: 5,
            transform: [{ translateY: headerTranslate }],
            opacity: headerOpacity,
          }}
        >
          <View
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && h !== profileInfoHeight) setProfileInfoHeight(h);
            }}
          >
          <View>
            <ProfileInfo
              avatarUrl={displayAvatar}
              onAvatarPress={displayAvatar ? () => setPhotoViewer("profile") : undefined}
              cover={{
                url: guestProfile?.cover,
                onPress: guestProfile?.cover ? () => setPhotoViewer("cover") : undefined,
                topInset: topBarHeight,
              }}
              name={displayName}
              username={guestProfile?.username}
              subscriptionTier={guestProfile?.subscription_tier}
              bio={displayBio}
              followsYou={!isSelf && followsYou}
              footer={
                <ProfilePostsSectionHeader
                  title={`Recipes by ${firstName}`}
                  value={postSort}
                  options={POST_SORT_OPTIONS}
                  onChange={setPostSort}
                />
              }
              actions={
                isSelf ? (
                  <CircleIconButton
                    icon="create-outline"
                    label="Edit profile"
                    onPress={() => (navigation as any).navigate("ProfileTab", { screen: "Update" })}
                  />
                ) : (
                <>
                  <CircleIconButton
                    icon="paper-plane-outline"
                    label="Share profile"
                    onPress={handleShareProfile}
                  />
                  <ProfilePillButton
                    label={followLabel}
                    variant={followStatus === "none" ? "primary" : "outline"}
                    icon={
                      followStatus === "accepted" ? "checkmark" :
                      followStatus === "pending" ? "time-outline" : "person-add"
                    }
                    trailingIcon={followStatus === "accepted" ? "chevron-down" : undefined}
                    onPress={handleFollowToggle}
                    disabled={isFollowLoading}
                    loading={
                      isFollowLoading ? (
                        <ActivityIndicator size="small" color={followStatus === "none" ? "#fff" : "#194132"} />
                      ) : undefined
                    }
                  />
                </>
                )
              }
              stats={[
                {
                  label: "Followers",
                  value: formatCount(stats.followersCount),
                  onPress: () => (navigation as any).navigate("FollowersFollowing", { initialTab: "followers", userId, userName: displayName }),
                },
                {
                  label: "Following",
                  value: formatCount(stats.followingCount),
                  onPress: () => (navigation as any).navigate("FollowersFollowing", { initialTab: "following", userId, userName: displayName }),
                },
                {
                  label: "Posts",
                  value: formatCount(stats.postsCount),
                  onPress: () =>
                    flatListRef.current?.scrollToOffset({
                      offset: Math.max(0, profileInfoHeight - topBarHeight),
                      animated: true,
                    }),
                },
              ]}
            />
          </View>
          </View>
        </Animated.View>

        <Animated.View style={{ flex: 1, opacity: postsOpacity }}>
          <Animated.FlatList
            ref={flatListRef}
            data={sortedPosts}
            renderItem={renderGridCard}
            keyExtractor={(item) => item.id}
            // A fixed key so the list mounts fresh as a 2-column grid (React Native
            // can't switch numColumns on a list that is already on screen).
            key="profile-posts-grid-2"
            numColumns={2}
            columnWrapperStyle={{ gap: GRID_GAP, paddingHorizontal: GRID_SIDE_PADDING, marginBottom: GRID_GAP }}
            contentContainerStyle={{ paddingTop: profileInfoHeight + GRID_GAP, paddingBottom: 100 }}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { y: scrollY } } }],
              { useNativeDriver: true }
            )}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={onRefresh}
                colors={["#194132"]}
                tintColor="#194132"
                // Below the floating top bar, not behind it.
                progressViewOffset={topBarHeight}
              />
            }
            ListEmptyComponent={
              <View className="items-center justify-center py-16 px-8">
                <Ionicons name="document-text-outline" size={64} color="#d1d5db" />
                <Text className="text-lg font-semibold text-gray-400 mt-4 text-center">No posts yet</Text>
                <Text className="text-sm text-gray-300 mt-2 text-center">This user hasn&apos;t posted anything yet.</Text>
              </View>
            }
          />
        </Animated.View>
      </BlurTargetView>

      {/* ── Options Menu Modal ── */}
      <SheetModal
        visible={showOptionsMenu}
        animationType="slide"
        transparent
        onRequestClose={() => setShowOptionsMenu(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" }}
          activeOpacity={1}
          onPress={() => setShowOptionsMenu(false)}
        >
          <SheetSlide style={{ backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 40 }}>
            <View style={{ width: 40, height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 16 }} />

            {/* Report User */}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
              onPress={() => {
                setShowOptionsMenu(false);
                setReportReason("");
                setOtherReasonText("");
                setShowReportModal(true);
              }}
            >
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons name="flag-outline" size={22} color="#ef4444" />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Report User</Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>Report {displayName} to our team</Text>
              </View>
            </TouchableOpacity>

            {/* Remove Follower (only visible if they follow you) */}
            {followsYou && (
              <TouchableOpacity
                style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                onPress={handleRemoveFollower}
                disabled={isRemovingFollower}
              >
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                  {isRemovingFollower
                    ? <ActivityIndicator size="small" color="#374151" />
                    : <Ionicons name="person-remove-outline" size={22} color="#374151" />
                  }
                </View>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Remove Follower</Text>
                  <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>Remove {displayName} from your followers</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Mute / Unmute User */}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
              onPress={handleToggleMute}
              disabled={togglingMute}
            >
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                {togglingMute
                  ? <ActivityIndicator size="small" color="#374151" />
                  : <Ionicons name={isMuted ? "volume-high-outline" : "volume-mute-outline"} size={22} color="#374151" />
                }
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>{isMuted ? "Unmute" : "Mute"} User</Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>
                  {isMuted ? `Show ${displayName}'s posts in your feed again` : `Hide ${displayName}'s posts from your feed`}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Block User */}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
              onPress={() => {
                setShowOptionsMenu(false);
                setShowBlockConfirm(true);
              }}
            >
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons name="ban-outline" size={22} color="#f97316" />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Block User</Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>Block {displayName} from your feed</Text>
              </View>
            </TouchableOpacity>

          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Report Modal ── */}
      <SheetModal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => { setShowReportModal(false); setShowOptionsMenu(false); }}
      >
        {/* Keeps the reason box above the keyboard (iPhone and Android) */}
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", paddingTop: insets.top }}>
          <SheetSlide style={{ flex: 1, backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            {/* Header */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
              <TouchableOpacity onPress={() => { setShowReportModal(false); setShowOptionsMenu(false); }}>
                <Ionicons name="arrow-back" size={24} color="#374151" />
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Report User</Text>
              <View style={{ width: 24 }} />
            </View>
            <Text style={{ fontSize: 13, color: "#6b7280", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
              Why are you reporting {displayName}?
            </Text>
            {/* Reasons */}
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {USER_REPORT_REASONS.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => setReportReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>{reason.label}</Text>
                    {reason.sublabel ? (
                      <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 3 }}>{reason.sublabel}</Text>
                    ) : null}
                  </View>
                  <View style={{
                    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
                    borderColor: reportReason === reason.key ? "#194132" : "#d1d5db",
                    backgroundColor: reportReason === reason.key ? "#194132" : "transparent",
                    alignItems: "center", justifyContent: "center",
                  }}>
                    {reportReason === reason.key && <Ionicons name="checkmark" size={14} color="white" />}
                  </View>
                </TouchableOpacity>
              ))}
              {reportReason === "other" && (
                <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
                  <TextInput
                    value={otherReasonText}
                    onChangeText={setOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{ borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 14, fontSize: 15, color: "#111827", minHeight: 100, lineHeight: 22 }}
                  />
                  <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "right", marginTop: 6 }}>
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            {/* Submit */}
            <View style={{ paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#f3f4f6" }}>
              <TouchableOpacity
                onPress={handleSubmitReport}
                disabled={!reportReason || submittingReport || (reportReason === "other" && !otherReasonText.trim())}
                style={{
                  paddingVertical: 16, borderRadius: 16, alignItems: "center",
                  backgroundColor: (reportReason && !(reportReason === "other" && !otherReasonText.trim())) ? "#ef4444" : "#f3f4f6",
                }}
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "600", color: (reportReason && !(reportReason === "other" && !otherReasonText.trim())) ? "white" : "#9ca3af" }}>
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </SheetSlide>
        </KeyboardAvoidingView>
      </SheetModal>

      {/* ══ POST OPTIONS BOTTOM SHEET ══ */}
      <SheetModal
        visible={!!postOptions}
        animationType="slide"
        transparent
        onRequestClose={() => setPostOptions(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setPostOptions(null)}
        >
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 40, height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingVertical: 10, textTransform: "uppercase", letterSpacing: 0.8, fontWeight: "600" }}>
              {postOptions?.title || "Post options"}
            </Text>

            {postOptions && currentUser?.user_id === postOptions.user.id ? (
              /* ── OWN POST ── */
              <>
                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => {
                    const p = postOptions;
                    setPostOptions(null);
                    setTimeout(() => (navigation as any).navigate("RecipeDetail", { postId: p.id }), 300);
                  }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#e8f5f0", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="create-outline" size={20} color="#194132" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Edit Post</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>Edit title, caption, ingredients & steps</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => {
                    setPostOptions(null);
                    setTimeout(() => setShowPrivacyPicker(true), 300);
                  }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#f0f4ff", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="eye-outline" size={20} color="#6366f1" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Change Privacy</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1, textTransform: "capitalize" }}>
                      Currently: {postOptions?.visibility ?? "public"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14 }}
                  onPress={() => {
                    setPostOptions(null);
                    setTimeout(() => setShowPostDeleteConfirm(true), 300);
                  }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="trash-outline" size={20} color="#ef4444" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#ef4444" }}>Delete Post</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>This cannot be undone</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              /* ── OTHER USER'S POST ── */
              <>
                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => {
                    setPostOptions(null);
                    setPostReportReason("");
                    setPostOtherReasonText("");
                    setTimeout(() => setShowPostReportSheet(true), 300);
                  }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="flag-outline" size={20} color="#ef4444" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Report Post</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>Flag this post for review</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={handleUnfollowFromPost}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="person-remove-outline" size={20} color="#374151" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Unfollow</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>
                      Stop seeing {postOptions?.user.name}&apos;s posts
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14 }}
                  onPress={handleBlockFromPost}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    <Ionicons name="ban-outline" size={20} color="#f97316" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Block User</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>
                      Block {postOptions?.user.name} from your feed
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 16, backgroundColor: "#f3f4f6", alignItems: "center" }}
              onPress={() => setPostOptions(null)}
            >
              <Text style={{ fontWeight: "600", color: "#6b7280", fontSize: 15 }}>Cancel</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ══ DELETE CONFIRM ══ */}
      <Modal
        visible={showPostDeleteConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowPostDeleteConfirm(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: "white", borderRadius: 24, padding: 24, width: "100%", alignItems: "center" }}>
            <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
              <Ionicons name="trash-outline" size={26} color="#ef4444" />
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}>Delete Post?</Text>
            <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginTop: 8, lineHeight: 20 }}>
              This will permanently remove the post. This cannot be undone.
            </Text>
            <View style={{ flexDirection: "row", gap: 12, marginTop: 24, width: "100%" }}>
              <TouchableOpacity
                onPress={() => setShowPostDeleteConfirm(false)}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center" }}
              >
                <Text style={{ fontWeight: "600", color: "#374151" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleDeletePost}
                disabled={deletingPost}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#ef4444", alignItems: "center" }}
              >
                {deletingPost
                  ? <ActivityIndicator size="small" color="white" />
                  : <Text style={{ fontWeight: "600", color: "white" }}>Delete</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ══ PRIVACY PICKER ══ */}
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
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 40, height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            <View style={{ paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Change Privacy</Text>
              <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>Who can see this post?</Text>
            </View>
            {(["public", "followers", "private"] as const).map((v) => {
              const icons   = { public: "globe-outline", followers: "people-outline", private: "lock-closed-outline" } as const;
              const labels  = { public: "Public", followers: "Followers only", private: "Only me" };
              const descs   = { public: "Anyone can see this post", followers: "Only your accepted followers", private: "Only visible to you" };
              const isCurrent = postOptions?.visibility === v || (!postOptions?.visibility && v === "public");
              return (
                <TouchableOpacity
                  key={v}
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => handleUpdateVisibility(v)}
                  disabled={updatingPrivacy}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: isCurrent ? "#e8f5f0" : "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    {updatingPrivacy && isCurrent
                      ? <ActivityIndicator size="small" color="#194132" />
                      : <Ionicons name={icons[v]} size={20} color={isCurrent ? "#194132" : "#9ca3af"} />
                    }
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: isCurrent ? "#194132" : "#111827" }}>{labels[v]}</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>{descs[v]}</Text>
                  </View>
                  {isCurrent && <Ionicons name="checkmark" size={18} color="#194132" />}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 16, backgroundColor: "#f3f4f6", alignItems: "center" }}
              onPress={() => setShowPrivacyPicker(false)}
            >
              <Text style={{ fontWeight: "600", color: "#6b7280", fontSize: 15 }}>Cancel</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ══ REPORT POST SHEET ══ */}
      <SheetModal
        visible={showPostReportSheet}
        animationType="slide"
        transparent
        onRequestClose={() => setShowPostReportSheet(false)}
      >
        {/* Keeps the reason box above the keyboard (iPhone and Android) */}
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", paddingTop: insets.top }}>
          <SheetSlide style={{ flex: 1, backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
              <TouchableOpacity onPress={() => setShowPostReportSheet(false)}>
                <Ionicons name="arrow-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Report Post</Text>
              <View style={{ width: 22 }} />
            </View>
            <Text style={{ fontSize: 13, color: "#6b7280", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
              Why are you reporting this post?
            </Text>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {POST_REPORT_REASONS.map((r) => (
                <TouchableOpacity
                  key={r.key}
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => setPostReportReason(r.key)}
                >
                  <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: postReportReason === r.key ? "#194132" : "#d1d5db", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                    {postReportReason === r.key && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#194132" }} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>{r.label}</Text>
                    {r.sublabel ? <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>{r.sublabel}</Text> : null}
                  </View>
                </TouchableOpacity>
              ))}
              {postReportReason === "other" && (
                <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
                  <TextInput
                    value={postOtherReasonText}
                    onChangeText={setPostOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{ borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 12, fontSize: 14, color: "#111827", minHeight: 80, lineHeight: 22 }}
                  />
                  <Text style={{ fontSize: 11, color: "#9ca3af", textAlign: "right", marginTop: 4 }}>
                    {postOtherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            <View style={{ paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#f3f4f6" }}>
              <TouchableOpacity
                style={{
                  paddingVertical: 14,
                  borderRadius: 16,
                  backgroundColor: postReportReason && !(postReportReason === "other" && !postOtherReasonText.trim()) ? "#ef4444" : "#f3f4f6",
                  alignItems: "center",
                }}
                onPress={handleSubmitPostReport}
                disabled={!postReportReason || submittingPostReport || (postReportReason === "other" && !postOtherReasonText.trim())}
              >
                {submittingPostReport
                  ? <ActivityIndicator size="small" color="white" />
                  : <Text style={{ fontWeight: "600", fontSize: 15, color: postReportReason && !(postReportReason === "other" && !postOtherReasonText.trim()) ? "white" : "#9ca3af" }}>Submit Report</Text>
                }
              </TouchableOpacity>
            </View>
          </SheetSlide>
        </KeyboardAvoidingView>
      </SheetModal>

      {/* ── Comment Modal ── */}
      {selectedPost && (
        <CommentModal
          key={selectedPost.id}
          visible={showComments}
          onClose={() => setShowComments(false)}
          post={selectedPost}
          currentUser={currentUser}
          onCommentsCountChange={(postId, count) => {
            updatePost(postId, (p) => ({ ...p, commentsCount: count }));
          }}
        />
      )}

      {/* ── Share Bottom Sheet ── */}
      <ShareBottomSheet
        visible={showShareModal}
        post={sharePost}
        onDismiss={() => setShowShareModal(false)}
        onToast={() => {}}
      />

      {/* ── Media Viewer Modal (standard posts) ── */}
      <MediaViewerModal
        visible={showMediaViewer}
        post={mediaViewerPost}
        onDismiss={() => setShowMediaViewer(false)}
        onLike={handleMediaLike}
        onBookmark={handleMediaBookmark}
        onComment={handleMediaComment}
        onShare={handleMediaShare}
      />

      <ProfilePhotoViewer
        visible={photoViewer !== null}
        uri={photoViewer === "cover" ? guestProfile?.cover : displayAvatar}
        aspectRatio={photoViewer === "cover" ? 3 : 1}
        name={displayName}
        onClose={() => setPhotoViewer(null)}
      />

      {/* ── Block Confirm Modal ── */}
      <Modal
        visible={showBlockConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowBlockConfirm(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: "white", borderRadius: 24, padding: 28, width: "100%", alignItems: "center" }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
              <Ionicons name="ban-outline" size={28} color="#f97316" />
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827", marginBottom: 8 }}>
              Block {displayName}?
            </Text>
            <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginBottom: 24 }}>
              Their posts will no longer appear in your feed. You can unblock them later from settings.
            </Text>
            <View style={{ flexDirection: "row", gap: 12, width: "100%" }}>
              <TouchableOpacity
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center" }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleBlockUser}
                disabled={blockingUser}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f97316", alignItems: "center" }}
              >
                {blockingUser ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "600", color: "white" }}>Block</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default UserProfileScreen;
