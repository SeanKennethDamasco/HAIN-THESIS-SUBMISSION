import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  ScrollView,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import RecipeMetaRow from "../../components/recipe/RecipeMetaRow";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { FeedPost, feedApi } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";
import CommentModal from "../../components/CommentModal";
import InlineCommentsBlock from "../../components/InlineCommentsBlock";
import UserBadge from "../../components/UserBadge";

type PostFeedRouteProp = RouteProp<FeedStackParamList, "PostFeed">;
type Nav = NativeStackNavigationProp<FeedStackParamList>;

const PostFeedScreen = () => {
  const route      = useRoute<PostFeedRouteProp>();
  const navigation = useNavigation<Nav>();
  const {
    postId,
    commentId: highlightCommentId,
    parentCommentId,
    commentAncestorIds,
    openComments: shouldOpenComments,
    focusCommentInput,
    deletedCommentMessage,
    singlePostOnly,
    directLoad,
    moderationType,
    postStatus,
    adminRemarks,
  } = route.params;

  const { user: currentUser } = useAuthStore();
  const { toggleBookmark, toggleFollow } = useFeedStore();

  const [focalPost, setFocalPost]     = useState<FeedPost | null>(null);
  const [relatedPosts, setRelatedPosts] = useState<FeedPost[]>([]);
  const [isLoading, setIsLoading]     = useState(true);
  const listRef = useRef<FlatList<FeedPost> | null>(null);

  const [expandedCaptions,     setExpandedCaptions]     = useState<Set<string>>(new Set());
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(new Set());
  const [expandedSteps,       setExpandedSteps]       = useState<Set<string>>(new Set());

  // Comments modal
  const [showComments, setShowComments]           = useState(false);
  const [selectedPost, setSelectedPost]           = useState<FeedPost | null>(null);
  const [openedInitialComments, setOpenedInitialComments] = useState(false);
  const [activeHighlightCommentId, setActiveHighlightCommentId] = useState<string | null>(null);
  const [activeInlineCommentId, setActiveInlineCommentId] = useState<string | null>(null);

  // Share modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [sharePost, setSharePost]           = useState<FeedPost | null>(null);

  // Media viewer
  const [showMediaViewer, setShowMediaViewer]   = useState(false);
  const [mediaViewerPost, setMediaViewerPost]   = useState<FeedPost | null>(null);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      if (directLoad || moderationType) {
        const post = await feedApi.getPostById(postId);
        setFocalPost(post);
        setRelatedPosts([]);
      } else {
        const result = await feedApi.getRelatedPosts(postId);
        setFocalPost(result.focalPost);
        setRelatedPosts(singlePostOnly ? [] : result.relatedPosts);
      }
    } catch {
      Alert.alert("Error", "Could not load post.");
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [postId, navigation, singlePostOnly, directLoad, moderationType]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => {
    setOpenedInitialComments(false);
    setActiveHighlightCommentId(null);
    setActiveInlineCommentId(null);
  }, [postId, shouldOpenComments]);

  useEffect(() => {
    if (!shouldOpenComments || openedInitialComments || !focalPost) return;
    if (singlePostOnly) {
      setActiveInlineCommentId(highlightCommentId ?? null);
    } else {
      setSelectedPost(focalPost);
      setActiveHighlightCommentId(highlightCommentId ?? null);
      setShowComments(true);
    }
    setOpenedInitialComments(true);
  }, [focalPost, openedInitialComments, shouldOpenComments, highlightCommentId, singlePostOnly]);

  useEffect(() => {
    if (!singlePostOnly || !shouldOpenComments || !focalPost) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [singlePostOnly, shouldOpenComments, focalPost]);

  const allPosts = focalPost ? [focalPost, ...relatedPosts] : [];

  const formatTimeAgo = (dateString: string) => {
    const diff = Math.floor((Date.now() - new Date(dateString).getTime()) / 60000);
    if (diff < 1) return "Just now";
    if (diff < 60) return `${diff}m ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
    return `${Math.floor(diff / 1440)}d ago`;
  };

  const formatCount = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
    return n.toString();
  };

  const toggle = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (next.has(id)) { next.delete(id); } else { next.add(id); }
    return next;
  };

  const parseRecipeArray = (value: unknown): unknown[] => {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string" || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value.trim());
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return value.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
  };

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

  const normalizeIngredients = (value: unknown): { name: string; amount: string }[] =>
    parseRecipeArray(value)
      .map((ing: any) => {
        if (typeof ing === "string") return { name: ing.trim(), amount: "" };
        const name   = String(ing?.name ?? ing?.ingredient ?? "").trim();
        const raw    = String(ing?.amount ?? ing?.qty ?? "").trim();
        const unit   = String(ing?.unit ?? "").trim();
        const amount = (unit && raw.endsWith(unit)) ? raw : [raw, unit].filter(Boolean).join(" ").trim();
        return { name, amount };
      })
      .filter((i) => i.name.length > 0);

  const normalizeInstructions = (value: unknown): string[] =>
    parseRecipeArray(value)
      .flatMap((s: any) =>
        splitInstructionText(
          typeof s === "string"
            ? s
            : String(s?.text ?? s?.step ?? s ?? "").trim()
        )
      )
      .filter((s) => s.length > 0);

  const collectRecipeSteps = (...values: unknown[]): string[] => {
    for (const value of values) {
      const steps = normalizeInstructions(value);
      if (steps.length > 0) return steps;
    }
    return [];
  };

  const isOwnPost = (uid: string) => currentUser?.user_id === uid;
  const bannerType = moderationType || (postStatus ? "POST_ACCEPTED" : null);

  const ModerationBanner = () => {
    if (!bannerType || !focalPost) return null;

    const config = (() => {
      switch (bannerType) {
        case "POST_UNDER_REVIEW":
          return {
            icon: "time-outline" as const,
            label: "Under Review",
            message: "Your post is being reviewed by our admin team.",
            bg: "#fffbeb",
            iconColor: "#d97706",
            labelColor: "#92400e",
            messageColor: "#78350f",
          };
        case "POST_ACCEPTED":
          return {
            icon: "checkmark-circle" as const,
            label: "Post Approved",
            message: "Your post is now live and visible to the community.",
            bg: "#f0fdf4",
            iconColor: "#16a34a",
            labelColor: "#166534",
            messageColor: "#14532d",
          };
        case "POST_REJECTED":
          return {
            icon: "close-circle" as const,
            label: "Post Rejected",
            message: "Your post was rejected due to community guidelines.",
            bg: "#fff1f2",
            iconColor: "#dc2626",
            labelColor: "#991b1b",
            messageColor: "#7f1d1d",
          };
        case "POST_NEEDS_REVISION":
          return {
            icon: "warning" as const,
            label: "Needs Revision",
            message: "Please revise and resubmit your post.",
            bg: "#fff7ed",
            iconColor: "#ea580c",
            labelColor: "#9a3412",
            messageColor: "#7c2d12",
          };
        default:
          return null;
      }
    })();

    if (!config) return null;

    const hasRemarks = bannerType === "POST_NEEDS_REVISION" && adminRemarks?.trim();

    return (
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <View
          style={{
            backgroundColor: config.bg,
            borderRadius: 16,
            padding: 16,
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 12,
          }}
        >
          <Ionicons name={config.icon} size={22} color={config.iconColor} style={{ marginTop: 1 }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: "700", color: config.labelColor }}>
              {config.label}
            </Text>
            <Text style={{ fontSize: 13, color: config.messageColor, marginTop: 2, lineHeight: 19 }}>
              {config.message}
            </Text>
            {hasRemarks && (
              <View
                style={{
                  marginTop: 10,
                  backgroundColor: "#00000008",
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: "600", color: config.labelColor, marginBottom: 2 }}>
                  Admin Remarks
                </Text>
                <Text style={{ fontSize: 12, color: config.messageColor, lineHeight: 18 }}>
                  {adminRemarks!.trim()}
                </Text>
              </View>
            )}
          </View>
        </View>
      </View>
    );
  };

  // ── Update local post lists ──────────────────────────────────────────────
  const updateLocalPost = (postId: string, updater: (p: FeedPost) => FeedPost) => {
    setFocalPost((prev) => prev?.id === postId ? updater(prev) : prev);
    setRelatedPosts((prev) => prev.map((p) => p.id === postId ? updater(p) : p));
  };

  // ── Like handler (works even when post is not in feedStore) ──────────────
  const handleToggleLike = async (item: FeedPost) => {
    const id = item.id;
    const wasLiked = item.isLiked;
    // Optimistic update in local state
    updateLocalPost(id, (p) => ({
      ...p,
      isLiked: !wasLiked,
      likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1,
    }));
    try {
      const result = wasLiked
        ? await feedApi.unlikePost(id)
        : await feedApi.likePost(id);
      // Confirm with server values
      updateLocalPost(id, (p) => ({ ...p, isLiked: result.isLiked, likesCount: result.likesCount }));
      // Keep feedStore in sync if the post also lives there
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === id ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount } : p
        ),
      }));
    } catch {
      // Rollback on failure
      updateLocalPost(id, (p) => ({ ...p, isLiked: wasLiked, likesCount: item.likesCount }));
    }
  };

  // ── Comments ─────────────────────────────────────────────────────────────
  const openComments = (post: FeedPost) => {
    if (singlePostOnly) {
      listRef.current?.scrollToEnd({ animated: true });
      return;
    }
    setSelectedPost(post);
    setShowComments(true);
  };

  // ── Media viewer handlers ─────────────────────────────────────────────────
  const openMediaViewer = (post: FeedPost) => {
    setMediaViewerPost({ ...post });
    setShowMediaViewer(true);
  };

  const handleMediaLike = async () => {
    if (!mediaViewerPost) return;
    const id = mediaViewerPost.id;
    const wasLiked = mediaViewerPost.isLiked;
    // Immediate optimistic update
    setMediaViewerPost((p) => p ? {
      ...p,
      isLiked: !wasLiked,
      likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1,
    } : p);
    updateLocalPost(id, (p) => ({
      ...p,
      isLiked: !wasLiked,
      likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1,
    }));
    try {
      const result = wasLiked
        ? await feedApi.unlikePost(id)
        : await feedApi.likePost(id);
      // Confirm with server values
      setMediaViewerPost((p) => p ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount } : p);
      updateLocalPost(id, (p) => ({ ...p, isLiked: result.isLiked, likesCount: result.likesCount }));
      // Keep feedStore in sync (post may exist there too)
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === id ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount } : p
        ),
      }));
    } catch {
      // Rollback on failure
      setMediaViewerPost((p) => p ? {
        ...p,
        isLiked: wasLiked,
        likesCount: mediaViewerPost.likesCount,
      } : p);
      updateLocalPost(id, (p) => ({ ...p, isLiked: wasLiked, likesCount: mediaViewerPost.likesCount }));
    }
  };

  const handleMediaBookmark = async () => {
    if (!mediaViewerPost) return;
    const id = mediaViewerPost.id;
    const wasBookmarked = mediaViewerPost.isBookmarked;
    // Immediate optimistic update
    setMediaViewerPost((p) => p ? { ...p, isBookmarked: !wasBookmarked } : p);
    updateLocalPost(id, (p) => ({ ...p, isBookmarked: !wasBookmarked }));
    try {
      if (wasBookmarked) {
        await feedApi.removeBookmark(id);
      } else {
        await feedApi.bookmarkPost(id);
      }
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === id ? { ...p, isBookmarked: !wasBookmarked } : p
        ),
      }));
    } catch {
      // Rollback
      setMediaViewerPost((p) => p ? { ...p, isBookmarked: wasBookmarked } : p);
      updateLocalPost(id, (p) => ({ ...p, isBookmarked: wasBookmarked }));
    }
  };

  const handleMediaComment = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => openComments(mediaViewerPost), 200);
  };

  const handleMediaShare = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => {
      setSharePost(mediaViewerPost);
      setShowShareModal(true);
    }, 200);
  };

  // ── Render post card ──────────────────────────────────────────────────────
  const renderPostCard = ({ item, index }: { item: FeedPost; index: number }) => {
    const isCaptionExpanded = expandedCaptions.has(item.id);
    const isRecipePost      = item.postType === 'recipe' || !!(
      (item.ingredients && item.ingredients.length > 0) ||
      (item.instructions && item.instructions.length > 0) ||
      (item.steps && item.steps.length > 0)
    );
    const isOwn             = isOwnPost(item.user.id);
    const isFocal           = index === 0;

    const UserHeader = (
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <TouchableOpacity
          className="flex-row items-center flex-1"
          activeOpacity={0.7}
          onPress={() => {
            if (isOwnPost(item.user.id)) {
              (navigation as any).navigate("ProfileTab");
            } else {
              navigation.navigate("UserProfile", { userId: item.user.id });
            }
          }}
        >
          <View className="w-12 h-12 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
            {item.user.avatar
              ? <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
              : <Ionicons name="person" size={24} color="#9ca3af" />
            }
          </View>
          <View className="ml-3 justify-center flex-1">
            <View className="flex-row items-center">
              <Text className="text-base font-semibold text-primary-800">{item.user.name}</Text>
              <UserBadge subscriptionTier={item.user.subscription_tier} />
              {isFocal && !singlePostOnly && (
                <View className="ml-2 px-2 py-0.5 rounded-full bg-primary-50">
                  <Text className="text-xs font-semibold text-primary-700">Selected</Text>
                </View>
              )}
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
        </TouchableOpacity>

        {!isOwn && item.user.followStatus !== "accepted" && (
          <TouchableOpacity
            onPress={() => toggleFollow(item.user.id)}
            activeOpacity={0.6}
            className="mr-3"
          >
            <Text className={`text-sm font-semibold ${item.user.followStatus === "pending" ? "text-gray-400" : "text-primary-700"}`}>
              {item.user.followStatus === "pending" ? "Requested" : "Follow"}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );

    const Caption = !!item.description ? (
      <View className="px-5 mt-3">
        <Text
          className="text-base text-gray-900 leading-[26px]"
          numberOfLines={isCaptionExpanded ? undefined : 3}
        >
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

    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => handleToggleLike(item)}
          activeOpacity={0.6}
        >
          <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={24} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          className="flex-row items-center mr-7"
          activeOpacity={0.6}
          onPress={() => openComments(item)}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>

        <View className="flex-1" />

        <TouchableOpacity
          className="mr-6"
          onPress={() => toggleBookmark(item.id)}
          activeOpacity={0.6}
        >
          <Ionicons name={item.isBookmarked ? "bookmark" : "bookmark-outline"} size={24} color={item.isBookmarked ? "#194132" : "#9ca3af"} />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.6}
          onPress={() => { setSharePost(item); setShowShareModal(true); }}
        >
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    return (
      <View className="bg-white">
        {/* "Related Dishes" divider before first related post */}
        {index === 1 && relatedPosts.length > 0 && (
          <View className="px-5 py-3 bg-gray-50">
            <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
              Related Dishes
            </Text>
          </View>
        )}

        {UserHeader}

        {isRecipePost ? (
          /* ── RECIPE POST ── */
          <>
            {!!item.title && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-2 mb-1"
              >
                <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>{item.title}</Text>
              </TouchableOpacity>
            )}
            <RecipeMetaRow cookingTime={item.cookingTime} servings={item.servings} paddingHorizontal={20} marginBottom={10} />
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
            {/* Recipe media → full-screen media viewer */}
            {item.image ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
              </TouchableOpacity>
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }}>
                  <Image
                    source={{ uri: item.video.replace("/video/upload/", "/video/upload/so_0,w_600,q_auto,f_jpg/").replace(/\.(mp4|mov|avi|webm)$/i, ".jpg") }}
                    style={{ width: "100%", height: "100%" }}
                    resizeMode="cover"
                  />
                  <View style={{
                    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                    alignItems: "center", justifyContent: "center",
                    backgroundColor: "rgba(0,0,0,0.25)",
                  }}>
                    <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" }}>
                      <Ionicons name="play" size={30} color="white" />
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* ── Collapsible Ingredients & Steps ── */}
            {(() => {
              const ingredients   = normalizeIngredients((item as any).ingredients);
              const steps         = collectRecipeSteps((item as any).steps, (item as any).methods, (item as any).instructions);
              const ingOpen       = expandedIngredients.has(item.id);
              const stepsOpen     = expandedSteps.has(item.id);
              const shouldShowIngredients = isRecipePost || ingredients.length > 0;
              const shouldShowSteps = isRecipePost || steps.length > 0;
              const stepsLabel = `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
              if (!shouldShowIngredients && !shouldShowSteps) return null;
              return (
                <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
                  {shouldShowIngredients && (
                    <View style={{ marginBottom: 4 }}>
                      <TouchableOpacity
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10 }}
                        onPress={() => setExpandedIngredients(toggle(expandedIngredients, item.id))}
                        activeOpacity={0.7}
                      >
                        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                          <Text style={{ fontSize: 17, fontWeight: "700", color: "#111827" }}>Ingredients</Text>
                          <Text style={{ fontSize: 13, color: "#9ca3af", marginLeft: 8 }}>
                            {`${ingredients.length} ${ingredients.length === 1 ? "ingredient" : "ingredients"}`}
                          </Text>
                        </View>
                        <Ionicons name={ingOpen ? "chevron-up" : "chevron-down"} size={20} color="#1f2937" />
                      </TouchableOpacity>
                      {ingOpen && (
                        <View style={{ paddingTop: 4 }}>
                          {ingredients.length > 0 ? (
                            ingredients.map((ing, i) => (
                              <View
                                key={i}
                                style={{
                                  flexDirection: "row", alignItems: "center", paddingVertical: 10,
                                  borderBottomWidth: i < ingredients.length - 1 ? 1 : 0,
                                  borderBottomColor: "#f3f4f6",
                                }}
                              >
                                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#194132", marginRight: 12, flexShrink: 0 }} />
                                <Text style={{ fontSize: 14, color: "#111827", flex: 1 }}>{ing.name}</Text>
                                {!!ing.amount && <Text style={{ fontSize: 13, color: "#9ca3af", marginLeft: 8 }}>{ing.amount}</Text>}
                              </View>
                            ))
                          ) : (
                            <Text style={{ fontSize: 14, color: "#9ca3af", paddingVertical: 10 }}>No ingredients added yet.</Text>
                          )}
                        </View>
                      )}
                    </View>
                  )}

                  {shouldShowSteps && (
                    <View style={{ marginBottom: 4 }}>
                      <TouchableOpacity
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10 }}
                        onPress={() => setExpandedSteps(toggle(expandedSteps, item.id))}
                        activeOpacity={0.7}
                      >
                        <View style={{ flexDirection: "row", alignItems: "flex-end", flex: 1, paddingRight: 12 }}>
                          <Text style={{ fontSize: 17, fontWeight: "700", color: "#111827" }}>Steps</Text>
                          <Text style={{ fontSize: 13, color: "#9ca3af", marginLeft: 8 }}>
                            {stepsLabel}
                          </Text>
                        </View>
                        <Ionicons name={stepsOpen ? "chevron-up" : "chevron-down"} size={20} color="#1f2937" />
                      </TouchableOpacity>
                      {stepsOpen && (
                        <View style={{ paddingTop: 4 }}>
                          {steps.length > 0 ? (
                            steps.map((step, i) => (
                              <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", paddingVertical: 10 }}>
                                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: "#194132", alignItems: "center", justifyContent: "center", marginRight: 12, flexShrink: 0 }}>
                                  <Text style={{ color: "white", fontSize: 12, fontWeight: "700" }}>{i + 1}</Text>
                                </View>
                                <Text style={{ fontSize: 14, color: "#374151", flex: 1, lineHeight: 22, paddingTop: 3 }}>{step}</Text>
                              </View>
                            ))
                          ) : (
                            <Text style={{ fontSize: 14, color: "#9ca3af", paddingVertical: 10 }}>No steps added yet.</Text>
                          )}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })()}
          </>
        ) : (
          /* ── SIMPLE POST — media opens full-screen MediaViewerModal ── */
          <>
            {Caption}
            {item.image ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
              </TouchableOpacity>
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }}>
                  <Image
                    source={{ uri: item.video.replace("/video/upload/", "/video/upload/so_0,w_600,q_auto,f_jpg/").replace(/\.(mp4|mov|avi|webm)$/i, ".jpg") }}
                    style={{ width: "100%", height: "100%" }}
                    resizeMode="cover"
                  />
                  <View style={{
                    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                    alignItems: "center", justifyContent: "center",
                    backgroundColor: "rgba(0,0,0,0.25)",
                  }}>
                    <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" }}>
                      <Ionicons name="play" size={30} color="white" />
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
            ) : null}
          </>
        )}

        {EngagementBar}
        <View className="h-4 bg-gray-50" />
      </View>
    );
  };

  const ListFooter = () => (
    <View className="py-12 items-center px-8">
      <View className="w-16 h-16 rounded-full bg-primary-50 items-center justify-center mb-4">
        <Ionicons name="restaurant-outline" size={32} color="#194132" />
      </View>
      <Text className="text-base font-semibold text-gray-700 text-center">
        You&apos;ve reached the bottom of the pot
      </Text>
      <Text className="text-sm text-gray-400 mt-2 text-center">
        That&apos;s all the flavor for now!
      </Text>
    </View>
  );

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
        <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
          <View className="w-9 h-9 rounded-full bg-gray-100" />
          <View className="h-5 bg-gray-100 rounded-full ml-3 flex-1" />
        </View>
        <View className="px-5 py-5">
          <View className="flex-row items-center mb-5">
            <View className="w-11 h-11 rounded-full bg-gray-100" />
            <View className="ml-3 flex-1">
              <View className="h-4 bg-gray-100 rounded-full w-2/5 mb-2" />
              <View className="h-3 bg-gray-100 rounded-full w-1/4" />
            </View>
          </View>
          <View className="h-5 bg-gray-100 rounded-full w-3/4 mb-3" />
          <View className="h-4 bg-gray-100 rounded-full w-full mb-2" />
          <View className="h-4 bg-gray-100 rounded-full w-5/6 mb-5" />
          <View className="h-72 bg-gray-100 rounded-3xl" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
        <TouchableOpacity onPress={() => navigation.goBack()} className="p-2 -ml-2">
          <Ionicons name="arrow-back" size={24} color="#374151" />
        </TouchableOpacity>
        <Text className="text-lg font-bold text-gray-900 ml-2">
          {focalPost?.title || "Post"}
        </Text>
      </View>

      <ModerationBanner />

      <FlatList
        ref={listRef}
        data={allPosts}
        renderItem={renderPostCard}
        keyExtractor={(item, i) => `${item.id}-${i}`}
        contentContainerStyle={{ paddingBottom: singlePostOnly ? 24 : 110 }}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={
          singlePostOnly ? (
            <InlineCommentsBlock
              post={focalPost}
              currentUser={currentUser}
              highlightCommentId={activeInlineCommentId}
              parentCommentId={parentCommentId}
              commentAncestorIds={commentAncestorIds}
              focusCommentInput={focusCommentInput}
              deletedCommentMessage={deletedCommentMessage}
              onCommentsCountChange={(postId, count) => {
                updateLocalPost(postId, (p) => ({ ...p, commentsCount: count }));
                useFeedStore.setState((state) => ({
                  posts: state.posts.map((p) =>
                    p.id === postId ? { ...p, commentsCount: count } : p
                  ),
                }));
              }}
            />
          ) : (
            <ListFooter />
          )
        }
        removeClippedSubviews={true}
        maxToRenderPerBatch={5}
        windowSize={5}
        initialNumToRender={3}
      />

      {/* ── Comments Modal ── */}
      {!singlePostOnly && (
      <CommentModal
        visible={showComments}
        onClose={() => {
          setShowComments(false);
          setActiveHighlightCommentId(null);
        }}
        post={selectedPost}
        currentUser={currentUser}
        highlightCommentId={activeHighlightCommentId}
        parentCommentId={parentCommentId}
        commentAncestorIds={commentAncestorIds}
        focusCommentInput={focusCommentInput}
        deletedCommentMessage={deletedCommentMessage}
        onCommentsCountChange={(postId, count) => {
          updateLocalPost(postId, (p) => ({ ...p, commentsCount: count }));
          useFeedStore.setState((state) => ({
            posts: state.posts.map((p) =>
              p.id === postId ? { ...p, commentsCount: count } : p
            ),
          }));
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

      {/* ── Media Viewer (simple posts) ── */}
      <MediaViewerModal
        visible={showMediaViewer}
        post={mediaViewerPost}
        onDismiss={() => setShowMediaViewer(false)}
        onLike={handleMediaLike}
        onBookmark={handleMediaBookmark}
        onComment={handleMediaComment}
        onShare={handleMediaShare}
      />
    </SafeAreaView>
  );
};

export default PostFeedScreen;
