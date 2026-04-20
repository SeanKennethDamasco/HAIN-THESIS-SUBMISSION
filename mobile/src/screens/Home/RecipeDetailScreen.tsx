import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  StyleSheet,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../../api/uploadApi";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { FeedPost, PostComment, ReportReason, feedApi } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import ShareBottomSheet from "../../components/ShareBottomSheet";

type RecipeDetailRouteProp = RouteProp<FeedStackParamList, "RecipeDetail">;
type Nav = NativeStackNavigationProp<FeedStackParamList>;

const BRAND_GREEN = "#194132";
const BRAND_LIGHT = "#e8f5f0";

const REPORT_REASONS: { key: ReportReason; label: string; desc: string }[] = [
  { key: "spam",          label: "Spam",                    desc: "Unwanted or repetitive content"      },
  { key: "inappropriate", label: "Inappropriate Content",   desc: "Offensive or explicit material"      },
  { key: "harassment",    label: "Harassment or Bullying",  desc: "Targeted harmful behaviour"          },
  { key: "false_info",    label: "False Information",       desc: "Misleading or inaccurate content"    },
  { key: "other",         label: "Other",                   desc: "Something else not listed above"     },
];

const RecipeDetailScreen = () => {
  const route = useRoute<RecipeDetailRouteProp>();
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const { postId } = route.params;

  const { user: currentUser } = useAuthStore();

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
  const [submittingReport, setSubmittingReport] = useState(false);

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
  const [uploadingMedia, setUploadingMedia]       = useState(false);
  const [savingEdit, setSavingEdit]               = useState(false);

  // Comments
  const [showComments, setShowComments]         = useState(false);
  const [comments, setComments]                 = useState<PostComment[]>([]);
  const [newComment, setNewComment]             = useState("");
  const [loadingComments, setLoadingComments]   = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  const loadPost = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await feedApi.getRelatedPosts(postId);
      setPost(result.focalPost);
    } catch {
      Alert.alert("Error", "Could not load recipe.");
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [postId, navigation]);

  useEffect(() => { loadPost(); }, [loadPost]);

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

  // ── Like (optimistic, direct API, syncs store) ───────────────────────────
  const handleLike = async () => {
    if (!post) return;
    const wasLiked = post.isLiked;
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
      wasLiked ? await feedApi.unlikePost(post.id) : await feedApi.likePost(post.id);
    } catch {
      setPost(prev =>
        prev
          ? { ...prev, isLiked: wasLiked, likesCount: wasLiked ? prev.likesCount + 1 : prev.likesCount - 1 }
          : prev,
      );
      useFeedStore.setState(state => ({
        posts: state.posts.map(p =>
          p.id === post.id
            ? { ...p, isLiked: wasLiked, likesCount: wasLiked ? p.likesCount + 1 : p.likesCount - 1 }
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
      wasBookmarked ? await feedApi.removeBookmark(post.id) : await feedApi.bookmarkPost(post.id);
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
      Alert.alert("Error", "Could not delete post.");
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
      Alert.alert("Error", "Could not update privacy.");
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
      Alert.alert("Error", "Could not unfollow user.");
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
      Alert.alert("Error", "Could not block user.");
    }
  };

  // ── Report ───────────────────────────────────────────────────────────────
  const submitReport = async () => {
    if (!post || !selectedReason || submittingReport) return;
    setSubmittingReport(true);
    try {
      if (reportType === "post") {
        await feedApi.reportPost(post.id, selectedReason as ReportReason);
      } else {
        await feedApi.reportUser(post.user.id, selectedReason as ReportReason);
      }
      setShowReportSheet(false);
      setSelectedReason("");
      Alert.alert("Report Submitted", "Thank you. We will review it shortly.");
    } catch {
      Alert.alert("Error", "Failed to submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  // ── Open Comments ───────────────────────────────────────────────────────
  const openComments = async () => {
    setShowComments(true);
    setLoadingComments(true);
    try {
      const fetched = await feedApi.getComments(postId);
      setComments(fetched || []);
    } catch {
      Alert.alert("Error", "Could not load comments.");
    } finally {
      setLoadingComments(false);
    }
  };

  // ── Submit Comment ───────────────────────────────────────────────────────
  const submitComment = async () => {
    if (!newComment.trim() || submittingComment) return;
    Keyboard.dismiss();
    setSubmittingComment(true);
    try {
      const comment = await feedApi.addComment(postId, newComment.trim());
      setComments((prev) => [...prev, comment]);
      setNewComment("");
      setPost((prev) => prev ? { ...prev, commentsCount: prev.commentsCount + 1 } : prev);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p,
        ),
      }));
    } catch {
      Alert.alert("Error", "Could not submit comment.");
    } finally {
      setSubmittingComment(false);
    }
  };

  // ── Toggle Comment Like ──────────────────────────────────────────────────
  const toggleCommentLike = async (commentId: string) => {
    const comment = comments.find((c) => c.id === commentId);
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? { ...c, isLiked: !c.isLiked, likesCount: c.isLiked ? c.likesCount - 1 : c.likesCount + 1 }
          : c,
      ),
    );
    try {
      comment?.isLiked
        ? await feedApi.unlikeComment(postId, commentId)
        : await feedApi.likeComment(postId, commentId);
    } catch {
      // revert on failure
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? { ...c, isLiked: comment!.isLiked, likesCount: comment!.likesCount }
            : c,
        ),
      );
    }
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
      post.instructions && post.instructions.length > 0 ? (post.instructions as string[]) : []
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
        (post.ingredients && post.ingredients.length > 0) ||
        (post.instructions && post.instructions.length > 0);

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
      Alert.alert("Error", "Failed to save changes. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  // ── Render Comment ───────────────────────────────────────────────────────
  const renderComment = ({ item }: { item: PostComment }) => (
    <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {item.user.avatar ? (
          <Image source={{ uri: item.user.avatar }} style={{ width: 40, height: 40 }} />
        ) : (
          <Ionicons name="person" size={18} color="#9ca3af" />
        )}
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
          <Text style={{ fontWeight: "600", color: "#1f2937", fontSize: 14 }}>{item.user.name}</Text>
          {item.user.isVerified && (
            <View style={{ marginLeft: 4, width: 14, height: 14, borderRadius: 7, backgroundColor: BRAND_GREEN, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="checkmark" size={8} color="white" />
            </View>
          )}
        </View>
        <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22 }}>{item.content}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
          <Text style={{ fontSize: 12, color: "#9ca3af" }}>{formatTimeAgo(item.createdAt)}</Text>
          <TouchableOpacity
            style={{ flexDirection: "row", alignItems: "center", marginLeft: 16 }}
            onPress={() => toggleCommentLike(item.id)}
          >
            <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={13} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
            <Text style={{ fontSize: 12, color: "#9ca3af", marginLeft: 3 }}>{item.likesCount || 0}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  if (isLoading) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="large" color={BRAND_GREEN} />
      </View>
    );
  }

  if (!post) return null;

  const hasIngredients = !!(post.ingredients && post.ingredients.length > 0);
  const hasInstructions = !!(post.instructions && post.instructions.length > 0);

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
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 110 }}
      >
        {/* ── AUTHOR ROW ── */}
        <View className="flex-row items-center px-6 pt-3 pb-1">
          <TouchableOpacity
            className="flex-row items-center flex-1"
            activeOpacity={0.7}
            onPress={() => {
              if (isOwnPost) {
                (navigation as any).navigate("ProfileTab");
              } else {
                navigation.navigate("UserProfile", { userId: post.user.id });
              }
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
                {post.user.isPremium && (
                  <View
                    className="ml-1.5 px-1.5 py-0.5 rounded"
                    style={{ backgroundColor: BRAND_GREEN }}
                  >
                    <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
                  </View>
                )}
                {post.user.isVerified && (
                  <Ionicons
                    name="checkmark-circle"
                    size={15}
                    color={BRAND_GREEN}
                    style={{ marginLeft: 4 }}
                  />
                )}
              </View>
              <Text className="text-sm text-gray-400 mt-0.5">
                {formatTimeAgo(post.createdAt)}
              </Text>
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

        {/* ── TITLE + TAGS + DESCRIPTION ── */}
        <View className="px-6 pt-4">
          {!!post.title && (
            <Text className="text-2xl font-bold text-gray-900 mb-3">{post.title}</Text>
          )}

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

        {/* ── META ROW: cooking time / servings / difficulty ── */}
        {(post.cookingTime || post.servings) && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 24, paddingTop: 12, paddingBottom: 4, gap: 8 }}>
            {!!post.cookingTime && (
              <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}>
                <Ionicons name="time-outline" size={14} color="#6b7280" />
                <Text style={{ fontSize: 13, color: "#374151", fontWeight: "500", marginLeft: 5 }}>{post.cookingTime} min</Text>
              </View>
            )}
            {!!post.servings && (
              <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}>
                <Ionicons name="people-outline" size={14} color="#6b7280" />
                <Text style={{ fontSize: 13, color: "#374151", fontWeight: "500", marginLeft: 5 }}>{post.servings} pax</Text>
              </View>
            )}
          </View>
        )}

        {/* ── MEDIA: between description and ingredients ── */}
        {post.image ? (
          <View className="px-6 mt-5 mb-5">
            <Image
              source={{ uri: post.image }}
              style={{ width: "100%", aspectRatio: 1, borderRadius: 20 }}
              resizeMode="cover"
            />
          </View>
        ) : post.video ? (
          <View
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
          </View>
        ) : null}

        {/* ── ACCORDIONS ── */}
        <View className="px-6">
          {hasIngredients && (
            <View
              className="mb-3 rounded-2xl overflow-hidden"
              style={{ borderWidth: 1, borderColor: "#f3f4f6" }}
            >
              <TouchableOpacity
                className="flex-row items-center justify-between px-5 py-4"
                onPress={() => setIngredientsOpen(!ingredientsOpen)}
                activeOpacity={0.6}
              >
                <Text className="text-base font-bold text-gray-900">
                  Ingredients{" "}
                  <Text className="font-normal text-gray-400">
                    {post.ingredients!.length} items
                  </Text>
                </Text>
                <Ionicons
                  name={ingredientsOpen ? "chevron-up" : "chevron-down"}
                  size={18}
                  color="#9ca3af"
                />
              </TouchableOpacity>
              {ingredientsOpen && (
                <View className="px-5 pb-3">
                  {post.ingredients!.map((ing, i) => {
                    const name   = typeof ing === "string" ? ing : ing.name;
                    const amount = typeof ing === "string" ? "" : ing.amount;
                    return (
                      <View key={i} className="flex-row items-center justify-between py-3.5 border-b border-gray-100">
                        <Text className="text-base text-gray-900 flex-1">{name}</Text>
                        {!!amount && (
                          <Text className="text-sm font-medium ml-4" style={{ color: BRAND_GREEN }}>
                            {amount}
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {hasInstructions && (
            <View
              className="mb-6 rounded-2xl overflow-hidden"
              style={{ borderWidth: 1, borderColor: "#f3f4f6" }}
            >
              <TouchableOpacity
                className="flex-row items-center justify-between px-5 py-4"
                onPress={() => setStepsOpen(!stepsOpen)}
                activeOpacity={0.6}
              >
                <Text className="text-base font-bold text-gray-900">
                  Step-by-Step Instructions
                </Text>
                <Ionicons
                  name={stepsOpen ? "chevron-up" : "chevron-down"}
                  size={18}
                  color="#9ca3af"
                />
              </TouchableOpacity>
              {stepsOpen && (
                <View className="px-5 pb-3">
                  {post.instructions!.map((step, i) => (
                    <View key={i} className="flex-row items-start py-4 border-b border-gray-100">
                      <View
                        className="items-center justify-center rounded-full mr-4 shrink-0"
                        style={{ width: 32, height: 32, backgroundColor: BRAND_GREEN }}
                      >
                        <Text style={{ color: "white", fontSize: 13, fontWeight: "700" }}>{i + 1}</Text>
                      </View>
                      <Text className="text-base text-gray-900 flex-1 leading-7 pt-0.5">{step}</Text>
                    </View>
                  ))}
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

          <TouchableOpacity className="flex-row items-center" activeOpacity={0.6} onPress={openComments}>
            <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
            <Text className="text-sm text-gray-400 ml-1.5">{formatCount(post.commentsCount)}</Text>
          </TouchableOpacity>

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
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setShowReportSheet(false)}
        >
          <View className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-2" />
            <View className="px-5 py-3 border-b border-gray-100">
              <Text className="text-base font-bold text-gray-900">Report {reportType === "post" ? "Post" : "User"}</Text>
              <Text className="text-xs text-gray-400 mt-0.5">Select a reason below</Text>
            </View>

            {REPORT_REASONS.map((r) => (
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
                  <Text className="font-semibold text-gray-800">{r.label}</Text>
                  <Text className="text-xs text-gray-400 mt-0.5">{r.desc}</Text>
                </View>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl items-center"
              style={{
                backgroundColor: selectedReason && !submittingReport ? BRAND_GREEN : "#e5e7eb",
              }}
              onPress={submitReport}
              disabled={!selectedReason || submittingReport}
            >
              {submittingReport ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Text className="font-semibold" style={{ color: selectedReason ? "white" : "#9ca3af" }}>
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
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
      <Modal
        visible={showComments}
        animationType="slide"
        transparent
        onRequestClose={() => setShowComments(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
          <View style={{ flex: 1, justifyContent: "flex-end" }}>
            {/* Backdrop */}
            <TouchableOpacity
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
              activeOpacity={1}
              onPress={() => setShowComments(false)}
            />
            <View style={{ backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, height: "100%", overflow: "hidden" }}>
              {/* Handle */}
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 4 }} />

              {/* Header */}
              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
                <TouchableOpacity onPress={() => setShowComments(false)} style={{ padding: 4, marginLeft: -4, marginRight: 12 }}>
                  <Ionicons name="arrow-back" size={22} color="#374151" />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Comments</Text>
                  {post && (
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }} numberOfLines={1}>
                      {post.title ? `${post.title} · ` : ""}{post.user.name}
                    </Text>
                  )}
                </View>
                {post && (
                  <Text style={{ fontSize: 14, color: "#9ca3af" }}>{post.commentsCount}</Text>
                )}
              </View>

              {/* Comments List */}
              {loadingComments ? (
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                  <ActivityIndicator size="large" color={BRAND_GREEN} />
                </View>
              ) : (
                <FlatList
                  data={comments}
                  extraData={comments}
                  renderItem={renderComment}
                  keyExtractor={(item) => item.id}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 8, flexGrow: 1 }}
                  showsVerticalScrollIndicator={false}
                  ListEmptyComponent={
                    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 80 }}>
                      <Ionicons name="chatbubble-outline" size={52} color="#e5e7eb" />
                      <Text style={{ color: "#9ca3af", marginTop: 12, fontWeight: "500", fontSize: 16 }}>No comments yet</Text>
                      <Text style={{ color: "#d1d5db", fontSize: 14, marginTop: 4 }}>Be the first to comment</Text>
                    </View>
                  }
                />
              )}

              {/* Comment Input */}
              <View style={{
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: 16,
                paddingVertical: 12,
                paddingBottom: Platform.OS === "ios" ? 24 : 12,
                borderTopWidth: 1,
                borderTopColor: "#f3f4f6",
                backgroundColor: "white",
              }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", overflow: "hidden", marginRight: 12 }}>
                  {currentUser?.profile_image_url ? (
                    <Image source={{ uri: currentUser.profile_image_url }} style={{ width: 36, height: 36 }} />
                  ) : (
                    <Ionicons name="person" size={18} color="#9ca3af" />
                  )}
                </View>
                <TextInput
                  style={{ flex: 1, backgroundColor: "#f3f4f6", borderRadius: 24, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, color: "#1f2937" }}
                  placeholder="Write a comment..."
                  placeholderTextColor="#9ca3af"
                  value={newComment}
                  onChangeText={setNewComment}
                  multiline
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!newComment.trim() || submittingComment}
                  style={{
                    width: 36, height: 36, borderRadius: 18,
                    backgroundColor: newComment.trim() ? BRAND_GREEN : "#e5e7eb",
                    alignItems: "center", justifyContent: "center", marginLeft: 12,
                  }}
                >
                  {submittingComment ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons name="send" size={15} color={newComment.trim() ? "white" : "#9ca3af"} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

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
              {post && ((post.ingredients?.length ?? 0) > 0 || (post.instructions?.length ?? 0) > 0) ? (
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
