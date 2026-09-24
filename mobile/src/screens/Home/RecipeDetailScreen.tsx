import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Platform,
  TextInput,
  Dimensions,
  KeyboardAvoidingView,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../../api/uploadApi";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import RecipeMetaRow from "../../components/recipe/RecipeMetaRow";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { FeedPost, ReportReason, feedApi } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";
import UserBadge from "../../components/UserBadge";
import { POST_REPORT_REASONS, USER_REPORT_REASONS } from "../../constants/reportReasons";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { hainAlert } from "../../components/hainAlert";

type RecipeDetailRouteProp = RouteProp<FeedStackParamList, "RecipeDetail">;
type Nav = NativeStackNavigationProp<FeedStackParamList>;

const BRAND_GREEN = "#194132";
const BRAND_LIGHT = "#e8f5f0";

type NormalizedIngredient = { name: string; amount: string };

const parseRecipeArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];

  const trimmed = value.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return trimmed
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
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

const normalizeIngredients = (value: unknown): NormalizedIngredient[] =>
  parseRecipeArray(value)
    .map((ing: any) => {
      if (typeof ing === "string") {
        return { name: ing.trim(), amount: "" };
      }

      const name = String(ing?.name ?? ing?.ingredient ?? "").trim();
      const rawAmount = String(ing?.amount ?? ing?.qty ?? "").trim();
      const unit = String(ing?.unit ?? "").trim();
      // Avoid duplicate unit when rawAmount already ends with it (e.g. "200 g" + "g" → "200 g g")
      const alreadyHasUnit = unit && rawAmount.endsWith(unit);
      const amount = alreadyHasUnit ? rawAmount : [rawAmount, unit].filter(Boolean).join(" ").trim();

      return { name, amount };
    })
    .filter((ing) => ing.name.length > 0);

const normalizeInstructions = (value: unknown): string[] =>
  parseRecipeArray(value)
    .flatMap((step: any) =>
      splitInstructionText(
        typeof step === "string"
          ? step
          : String(step?.text ?? step?.step ?? step ?? "").trim()
      )
    )
    .filter((step) => step.length > 0);

const collectRecipeSteps = (...values: unknown[]): string[] => {
  for (const value of values) {
    const steps = normalizeInstructions(value);
    if (steps.length > 0) return steps;
  }
  return [];
};

const RecipeDetailScreen = () => {
  const route = useRoute<RecipeDetailRouteProp>();
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const {
    postId,
    openComments: shouldOpenComments,
    commentId: highlightCommentId,
    parentCommentId,
    commentAncestorIds,
    focusCommentInput,
    deletedCommentMessage,
    directLoad,
    moderationType,
    postStatus,
    adminRemarks,
  } = route.params;

  const { user: currentUser } = useAuthStore();

  // Media viewer
  const [showMediaViewer, setShowMediaViewer] = useState(false);

  // Share modal
  const [showShareModal, setShowShareModal] = useState(false);

  const [post, setPost]                     = useState<FeedPost | null>(null);
  const [isLoading, setIsLoading]           = useState(true);
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  const [stepsOpen, setStepsOpen]           = useState(false);

  // Options bottom sheet
  const [showOptions, setShowOptions]       = useState(false);

  // Report sheet
  const [showReportSheet, setShowReportSheet]   = useState(false);
  const [reportType, setReportType]             = useState<"post" | "user">("post");
  const [selectedReason, setSelectedReason]     = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText]   = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const reportReasons = reportType === "user" ? USER_REPORT_REASONS : POST_REPORT_REASONS;

  // Delete confirm
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingPost, setDeletingPost]           = useState(false);

  // Privacy picker
  const [showPrivacyPicker, setShowPrivacyPicker] = useState(false);
  const [updatingPrivacy, setUpdatingPrivacy]     = useState(false);

  // Edit post
  const [showEditModal, setShowEditModal]         = useState(false);
  const [editTitle, setEditTitle]                 = useState("");
  const [editDescription, setEditDescription]     = useState("");
  const [editIngredients, setEditIngredients]     = useState<{ name: string; amount: string }[]>([]);
  const [editInstructions, setEditInstructions]   = useState<string[]>([]);
  const [editMedia, setEditMedia]                 = useState<{ uri: string; type: "image" | "video" } | "keep" | null>(null);
  const [, setUploadingMedia]                    = useState(false);
  const [savingEdit, setSavingEdit]               = useState(false);

  const [carouselIndex, setCarouselIndex] = useState(0);
  const scrollRef = useRef<ScrollView | null>(null);
  const [activeHighlightCommentId, setActiveHighlightCommentId] = useState<string | null>(null);

  const loadPost = useCallback(async () => {
    try {
      setIsLoading(true);
      // Seed from feedStore first so the heart shows the correct state immediately
      const storePost = useFeedStore.getState().posts.find((p) => p.id === postId);
      if (storePost) setPost(storePost);

      const result = directLoad || moderationType
        ? await feedApi.getPostById(postId)
        : (await feedApi.getRelatedPosts(postId)).focalPost;
      setPost(result);
      // Keep feedStore in sync with the fresh server state
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId
            ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount }
            : p
        ),
      }));
    } catch {
      hainAlert("Error", "Could not load recipe.");
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [postId, navigation, directLoad, moderationType]);

  useEffect(() => { loadPost(); }, [loadPost]);
  useEffect(() => {
    setActiveHighlightCommentId(null);
  }, [postId, shouldOpenComments]);

  useEffect(() => {
    if (!shouldOpenComments || !post) return;
    setActiveHighlightCommentId(highlightCommentId ?? null);
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [post, shouldOpenComments, highlightCommentId]);

  useEffect(() => {
    if (!post) return;
    setIngredientsOpen(false);
    setStepsOpen(false);
  }, [post]);

  const formatTimeAgo = (dateString: string) => {
    const diff = Math.floor((Date.now() - new Date(dateString).getTime()) / 60000);
    if (diff < 1) return "Just now";
    if (diff < 60) return `${diff}m ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
    return `${Math.floor(diff / 1440)}d ago`;
  };

  const formatCount = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return n.toString();
  };

  const isOwnPost = post ? currentUser?.user_id === post.user.id : false;
  const bannerType = moderationType || (postStatus ? "POST_ACCEPTED" : null);

  const ModerationBanner = () => {
    if (!bannerType) return null;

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
            bg: "#EEF8F5",
            iconColor: "#194132",
            labelColor: "#194132",
            messageColor: "#2d5a4a",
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
      <View style={{ paddingHorizontal: 24, paddingTop: 12 }}>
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

  // ── Like (optimistic → confirmed by server) ──────────────────────────────
  const handleLike = async () => {
    if (!post) return;
    const wasLiked = post.isLiked;

    // Optimistic update
    setPost(prev =>
      prev
        ? { ...prev, isLiked: !wasLiked, likesCount: wasLiked ? prev.likesCount - 1 : prev.likesCount + 1 }
        : prev,
    );
    useFeedStore.setState(state => ({
      posts: state.posts.map(p =>
        p.id === post.id
          ? { ...p, isLiked: !wasLiked, likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1 }
          : p,
      ),
    }));

    try {
      const result = wasLiked
        ? await feedApi.unlikePost(post.id)
        : await feedApi.likePost(post.id);

      // Overwrite with server-confirmed values
      setPost(prev => prev ? { ...prev, isLiked: result.isLiked, likesCount: result.likesCount } : prev);
      useFeedStore.setState(state => ({
        posts: state.posts.map(p =>
          p.id === post.id
            ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount }
            : p,
        ),
      }));
    } catch {
      // Revert on failure
      setPost(prev =>
        prev ? { ...prev, isLiked: wasLiked, likesCount: post.likesCount } : prev,
      );
      useFeedStore.setState(state => ({
        posts: state.posts.map(p =>
          p.id === post.id
            ? { ...p, isLiked: wasLiked, likesCount: post.likesCount }
            : p,
        ),
      }));
    }
  };

  // ── Bookmark (optimistic, direct API, syncs store) ───────────────────────
  const handleBookmark = async () => {
    if (!post) return;
    const wasBookmarked = post.isBookmarked;
    setPost(prev => prev ? { ...prev, isBookmarked: !wasBookmarked } : prev);
    useFeedStore.setState(state => ({
      posts: state.posts.map(p =>
        p.id === post.id ? { ...p, isBookmarked: !wasBookmarked } : p,
      ),
    }));
    try {
      if (wasBookmarked) {
        await feedApi.removeBookmark(post.id);
      } else {
        await feedApi.bookmarkPost(post.id);
      }
    } catch {
      setPost(prev => prev ? { ...prev, isBookmarked: wasBookmarked } : prev);
      useFeedStore.setState(state => ({
        posts: state.posts.map(p =>
          p.id === post.id ? { ...p, isBookmarked: wasBookmarked } : p,
        ),
      }));
    }
  };

  // ── Follow (optimistic, direct API, syncs store) ─────────────────────────
  const handleFollow = async () => {
    if (!post) return;
    const prevStatus    = post.user.followStatus;
    const prevFollowing = post.user.isFollowing;
    const shouldUnfollow = prevFollowing || prevStatus === "pending";
    const newStatus = shouldUnfollow ? "none" : "pending";

    setPost(prev =>
      prev ? { ...prev, user: { ...prev.user, followStatus: newStatus, isFollowing: false } } : prev,
    );
    useFeedStore.setState(state => ({
      posts: state.posts.map(p =>
        p.user.id === post.user.id
          ? { ...p, user: { ...p.user, followStatus: newStatus, isFollowing: false } }
          : p,
      ),
    }));

    try {
      if (shouldUnfollow) {
        await feedApi.unfollowUser(post.user.id);
      } else {
        const result = await feedApi.followUser(post.user.id);
        if (result.status === "accepted") {
          setPost(prev =>
            prev ? { ...prev, user: { ...prev.user, followStatus: "accepted", isFollowing: true } } : prev,
          );
        }
      }
    } catch {
      setPost(prev =>
        prev ? { ...prev, user: { ...prev.user, followStatus: prevStatus, isFollowing: prevFollowing } } : prev,
      );
    }
  };

  // ── Delete ──────────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!post || deletingPost) return;
    setDeletingPost(true);
    try {
      await feedApi.deletePost(post.id);
      useFeedStore.setState((state) => ({
        posts: state.posts.filter((p) => p.id !== post.id),
      }));
      setShowDeleteConfirm(false);
      navigation.goBack();
    } catch {
      hainAlert("Error", "Could not delete post.");
    } finally {
      setDeletingPost(false);
    }
  };

  // ── Privacy ─────────────────────────────────────────────────────────────
  const handleUpdateVisibility = async (v: "public" | "followers" | "private") => {
    if (!post || updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await feedApi.updatePostVisibility(post.id, v);
      setPost((prev) => prev ? { ...prev, visibility: v } : prev);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) => p.id === post.id ? { ...p, visibility: v } : p),
      }));
      setShowPrivacyPicker(false);
    } catch {
      hainAlert("Error", "Could not update privacy.");
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  // ── Unfollow (from options sheet) ────────────────────────────────────────
  const handleUnfollow = async () => {
    if (!post) return;
    setShowOptions(false);
    setPost(prev =>
      prev ? { ...prev, user: { ...prev.user, followStatus: "none", isFollowing: false } } : prev,
    );
    useFeedStore.setState(state => ({
      posts: state.posts.map(p =>
        p.user.id === post.user.id
          ? { ...p, user: { ...p.user, followStatus: "none", isFollowing: false } }
          : p,
      ),
    }));
    try {
      await feedApi.unfollowUser(post.user.id);
    } catch {
      hainAlert("Error", "Could not unfollow user.");
    }
  };

  // ── Block ────────────────────────────────────────────────────────────────
  const handleBlock = async () => {
    if (!post) return;
    setShowOptions(false);
    try {
      await feedApi.blockUser(post.user.id);
      navigation.goBack();
    } catch {
      hainAlert("Error", "Could not block user.");
    }
  };

  // ── Report ───────────────────────────────────────────────────────────────
  const submitReport = async () => {
    if (!post || !selectedReason || submittingReport) return;
    if (selectedReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      const extraText = selectedReason === "other" ? otherReasonText.trim() : undefined;
      if (reportType === "post") {
        await feedApi.reportPost(post.id, selectedReason as ReportReason, extraText);
      } else {
        await feedApi.reportUser(post.user.id, selectedReason as ReportReason, extraText);
      }
      setShowReportSheet(false);
      setSelectedReason("");
      setOtherReasonText("");
      hainAlert("Report Submitted", "Thank you. We will review it shortly.");
    } catch {
      hainAlert("Error", "Failed to submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  // ── Open Comments ───────────────────────────────────────────────────────
  const openComments = () => {
    scrollRef.current?.scrollToEnd({ animated: true });
  };

  // ── Open Edit Modal ─────────────────────────────────────────────────────
  const openEditModal = () => {
    if (!post) return;
    setEditTitle(post.title ?? "");
    setEditDescription(post.description ?? "");
    setEditIngredients(
      post.ingredients && post.ingredients.length > 0
        ? (post.ingredients as { name: string; amount: string }[])
        : []
    );
    setEditInstructions(
      collectRecipeSteps((post as any).steps, (post as any).instructions, (post as any).methods)
    );
    setEditMedia(post.image || post.video ? "keep" : null);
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
      setEditMedia({ uri: asset.uri, type: asset.type === "video" ? "video" : "image" });
    }
  };

  const saveEdit = async () => {
    if (!post || savingEdit) return;
    setSavingEdit(true);
    try {
      const isRecipe =
        post.postType === "recipe" ||
        (post.ingredients && post.ingredients.length > 0) ||
        (post.instructions && post.instructions.length > 0) ||
        (post.steps && post.steps.length > 0);

      let imageUpdate: string | null | undefined = undefined;
      let videoUpdate: string | null | undefined = undefined;

      if (editMedia === null) {
        if (post.image) imageUpdate = null;
        if (post.video) videoUpdate = null;
      } else if (editMedia !== "keep") {
        setUploadingMedia(true);
        try {
          if (editMedia.type === "image") {
            const uploaded = await uploadApi.uploadImage(editMedia.uri);
            imageUpdate = uploaded.url;
            if (post.video) videoUpdate = null;
          } else {
            const uploaded = await uploadApi.uploadVideo(editMedia.uri);
            videoUpdate = uploaded.url;
            if (post.image) imageUpdate = null;
          }
        } finally {
          setUploadingMedia(false);
        }
      }

      const updated = await feedApi.updatePost(post.id, {
        title: isRecipe ? editTitle || null : null,
        description: editDescription || null,
        ingredients: isRecipe ? editIngredients.filter((i) => i.name.trim()) : null,
        instructions: isRecipe ? editInstructions.filter((s) => s.trim()) : null,
        ...(imageUpdate !== undefined && { image: imageUpdate }),
        ...(videoUpdate !== undefined && { video: videoUpdate }),
      });

      setPost((prev) => prev ? { ...prev, ...updated } : prev);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) => p.id === post.id ? { ...p, ...updated } : p),
      }));
      setShowEditModal(false);
    } catch {
      hainAlert("Error", "Failed to save changes. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  if (isLoading) {
    return (
      <View className="flex-1 bg-white">
        <View className="flex-row items-center justify-between px-5 py-4">
          <View className="w-9 h-9 rounded-full bg-gray-100" />
          <View className="w-9 h-9 rounded-full bg-gray-100" />
        </View>
        <View className="px-6 pt-3">
          <View className="flex-row items-center mb-5">
            <View className="w-11 h-11 rounded-full bg-gray-100" />
            <View className="ml-3 flex-1">
              <View className="h-4 bg-gray-100 rounded-full w-2/5 mb-2" />
              <View className="h-3 bg-gray-100 rounded-full w-1/4" />
            </View>
          </View>
          <View className="h-7 bg-gray-100 rounded-full w-4/5 mb-4" />
          <View className="h-4 bg-gray-100 rounded-full w-full mb-2" />
          <View className="h-4 bg-gray-100 rounded-full w-5/6 mb-5" />
          <View className="aspect-square bg-gray-100 rounded-3xl mb-6" />
          <View className="h-6 bg-gray-100 rounded-full w-1/2 mb-4" />
          <View className="h-12 bg-gray-100 rounded-2xl mb-3" />
          <View className="h-12 bg-gray-100 rounded-2xl" />
        </View>
      </View>
    );
  }

  if (!post) return null;

  const normalizedIngredients = normalizeIngredients((post as any).ingredients);
  const normalizedInstructions = collectRecipeSteps(
    (post as any).steps,
    (post as any).methods,
    (post as any).instructions
  );

  const hasIngredients = normalizedIngredients.length > 0;
  const hasInstructions = normalizedInstructions.length > 0;
  const isRecipePost = post.postType === "recipe" || hasIngredients || hasInstructions;
  const shouldShowIngredients = isRecipePost || hasIngredients;
  const shouldShowInstructions = isRecipePost || hasInstructions;
  const stepsLabel = `${normalizedInstructions.length} ${normalizedInstructions.length === 1 ? "step" : "steps"}`;

  return (
    <View className="flex-1 bg-white">

      {/* ── TOP NAV BAR ── */}
      <View style={{ paddingTop: insets.top }} className="bg-white">
        <View className="flex-row items-center justify-between px-5 py-3">
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
            className="p-1 -ml-1"
          >
            <Ionicons name="arrow-back" size={24} color="#374151" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowOptions(true)}
            activeOpacity={0.6}
            className="p-1"
          >
            <Ionicons name="ellipsis-horizontal" size={22} color="#9ca3af" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* ── AUTHOR ROW ── */}
        <ModerationBanner />

        <View className="flex-row items-center px-6 pt-3 pb-1">
          <TouchableOpacity
            className="flex-row items-center flex-1"
            activeOpacity={0.7}
            onPress={() => {
              navigateToProfile(navigation, post.user.id, useAuthStore.getState().user?.user_id);
            }}
          >
            <View className="w-11 h-11 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
              {post.user.avatar ? (
                <Image source={{ uri: post.user.avatar }} className="w-full h-full" />
              ) : (
                <Ionicons name="person" size={22} color="#9ca3af" />
              )}
            </View>
            <View className="ml-3">
              <View className="flex-row items-center">
                <Text className="text-base font-semibold text-primary-800">
                  {post.user.name}
                </Text>
                <UserBadge subscriptionTier={post.user.subscription_tier} />
              </View>
              <View className="flex-row items-center mt-0.5">
                <Text className="text-sm text-gray-400">{formatTimeAgo(post.createdAt)}</Text>
                {post.visibility && (
                  <>
                    <View className="w-1 h-1 rounded-full bg-gray-300 mx-1.5" />
                    <Image
                      source={
                        post.visibility === "followers"
                          ? require("../../../assets/images/followers-thin.png")
                          : post.visibility === "private"
                          ? require("../../../assets/images/lock-thin.png")
                          : require("../../../assets/images/globe-thin.png")
                      }
                      style={{ width: 13, height: 13, tintColor: "#9ca3af" }}
                      resizeMode="contain"
                    />
                    <Text className="text-sm text-gray-400 ml-1 capitalize">{post.visibility}</Text>
                  </>
                )}
              </View>
            </View>
          </TouchableOpacity>

          {!isOwnPost && post.user.followStatus !== "accepted" && (
            <TouchableOpacity onPress={handleFollow} activeOpacity={0.6}>
              <Text
                className={`text-sm font-semibold ${
                  post.user.followStatus === "pending" ? "text-gray-400" : "text-primary-700"
                }`}
              >
                {post.user.followStatus === "pending" ? "Requested" : "Follow"}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ── TITLE + META + TAGS + DESCRIPTION ── */}
        <View className="px-6 pt-4">
          {!!post.title && (
            <Text className="text-2xl font-bold text-gray-900 mb-2">{post.title}</Text>
          )}

          <RecipeMetaRow cookingTime={post.cookingTime} servings={post.servings} marginBottom={12} />

          {post.tags && post.tags.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 12 }}
            >
              {post.tags.map((tag, i) => (
                <View key={i} className="px-4 py-1.5 rounded-full mr-2" style={{ backgroundColor: BRAND_LIGHT }}>
                  <Text className="text-sm font-medium text-primary-700">{tag}</Text>
                </View>
              ))}
            </ScrollView>
          )}

          {!!post.description && (
            <Text className="text-base text-gray-700 leading-7">{post.description}</Text>
          )}
        </View>

        {/* ── MEDIA: between description and ingredients ── */}
        {post.image ? (() => {
          const stepImages = (post.stepImages ?? []).filter(Boolean);
          const instructions = post.instructions ?? post.steps ?? [];
          const slides: { uri: string; label?: string }[] = [
            { uri: post.image, label: stepImages.length > 0 ? "Thumbnail" : undefined },
            ...stepImages.map((uri, i) => ({ uri, label: `Step ${i + 1}${instructions[i] ? `: ${instructions[i]}` : ""}` })),
          ];
          const screenW = Dimensions.get("window").width - 48;
          return (
            <View style={{ marginTop: 20, marginBottom: 20 }}>
              <ScrollView
                horizontal
                pagingEnabled={false}
                showsHorizontalScrollIndicator={false}
                snapToInterval={screenW + 12}
                snapToAlignment="start"
                decelerationRate="fast"
                style={{ height: screenW }}
                contentContainerStyle={{ paddingHorizontal: 24 }}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / (screenW + 12));
                  setCarouselIndex(idx);
                }}
                scrollEventThrottle={16}
              >
                {slides.map((slide, i) => (
                  <View key={i} style={{ width: screenW, height: screenW, borderRadius: 20, overflow: "hidden", backgroundColor: "#f3f4f6", marginRight: i < slides.length - 1 ? 12 : 0 }}>
                    <Image source={{ uri: slide.uri }} style={{ width: screenW, height: screenW }} resizeMode="cover" />
                    {slide.label && (
                      <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 14, paddingVertical: 12 }}>
                        <Text style={{ color: "white", fontSize: 13, fontWeight: "600", lineHeight: 18 }} numberOfLines={3}>{slide.label}</Text>
                      </View>
                    )}
                  </View>
                ))}
              </ScrollView>
              {slides.length > 1 && (
                <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 10, gap: 6 }}>
                  {slides.map((_, i) => (
                    <View key={i} style={{ width: i === carouselIndex ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: "#194132", opacity: i === carouselIndex ? 1 : 0.3 }} />
                  ))}
                </View>
              )}
            </View>
          );
        })() : post.video ? (
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => setShowMediaViewer(true)}
            style={{
              width: "100%",
              height: 320,
              marginTop: 20,
              marginBottom: 20,
              backgroundColor: "#111",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: 70,
                height: 70,
                borderRadius: 35,
                backgroundColor: "rgba(255,255,255,0.14)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Ionicons name="play" size={34} color="white" />
            </View>
          </TouchableOpacity>
        ) : null}

        {/* ── RECIPE SECTIONS ── */}
        <View className="px-6 mt-2">
          {shouldShowIngredients && (
            <View className="pb-2">
              <TouchableOpacity
                className="flex-row items-center justify-between py-3"
                onPress={() => setIngredientsOpen((prev) => !prev)}
                activeOpacity={0.7}
              >
                <View className="flex-row items-end flex-1 pr-3">
                  <Text className="text-2xl font-bold text-gray-900">Ingredients</Text>
                  <Text className="ml-3 text-base text-gray-400">
                    {`${normalizedIngredients.length} ${normalizedIngredients.length === 1 ? "ingredient" : "ingredients"}`}
                  </Text>
                </View>
                <Ionicons
                  name={ingredientsOpen ? "chevron-up" : "chevron-down"}
                  size={22}
                  color="#1f2937"
                />
              </TouchableOpacity>

              {ingredientsOpen && (
                <View className="pt-1">
                  {hasIngredients ? (
                    normalizedIngredients.map((ing, i) => (
                      <View
                        key={i}
                        className={`flex-row items-center py-4 ${i < normalizedIngredients.length - 1 ? "border-b border-gray-100" : ""}`}
                      >
                        <View className="w-2.5 h-2.5 rounded-full mr-4 shrink-0" style={{ backgroundColor: BRAND_GREEN }} />
                        <Text className="text-base text-gray-900 flex-1">{ing.name}</Text>
                        {!!ing.amount && (
                          <Text className="text-sm text-gray-400 ml-3">{ing.amount}</Text>
                        )}
                      </View>
                    ))
                  ) : (
                    <Text className="text-base text-gray-400 py-4">No ingredients added yet.</Text>
                  )}
                </View>
              )}
            </View>
          )}

          {shouldShowInstructions && (
            <View className="pt-2">
              <TouchableOpacity
                className="flex-row items-center justify-between py-3"
                onPress={() => setStepsOpen((prev) => !prev)}
                activeOpacity={0.7}
              >
                <View className="flex-row items-end flex-1 pr-3">
                  <Text className="text-2xl font-bold text-gray-900">Steps</Text>
                  <Text className="ml-3 text-base text-gray-400">{stepsLabel}</Text>
                </View>
                <Ionicons
                  name={stepsOpen ? "chevron-up" : "chevron-down"}
                  size={22}
                  color="#1f2937"
                />
              </TouchableOpacity>

              {stepsOpen && (
                <View className="pt-1">
                  {hasInstructions ? (
                    normalizedInstructions.map((step, i) => (
                      <View key={i} className="flex-row items-start py-4">
                        <View
                          className="items-center justify-center rounded-full mr-4 shrink-0"
                          style={{ width: 40, height: 40, backgroundColor: BRAND_GREEN }}
                        >
                          <Text style={{ color: "white", fontSize: 14, fontWeight: "700" }}>{i + 1}</Text>
                        </View>
                        <Text className="text-base text-gray-700 flex-1 leading-7 pt-0.5">{step}</Text>
                      </View>
                    ))
                  ) : (
                    <Text className="text-base text-gray-400 py-4">No steps added yet.</Text>
                  )}
                </View>
              )}
            </View>
          )}
        </View>

        {/* ── INTERACTION BAR ── */}
        <View className="h-px bg-gray-100 mx-6 mb-5" />
        <View className="flex-row items-center px-6 pb-2">
          <TouchableOpacity
            className="flex-row items-center mr-7"
            onPress={handleLike}
            activeOpacity={0.6}
          >
            <Ionicons
              name={post.isLiked ? "heart" : "heart-outline"}
              size={24}
              color={post.isLiked ? "#ef4444" : "#9ca3af"}
            />
            <Text className={`text-sm ml-1.5 ${post.isLiked ? "text-red-400" : "text-gray-400"}`}>
              {formatCount(post.likesCount)}
            </Text>
          </TouchableOpacity>

          {!isRecipePost && (
            <TouchableOpacity
              className="flex-row items-center mr-7"
              onPress={openComments}
              activeOpacity={0.6}
            >
              <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
              <Text className="text-sm ml-1.5 text-gray-400">
                {formatCount(post.commentsCount)}
              </Text>
            </TouchableOpacity>
          )}

          <View className="flex-1" />

          <TouchableOpacity className="mr-6" onPress={handleBookmark} activeOpacity={0.6}>
            <Ionicons
              name={post.isBookmarked ? "bookmark" : "bookmark-outline"}
              size={24}
              color={post.isBookmarked ? BRAND_GREEN : "#9ca3af"}
            />
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setShowShareModal(true)} activeOpacity={0.6}>
            <Ionicons name="share-outline" size={24} color="#9ca3af" />
          </TouchableOpacity>
        </View>

      </ScrollView>

      {/* ── MEDIA VIEWER ── */}
      <MediaViewerModal
        visible={showMediaViewer}
        post={post}
        onDismiss={() => setShowMediaViewer(false)}
        onLike={handleLike}
        onComment={openComments}
        onBookmark={handleBookmark}
        onShare={() => { setShowMediaViewer(false); setTimeout(() => setShowShareModal(true), 200); }}
      />

      {/* ── SHARE BOTTOM SHEET ── */}
      <ShareBottomSheet
        visible={showShareModal}
        post={post}
        onDismiss={() => setShowShareModal(false)}
        onToast={() => {}}
      />

      {/* ══════════════════════════════════════════════════════
          POST OPTIONS BOTTOM SHEET
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={showOptions}
        animationType="slide"
        transparent
        onRequestClose={() => setShowOptions(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setShowOptions(false)}
        >
          <View className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-4" />
            <Text className="text-xs text-gray-400 px-5 mb-3 uppercase tracking-widest font-medium">
              {post.title || "Post options"}
            </Text>

            {isOwnPost ? (
              /* ── OWNER ACTIONS ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => {
                    setShowOptions(false);
                    setTimeout(() => openEditModal(), 300);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#e8f5f0" }}>
                    <Image
                      source={require("../../../assets/images/edit-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800">Edit Post</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">Edit title, caption, ingredients & steps</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => {
                    setShowOptions(false);
                    setTimeout(() => setShowPrivacyPicker(true), 300);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#f0f4ff" }}>
                    <Image
                      source={require("../../../assets/images/eye-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800">Change Privacy</Text>
                    <Text className="text-xs text-gray-400 mt-0.5 capitalize">
                      Currently: {post.visibility ?? "public"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4"
                  onPress={() => {
                    setShowOptions(false);
                    setTimeout(() => setShowDeleteConfirm(true), 300);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fef2f2" }}>
                    <Image
                      source={require("../../../assets/images/trash-xmark-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-red-500">Delete Post</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">This cannot be undone</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              /* ── VIEWER ACTIONS ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => {
                    setShowOptions(false);
                    setReportType("post");
                    setSelectedReason("");
                    setTimeout(() => setShowReportSheet(true), 300);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fef2f2" }}>
                    <Image
                      source={require("../../../assets/images/pennant-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800">Report Post</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">Report this post to our team</Text>
                  </View>
                </TouchableOpacity>

                {post.user.followStatus === "none" ? (
                  <TouchableOpacity
                    className="flex-row items-center px-5 py-4 border-b border-gray-50"
                    onPress={() => { setShowOptions(false); setTimeout(() => handleFollow(), 200); }}
                  >
                    <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#e8f5f0" }}>
                      <Image
                        source={require("../../../assets/images/remove-user-feed.png")}
                        style={{ width: 22, height: 22, tintColor: "#194132" }}
                        resizeMode="contain"
                      />
                    </View>
                    <View>
                      <Text className="font-semibold text-primary-800">Follow</Text>
                      <Text className="text-xs text-gray-400 mt-0.5">
                        Follow {post.user.name}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    className="flex-row items-center px-5 py-4 border-b border-gray-50"
                    onPress={handleUnfollow}
                  >
                    <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#f3f4f6" }}>
                      <Image
                        source={require("../../../assets/images/remove-user-feed.png")}
                        style={{ width: 22, height: 22 }}
                        resizeMode="contain"
                      />
                    </View>
                    <View>
                      <Text className="font-semibold text-gray-800">Unfollow</Text>
                      <Text className="text-xs text-gray-400 mt-0.5">
                        Stop seeing {post.user.name}&apos;s posts
                      </Text>
                    </View>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4"
                  onPress={handleBlock}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fff7ed" }}>
                    <Image
                      source={require("../../../assets/images/user-forbidden-alt-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-gray-800">Block User</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">
                      Block {post.user.name} from your feed
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 items-center"
              onPress={() => setShowOptions(false)}
            >
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ══════════════════════════════════════════════════════
          REPORT REASON BOTTOM SHEET
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={showReportSheet}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportSheet(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", paddingTop: insets.top }}>
          <View style={{ flex: 1, backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
              <TouchableOpacity onPress={() => setShowReportSheet(false)}>
                <Ionicons name="arrow-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900">Report {reportType === "post" ? "Post" : "User"}</Text>
              <View style={{ width: 22 }} />
            </View>
            <Text style={{ fontSize: 13, color: "#6b7280", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
              Why are you reporting this {reportType}?
            </Text>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {reportReasons.map((r) => (
                <TouchableOpacity
                  key={r.key}
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => setSelectedReason(r.key)}
                >
                  <View
                    className="w-5 h-5 rounded-full border-2 items-center justify-center mr-4"
                    style={{ borderColor: selectedReason === r.key ? BRAND_GREEN : "#d1d5db" }}
                  >
                    {selectedReason === r.key && (
                      <View className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: BRAND_GREEN }} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className="font-bold text-gray-800">{r.label}</Text>
                    {r.sublabel ? <Text className="text-xs text-gray-400 mt-0.5">{r.sublabel}</Text> : null}
                  </View>
                </TouchableOpacity>
              ))}
              {selectedReason === "other" && (
                <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
                  <TextInput
                    value={otherReasonText}
                    onChangeText={setOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{ borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 12, fontSize: 14, color: "#111827", minHeight: 80, lineHeight: 22 }}
                  />
                  <Text style={{ fontSize: 11, color: "#9ca3af", textAlign: "right", marginTop: 4 }}>
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>

            <View style={{ paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#f3f4f6" }}>
              <TouchableOpacity
                className="py-3.5 rounded-2xl items-center"
                style={{
                  backgroundColor: selectedReason && !(selectedReason === "other" && !otherReasonText.trim()) && !submittingReport ? "#ef4444" : "#e5e7eb",
                }}
                onPress={submitReport}
                disabled={!selectedReason || submittingReport || (selectedReason === "other" && !otherReasonText.trim())}
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text className="font-semibold" style={{ color: selectedReason && !(selectedReason === "other" && !otherReasonText.trim()) ? "white" : "#9ca3af" }}>
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ══════════════════════════════════════════════════════
          DELETE CONFIRMATION MODAL
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={showDeleteConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowDeleteConfirm(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
          <View className="bg-white rounded-3xl mx-8 p-6">
            <View className="w-14 h-14 rounded-2xl items-center justify-center self-center mb-4" style={{ backgroundColor: "#fef2f2" }}>
              <Image
                source={require("../../../assets/images/trash-xmark-feed.png")}
                style={{ width: 28, height: 28 }}
                resizeMode="contain"
              />
            </View>
            <Text className="text-lg font-bold text-gray-900 text-center">Delete Post?</Text>
            <Text className="text-sm text-gray-400 text-center mt-2 leading-5">
              This will permanently remove the post and its recipe. This cannot be undone.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-gray-100 items-center"
                onPress={() => setShowDeleteConfirm(false)}
              >
                <Text className="font-semibold text-gray-600">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl items-center"
                style={{ backgroundColor: "#ef4444" }}
                onPress={handleDelete}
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

      {/* ══════════════════════════════════════════════════════
          PRIVACY PICKER BOTTOM SHEET
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={showPrivacyPicker}
        animationType="slide"
        transparent
        onRequestClose={() => setShowPrivacyPicker(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setShowPrivacyPicker(false)}
        >
          <View className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-2" />
            <View className="px-5 py-3 border-b border-gray-100">
              <Text className="text-base font-bold text-gray-900">Change Privacy</Text>
              <Text className="text-xs text-gray-400 mt-0.5">Who can see this post?</Text>
            </View>

            {(["public", "followers", "private"] as const).map((v) => {
              const icons   = { public: "globe-outline", followers: "people-outline", private: "lock-closed-outline" } as const;
              const labels  = { public: "Public", followers: "Followers only", private: "Only me" };
              const descs   = { public: "Anyone can see this post", followers: "Only your accepted followers", private: "Only visible to you" };
              const current = post.visibility === v || (!post.visibility && v === "public");
              return (
                <TouchableOpacity
                  key={v}
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => handleUpdateVisibility(v)}
                  disabled={updatingPrivacy}
                >
                  <View className={`w-10 h-10 rounded-2xl items-center justify-center mr-3 ${current ? "bg-primary-50" : "bg-gray-100"}`}>
                    {updatingPrivacy && current ? (
                      <ActivityIndicator size="small" color={BRAND_GREEN} />
                    ) : (
                      <Ionicons name={icons[v]} size={20} color={current ? BRAND_GREEN : "#9ca3af"} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className={`font-semibold ${current ? "text-primary-800" : "text-gray-800"}`}>
                      {labels[v]}
                    </Text>
                    <Text className="text-xs text-gray-400 mt-0.5">{descs[v]}</Text>
                  </View>
                  {current && (
                    <Ionicons name="checkmark" size={18} color={BRAND_GREEN} />
                  )}
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 items-center"
              onPress={() => setShowPrivacyPicker(false)}
            >
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ══════════════════════════════════════════════════════
          COMMENTS MODAL
          ══════════════════════════════════════════════════════ */}

      {/* ══════════════════════════════════════════════════════
          EDIT POST MODAL
          ══════════════════════════════════════════════════════ */}
      <Modal
        visible={showEditModal}
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: "white" }}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
            {/* Header */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f3f4f6", paddingTop: insets.top + 16 }}>
              <TouchableOpacity onPress={() => setShowEditModal(false)} disabled={savingEdit}>
                <Text style={{ fontSize: 16, color: "#9ca3af" }}>Cancel</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Edit Post</Text>
              <TouchableOpacity onPress={saveEdit} disabled={savingEdit}>
                {savingEdit
                  ? <ActivityIndicator size="small" color={BRAND_GREEN} />
                  : <Text style={{ fontSize: 16, fontWeight: "600", color: BRAND_GREEN }}>Save</Text>
                }
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
              {/* Media */}
              <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16 }}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Media</Text>
                {editMedia !== null ? (
                  <View>
                    <View style={{ borderRadius: 16, overflow: "hidden" }}>
                      {(() => {
                        const isVideo = editMedia === "keep" ? !post?.image && !!post?.video : (editMedia as { type: string }).type === "video";
                        const uri = editMedia === "keep" ? (post?.image || post?.video || "") : (editMedia as { uri: string }).uri;
                        return isVideo ? (
                          <View style={{ height: 180, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center" }}>
                            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: BRAND_GREEN, alignItems: "center", justifyContent: "center" }}>
                              <Ionicons name="play" size={22} color="white" />
                            </View>
                            <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 8 }}>Video</Text>
                          </View>
                        ) : (
                          <Image source={{ uri }} style={{ width: "100%", height: 180 }} resizeMode="cover" />
                        );
                      })()}
                    </View>
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
                      <TouchableOpacity
                        style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 10, borderRadius: 16, backgroundColor: "#f3f4f6" }}
                        onPress={pickEditMedia}
                        disabled={savingEdit}
                      >
                        <Ionicons name="swap-horizontal-outline" size={16} color="#374151" />
                        <Text style={{ fontSize: 14, fontWeight: "500", color: "#374151", marginLeft: 6 }}>Change</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 10, borderRadius: 16, backgroundColor: "#fef2f2" }}
                        onPress={() => setEditMedia(null)}
                        disabled={savingEdit}
                      >
                        <Ionicons name="trash-outline" size={16} color="#ef4444" />
                        <Text style={{ fontSize: 14, fontWeight: "500", color: "#ef4444", marginLeft: 6 }}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={{ borderWidth: 2, borderStyle: "dashed", borderColor: "#e5e7eb", borderRadius: 16, alignItems: "center", justifyContent: "center", paddingVertical: 32 }}
                    onPress={pickEditMedia}
                    disabled={savingEdit}
                  >
                    <Ionicons name="image-outline" size={28} color="#9ca3af" />
                    <Text style={{ fontSize: 14, color: "#9ca3af", marginTop: 8 }}>Add Photo or Video</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={{ height: 1, backgroundColor: "#f3f4f6", marginHorizontal: 20, marginBottom: 4 }} />

              {/* Recipe fields */}
              {post && ((post.ingredients?.length ?? 0) > 0 || (post.instructions?.length ?? 0) > 0 || (post.steps?.length ?? 0) > 0) ? (
                <>
                  {/* Title */}
                  <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16 }}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Food Title</Text>
                    <TextInput
                      value={editTitle}
                      onChangeText={setEditTitle}
                      placeholder="Recipe name"
                      placeholderTextColor="#d1d5db"
                      style={{ fontSize: 20, color: "#111827", paddingVertical: 4 }}
                    />
                  </View>
                  <View style={{ height: 1, backgroundColor: "#f3f4f6", marginHorizontal: 20 }} />

                  {/* Caption */}
                  <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Caption</Text>
                    <TextInput
                      value={editDescription}
                      onChangeText={setEditDescription}
                      placeholder="What makes this dish special?"
                      placeholderTextColor="#d1d5db"
                      multiline
                      textAlignVertical="top"
                      style={{ fontSize: 15, color: "#111827", lineHeight: 24, minHeight: 80 }}
                    />
                  </View>
                  <View style={{ height: 1, backgroundColor: "#f3f4f6", marginHorizontal: 20 }} />

                  {/* Ingredients */}
                  <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                      <Text style={{ fontSize: 16, fontWeight: "600", color: "#1f2937" }}>Ingredients</Text>
                      <TouchableOpacity
                        onPress={() => setEditIngredients((p) => [...p, { name: "", amount: "" }])}
                        style={{ flexDirection: "row", alignItems: "center" }}
                      >
                        <Ionicons name="add" size={18} color={BRAND_GREEN} />
                        <Text style={{ fontSize: 14, color: BRAND_GREEN, fontWeight: "500", marginLeft: 2 }}>Add</Text>
                      </TouchableOpacity>
                    </View>
                    {editIngredients.map((ing, idx) => (
                      <View key={idx} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 8 }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#d1d5db", marginRight: 16 }} />
                        <TextInput
                          value={ing.name}
                          onChangeText={(v) => setEditIngredients((p) => p.map((x, i) => i === idx ? { ...x, name: v } : x))}
                          placeholder="Ingredient name"
                          placeholderTextColor="#d1d5db"
                          style={{ flex: 1, fontSize: 15, color: "#111827", paddingVertical: 6 }}
                        />
                        <TextInput
                          value={ing.amount}
                          onChangeText={(v) => setEditIngredients((p) => p.map((x, i) => i === idx ? { ...x, amount: v } : x))}
                          placeholder="Amount"
                          placeholderTextColor="#d1d5db"
                          style={{ width: 84, fontSize: 14, color: "#6B7280", textAlign: "right", paddingVertical: 6, marginRight: 12 }}
                        />
                        <TouchableOpacity
                          onPress={() => setEditIngredients((p) => p.filter((_, i) => i !== idx))}
                          disabled={editIngredients.length === 1}
                        >
                          <Ionicons name="remove-circle-outline" size={20} color={editIngredients.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  {/* Steps */}
                  <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                      <Text style={{ fontSize: 16, fontWeight: "600", color: "#1f2937" }}>Steps</Text>
                      <TouchableOpacity
                        onPress={() => setEditInstructions((p) => [...p, ""])}
                        style={{ flexDirection: "row", alignItems: "center" }}
                      >
                        <Ionicons name="add" size={18} color={BRAND_GREEN} />
                        <Text style={{ fontSize: 14, color: BRAND_GREEN, fontWeight: "500", marginLeft: 2 }}>Add step</Text>
                      </TouchableOpacity>
                    </View>
                    {editInstructions.map((step, idx) => (
                      <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", paddingVertical: 8 }}>
                        <Text style={{ fontSize: 13, fontWeight: "700", color: "#9ca3af", minWidth: 22, paddingTop: 8, marginRight: 14 }}>
                          {idx + 1}
                        </Text>
                        <TextInput
                          value={step}
                          onChangeText={(v) => setEditInstructions((p) => p.map((x, i) => i === idx ? v : x))}
                          placeholder={idx === 0 ? "First, what do you do?" : `Step ${idx + 1}...`}
                          placeholderTextColor="#d1d5db"
                          multiline
                          textAlignVertical="top"
                          style={{ flex: 1, fontSize: 15, color: "#111827", lineHeight: 24, paddingVertical: 6, marginRight: 12 }}
                        />
                        <TouchableOpacity
                          onPress={() => setEditInstructions((p) => p.filter((_, i) => i !== idx))}
                          disabled={editInstructions.length === 1}
                          style={{ paddingTop: 8 }}
                        >
                          <Ionicons name="remove-circle-outline" size={20} color={editInstructions.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                /* Simple post — caption only */
                <View style={{ paddingHorizontal: 20, paddingTop: 20 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Caption</Text>
                  <TextInput
                    value={editDescription}
                    onChangeText={setEditDescription}
                    placeholder="Share a food memory, tip, or moment..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    style={{ fontSize: 15, color: "#111827", lineHeight: 24, minHeight: 120 }}
                  />
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

    </View>
  );
};

export default RecipeDetailScreen;
