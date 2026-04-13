import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { feedApi, FeedPost, PostComment, ReportReason } from "../../api/feedApi";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../../api/uploadApi";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";

const ProfileScreen = () => {
  const navigation = useNavigation();
  const { user, loadUser } = useAuthStore();

  const [activeTab, setActiveTab] = useState<"posts" | "saved">("posts");
  const [stats, setStats] = useState({
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
  });
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [savedPosts, setSavedPosts] = useState<FeedPost[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Caption expand state
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());

  // Comments modal
  const [showComments, setShowComments] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [loadingComments, setLoadingComments] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Options bottom sheet
  const [activeDropdown, setActiveDropdown] = useState<FeedPost | null>(null);
  const activeDropdownRef = useRef<FeedPost | null>(null);

  // Delete confirm
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);

  // Privacy picker
  const [showPrivacyPicker, setShowPrivacyPicker] = useState(false);
  const [updatingPrivacy, setUpdatingPrivacy] = useState(false);

  // Edit post modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editIngredients, setEditIngredients] = useState<{ name: string; amount: string }[]>([]);
  const [editInstructions, setEditInstructions] = useState<string[]>([]);
  const [editMedia, setEditMedia] = useState<{ uri: string; type: "image" | "video" } | "keep" | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Report modal
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportType, setReportType] = useState<"post" | "user" | null>(null);
  const [selectedReason, setSelectedReason] = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const reportTargetRef = useRef<FeedPost | null>(null);

  // Block confirm
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);

  // Share modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareModalPost, setShareModalPost] = useState<FeedPost | null>(null);

  // Media viewer
  const [showMediaViewer, setShowMediaViewer] = useState(false);
  const [mediaViewerPost, setMediaViewerPost] = useState<FeedPost | null>(null);

  const REPORT_REASONS: { key: ReportReason; label: string }[] = [
    { key: "spam", label: "Spam" },
    { key: "inappropriate", label: "Inappropriate Content" },
    { key: "harassment", label: "Harassment or Bullying" },
    { key: "false_info", label: "False Information" },
    { key: "other", label: "Other" },
  ];

  // ── Data fetching ──────────────────────────────────────────────────────────
  const fetchProfileData = useCallback(async () => {
    try {
      await Promise.all([
        loadUser(),
        feedApi.getProfileStats().then(setStats),
        feedApi.getMyPosts().then(setPosts),
        feedApi.getBookmarkedPosts().then(setSavedPosts),
      ]);
    } catch (error) {
      console.error("Error fetching profile data:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [loadUser]);

  useFocusEffect(
    useCallback(() => {
      fetchProfileData();
    }, [fetchProfileData])
  );

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchProfileData();
  }, [fetchProfileData]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const formatCount = (count: number): string => {
    if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
    if (count >= 1000) return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}K`;
    return count.toString();
  };

  const formatTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));
    if (diffInMinutes < 1) return "Just now";
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)}h ago`;
    return `${Math.floor(diffInMinutes / 1440)}d ago`;
  };

  const isOwnPost = (userId: string) => user?.user_id === userId;

  const currentPosts = activeTab === "posts" ? posts : savedPosts;

  // ── Caption expand ─────────────────────────────────────────────────────────
  const toggleCaption = (postId: string) =>
    setExpandedCaptions((prev) => { const n = new Set(prev); n.has(postId) ? n.delete(postId) : n.add(postId); return n; });

  // ── Like / Bookmark ────────────────────────────────────────────────────────
  const updateBothLists = (updater: (prev: FeedPost[]) => FeedPost[]) => {
    setPosts(updater);
    setSavedPosts(updater);
  };

  const toggleLike = async (postId: string) => {
    const target = [...posts, ...savedPosts].find((p) => p.id === postId);
    if (!target) return;
    const wasLiked = target.isLiked;
    updateBothLists((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, isLiked: !wasLiked, likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1 }
          : p
      )
    );
    try {
      if (wasLiked) await feedApi.unlikePost(postId);
      else await feedApi.likePost(postId);
    } catch {
      updateBothLists((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, isLiked: wasLiked, likesCount: target.likesCount } : p
        )
      );
    }
  };

  const toggleBookmark = async (postId: string) => {
    const target = [...posts, ...savedPosts].find((p) => p.id === postId);
    if (!target) return;
    const wasBookmarked = target.isBookmarked;
    updateBothLists((prev) =>
      prev.map((p) => p.id === postId ? { ...p, isBookmarked: !wasBookmarked } : p)
    );
    try {
      if (wasBookmarked) await feedApi.removeBookmark(postId);
      else await feedApi.bookmarkPost(postId);
    } catch {
      updateBothLists((prev) =>
        prev.map((p) => p.id === postId ? { ...p, isBookmarked: wasBookmarked } : p)
      );
    }
  };

  // ── Comments ───────────────────────────────────────────────────────────────
  const openComments = async (post: FeedPost) => {
    setSelectedPost(post);
    setShowComments(true);
    setLoadingComments(true);
    try {
      const fetched = await feedApi.getComments(post.id);
      setComments(fetched || []);
    } catch {
      setComments([]);
    } finally {
      setLoadingComments(false);
    }
  };

  const submitComment = async () => {
    if (!newComment.trim() || !selectedPost || submittingComment) return;
    setSubmittingComment(true);
    try {
      const comment = await feedApi.addComment(selectedPost.id, newComment.trim());
      setComments((prev) => [...prev, comment]);
      setNewComment("");
      updateBothLists((prev) =>
        prev.map((p) => p.id === selectedPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p)
      );
    } catch {
      console.error("Failed to submit comment");
    } finally {
      setSubmittingComment(false);
    }
  };

  const toggleCommentLike = async (commentId: string) => {
    const comment = comments.find((c) => c.id === commentId);
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? { ...c, isLiked: !c.isLiked, likesCount: c.isLiked ? c.likesCount - 1 : c.likesCount + 1 }
          : c
      )
    );
    try {
      if (comment?.isLiked) await feedApi.unlikeComment(selectedPost!.id, commentId);
      else await feedApi.likeComment(selectedPost!.id, commentId);
    } catch {
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? { ...c, isLiked: !c.isLiked, likesCount: c.isLiked ? c.likesCount - 1 : c.likesCount + 1 }
            : c
        )
      );
    }
  };

  // ── Options menu ───────────────────────────────────────────────────────────
  const openOptionsMenu = (post: FeedPost) => {
    activeDropdownRef.current = post;
    setActiveDropdown(post);
  };

  // ── Report ─────────────────────────────────────────────────────────────────
  const openReportModal = (type: "post" | "user") => {
    reportTargetRef.current = activeDropdown;
    setReportType(type);
    setSelectedReason("");
    setOtherReasonText("");
    setActiveDropdown(null);
    setShowReportModal(true);
  };

  const submitReport = async () => {
    const target = reportTargetRef.current;
    if (!selectedReason || !target || submittingReport) return;
    if (selectedReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      if (reportType === "post") await feedApi.reportPost(target.id, selectedReason as ReportReason);
      else if (reportType === "user") await feedApi.reportUser(target.user.id, selectedReason as ReportReason);
      setShowReportModal(false);
      Alert.alert("Report Submitted", "Thank you for your report. We will review it shortly.");
    } catch {
      Alert.alert("Error", "Failed to submit report. Please try again.");
    } finally {
      setSubmittingReport(false);
    }
  };

  // ── Edit post ──────────────────────────────────────────────────────────────
  const openEditModal = (post: FeedPost) => {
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
      setEditMedia({ uri: asset.uri, type: asset.type === "video" ? "video" : "image" });
    }
  };

  const saveEdit = async () => {
    const target = activeDropdownRef.current;
    if (!target || savingEdit) return;
    setSavingEdit(true);
    try {
      const isRecipe =
        (target.ingredients && target.ingredients.length > 0) ||
        (target.instructions && target.instructions.length > 0);

      let imageUpdate: string | null | undefined = undefined;
      let videoUpdate: string | null | undefined = undefined;

      if (editMedia === null) {
        if (target.image) imageUpdate = null;
        if (target.video) videoUpdate = null;
      } else if (editMedia !== "keep") {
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
        ingredients: isRecipe ? editIngredients.filter((i) => i.name.trim()) : null,
        instructions: isRecipe ? editInstructions.filter((s) => s.trim()) : null,
        ...(imageUpdate !== undefined && { image: imageUpdate }),
        ...(videoUpdate !== undefined && { video: videoUpdate }),
      });

      updateBothLists((prev) =>
        prev.map((p) => p.id === target.id ? { ...p, ...updated } : p)
      );
      setShowEditModal(false);
    } catch {
      Alert.alert("Error", "Failed to save changes. Please try again.");
    } finally {
      setSavingEdit(false);
    }
  };

  // ── Delete post ────────────────────────────────────────────────────────────
  const confirmDelete = async () => {
    const target = activeDropdownRef.current;
    if (!target || deletingPost) return;
    setDeletingPost(true);
    try {
      await feedApi.deletePost(target.id);
      setPosts((prev) => prev.filter((p) => p.id !== target.id));
      setSavedPosts((prev) => prev.filter((p) => p.id !== target.id));
      setStats((prev) => ({ ...prev, postsCount: Math.max(0, prev.postsCount - 1) }));
      setShowDeleteConfirm(false);
      setActiveDropdown(null);
    } catch {
      Alert.alert("Error", "Failed to delete post. Please try again.");
    } finally {
      setDeletingPost(false);
    }
  };

  // ── Privacy ────────────────────────────────────────────────────────────────
  const handleUpdateVisibility = async (v: "public" | "followers" | "private") => {
    const target = activeDropdownRef.current;
    if (!target || updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await feedApi.updatePostVisibility(target.id, v);
      updateBothLists((prev) =>
        prev.map((p) => p.id === target.id ? { ...p, visibility: v } : p)
      );
      setShowPrivacyPicker(false);
      setActiveDropdown(null);
    } catch {
      Alert.alert("Error", "Failed to update privacy. Please try again.");
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  // ── Block ──────────────────────────────────────────────────────────────────
  const confirmBlock = async () => {
    const target = activeDropdownRef.current;
    if (!target || blockingUser) return;
    setBlockingUser(true);
    try {
      await feedApi.blockUser(target.user.id);
      updateBothLists((prev) => prev.filter((p) => p.user.id !== target.user.id));
      setShowBlockConfirm(false);
    } catch {
      Alert.alert("Error", "Failed to block user. Please try again.");
    } finally {
      setBlockingUser(false);
    }
  };

  // ── Unfollow (for saved posts from other users) ────────────────────────────
  const handleUnfollow = async () => {
    const target = activeDropdownRef.current;
    if (!target) return;
    setActiveDropdown(null);
    try {
      await feedApi.unfollowUser(target.user.id);
    } catch {
      Alert.alert("Error", "Failed to unfollow. Please try again.");
    }
  };

  // ── Share ──────────────────────────────────────────────────────────────────
  const handleOpenShare = (post: FeedPost) => {
    setShareModalPost(post);
    setShowShareModal(true);
  };

  // ── Media viewer ───────────────────────────────────────────────────────────
  const openMediaViewer = (post: FeedPost) => {
    setMediaViewerPost({ ...post });
    setShowMediaViewer(true);
  };

  const handleMediaLike = () => {
    if (!mediaViewerPost) return;
    const wasLiked = mediaViewerPost.isLiked;
    const newCount = wasLiked ? mediaViewerPost.likesCount - 1 : mediaViewerPost.likesCount + 1;
    setMediaViewerPost((p) => p ? { ...p, isLiked: !wasLiked, likesCount: newCount } : p);
    updateBothLists((prev) =>
      prev.map((p) =>
        p.id === mediaViewerPost.id ? { ...p, isLiked: !wasLiked, likesCount: newCount } : p
      )
    );
    if (wasLiked) feedApi.unlikePost(mediaViewerPost.id).catch(() => {});
    else feedApi.likePost(mediaViewerPost.id).catch(() => {});
  };

  const handleMediaBookmark = () => {
    if (!mediaViewerPost) return;
    const wasBookmarked = mediaViewerPost.isBookmarked;
    setMediaViewerPost((p) => p ? { ...p, isBookmarked: !wasBookmarked } : p);
    updateBothLists((prev) =>
      prev.map((p) => p.id === mediaViewerPost.id ? { ...p, isBookmarked: !wasBookmarked } : p)
    );
    if (wasBookmarked) feedApi.removeBookmark(mediaViewerPost.id).catch(() => {});
    else feedApi.bookmarkPost(mediaViewerPost.id).catch(() => {});
  };

  const handleMediaComment = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => openComments(mediaViewerPost), 200);
  };

  const handleMediaShare = () => {
    if (!mediaViewerPost) return;
    setShowMediaViewer(false);
    setTimeout(() => handleOpenShare(mediaViewerPost), 200);
  };

  // ── Post card ──────────────────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isCaptionExpanded = expandedCaptions.has(item.id);
    const isRecipePost      = !!(
      (item.ingredients && item.ingredients.length > 0) ||
      (item.instructions && item.instructions.length > 0)
    );
    const own = isOwnPost(item.user.id);

    // ── User Header ──────────────────────────────────────────────────────────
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
            {item.user.isVerified && (
              <View className="ml-1 w-4 h-4 rounded-full bg-primary-600 items-center justify-center">
                <Ionicons name="checkmark" size={9} color="white" />
              </View>
            )}
            {item.user.isPremium && (
              <View className="ml-1.5 px-1.5 py-0.5 rounded" style={{ backgroundColor: "#194132" }}>
                <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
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
        <TouchableOpacity
          className="p-1"
          activeOpacity={0.6}
          onPress={() => openOptionsMenu(item)}
        >
          <Ionicons name="ellipsis-horizontal" size={22} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    // ── Caption with "See More" ──────────────────────────────────────────────
    const Caption = !!item.description ? (
      <View className="px-5 mt-3">
        <Text
          className="text-base text-gray-900 leading-[26px]"
          numberOfLines={isCaptionExpanded ? undefined : 3}
        >
          {item.description}
        </Text>
        {!isCaptionExpanded && item.description.length > 120 && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-primary-700 mt-1.5">See more</Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-gray-400 mt-1.5">See less</Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    // ── Status Banner (pending / rejected / permanently_rejected) ────────────
    const postStatus = item.status;
    const isApproved = !postStatus || postStatus === "approved";

    const StatusBanner = !isApproved ? (
      <View style={{ marginHorizontal: 20, marginTop: 12, marginBottom: 16, borderRadius: 14, overflow: "hidden" }}>
        {/* ── Pending / Resubmitted ── */}
        {(postStatus === "pending" || postStatus === "resubmitted") && (
          <View style={{ backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
              <Ionicons name="time-outline" size={16} color="#d97706" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#92400e", marginLeft: 6 }}>
                {postStatus === "resubmitted" ? "Resubmitted · Under Review" : "Under Review"}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: "#b45309", lineHeight: 18 }}>
              {postStatus === "resubmitted"
                ? "Your edited post has been resubmitted and is waiting for admin approval."
                : "Your post is waiting for admin approval before it appears in the feed."}
            </Text>
          </View>
        )}

        {/* ── Rejected (can still edit) ── */}
        {postStatus === "rejected" && (
          <View style={{ backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
              <Ionicons name="close-circle" size={16} color="#dc2626" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#991b1b", marginLeft: 6 }}>
                Post Rejected
              </Text>
            </View>
            {!!item.rejectionReason && (
              <Text style={{ fontSize: 12, color: "#b91c1c", lineHeight: 18, marginBottom: 10 }}>
                {item.rejectionReason}
              </Text>
            )}
            {item.canResubmit && (
              <TouchableOpacity
                activeOpacity={0.8}
                style={{ backgroundColor: "#194132", borderRadius: 10, paddingVertical: 10, alignItems: "center" }}
                onPress={() => (navigation as any).navigate("CreatePost", { resubmitPostId: item.id, post: item })}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: "white" }}>Edit & Resubmit</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ── Permanently Rejected ── */}
        {postStatus === "permanently_rejected" && (
          <View style={{ backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fca5a5", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
              <Ionicons name="ban-outline" size={16} color="#dc2626" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#991b1b", marginLeft: 6 }}>
                Not Approved
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: "#b91c1c", lineHeight: 18 }}>
              {item.rejectionReason
                ? item.rejectionReason
                : "This post did not meet our community guidelines and cannot be reposted."}
            </Text>
          </View>
        )}
      </View>
    ) : null;

    // ── Engagement Bar ───────────────────────────────────────────────────────
    const EngagementBar = (
      <View style={{ opacity: isApproved ? 1 : 0.35 }} className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => isApproved && toggleLike(item.id)}
          activeOpacity={isApproved ? 0.6 : 1}
        >
          <Ionicons
            name={item.isLiked ? "heart" : "heart-outline"}
            size={24}
            color={item.isLiked ? "#ef4444" : "#9ca3af"}
          />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => isApproved && openComments(item)}
          activeOpacity={isApproved ? 0.6 : 1}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>

        <View className="flex-1" />

        <TouchableOpacity
          className="mr-6"
          onPress={() => isApproved && toggleBookmark(item.id)}
          activeOpacity={isApproved ? 0.6 : 1}
        >
          <Ionicons
            name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
            size={24}
            color={item.isBookmarked ? "#194132" : "#9ca3af"}
          />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={isApproved ? 0.6 : 1}
          onPress={() => isApproved && handleOpenShare(item)}
        >
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    return (
      <View className="bg-white">
        {UserHeader}

        {/* ══════════════════════════════════════
            RECIPE POST  (tap media → RecipeDetailScreen)
            Order: Title → Tags → Caption → Media
            ══════════════════════════════════════ */}
        {isRecipePost ? (
          <>
            {/* 1. Food title — tappable → RecipeDetailScreen */}
            {!!item.title && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-2 mb-2"
              >
                <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>
                  {item.title}
                </Text>
              </TouchableOpacity>
            )}

            {/* 2. Tag chips */}
            {item.tags && item.tags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 6 }}
              >
                {item.tags.map((tag, index) => (
                  <View key={index} className="bg-primary-50 px-4 py-1.5 rounded-full mr-2">
                    <Text className="text-sm font-medium text-primary-700">{tag}</Text>
                  </View>
                ))}
              </ScrollView>
            )}

            {/* 3. Caption */}
            {Caption}

            {/* 4. Media — tappable → RecipeDetailScreen */}
            {item.image ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-4"
              >
                <Image
                  source={{ uri: item.image }}
                  style={{ width: "100%", height: 340, borderRadius: 20 }}
                  resizeMode="cover"
                />
              </TouchableOpacity>
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-4"
              >
                <View
                  style={{ height: 340, borderRadius: 20, overflow: "hidden" }}
                  className="bg-gray-100 items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 mt-2">Tap to view recipe</Text>
                </View>
              </TouchableOpacity>
            ) : null}

          </>
        ) : (
          /* ══════════════════════════════════════
             SIMPLE POST
             Order: Caption → Media (tappable → MediaViewerModal)
             ══════════════════════════════════════ */
          <>
            {Caption}
            {item.image ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <Image
                  source={{ uri: item.image }}
                  style={{ width: "100%", height: 340, borderRadius: 20 }}
                  resizeMode="cover"
                />
              </TouchableOpacity>
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => openMediaViewer(item)}
                className="px-5 mt-4"
              >
                <View
                  style={{ height: 340, borderRadius: 20, overflow: "hidden" }}
                  className="bg-gray-100 items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 mt-2">Tap to play</Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </>
        )}

        {StatusBanner}

        {EngagementBar}

        {/* Post spacer */}
        <View className="h-4 bg-gray-50" />
      </View>
    );
  };

  // ── Comments row ───────────────────────────────────────────────────────────
  const renderComment = ({ item }: { item: PostComment }) => (
    <View className="flex-row px-4 py-3">
      <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
        {item.user.avatar ? (
          <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={18} color="#9ca3af" />
        )}
      </View>
      <View className="flex-1 ml-3">
        <View className="flex-row items-center mb-1">
          <Text className="font-semibold text-gray-800 text-sm">{item.user.name}</Text>
          {item.user.isVerified && (
            <View className="ml-1 w-3.5 h-3.5 rounded-full bg-primary-500 items-center justify-center">
              <Ionicons name="checkmark" size={8} color="white" />
            </View>
          )}
        </View>
        <Text className="text-sm text-gray-700 leading-[22px]">{item.content}</Text>
        <View className="flex-row items-center mt-2">
          <Text className="text-xs text-gray-400">{formatTimeAgo(item.createdAt)}</Text>
          <TouchableOpacity
            className="flex-row items-center ml-4"
            onPress={() => toggleCommentLike(item.id)}
          >
            <Ionicons
              name={item.isLiked ? "heart" : "heart-outline"}
              size={14}
              color={item.isLiked ? "#ef4444" : "#9ca3af"}
            />
            <Text className="text-xs text-gray-400 ml-1">{item.likesCount || 0}</Text>
          </TouchableOpacity>
          <TouchableOpacity className="ml-4">
            <Text className="text-xs text-gray-500 font-medium">Reply</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // ── Profile header ─────────────────────────────────────────────────────────
  const ProfileHeader = () => (
    <View>
      {/* Top buttons */}
      <View className="flex-row items-center justify-end gap-3 mx-6 mt-2">
        <TouchableOpacity
          onPress={() => (navigation as any).navigate("Update")}
          className="bg-[#1B4332] rounded-xl"
        >
          <Text className="text-white px-8 py-3">Edit Profile</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => (navigation as any).navigate("AccountProfile")}
          className="bg-[#DEE1E2] rounded-full p-4"
        >
          <Image source={require("../../../assets/images/settings.png")} className="h-6 w-6" />
        </TouchableOpacity>
      </View>

      {/* Profile Info */}
      <View className="items-center mt-6">
        <View className="w-24 h-24 rounded-full bg-primary-500 justify-center items-center mb-4 shadow-lg">
          {user?.profile_image_url ? (
            <Image source={{ uri: user.profile_image_url }} className="w-full h-full rounded-full" />
          ) : (
            <Text className="text-4xl font-bold text-white">
              {user?.username?.charAt(0).toUpperCase() || "U"}
            </Text>
          )}
        </View>
        <Text className="font-medium text-xl">{user?.display_name}</Text>
        {user?.bio ? <Text className="text-gray-500 mt-1">{user.bio}</Text> : null}
      </View>

      {/* Stats Row */}
      <View className="flex-row justify-center items-center mt-6 mb-4 gap-10">
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.followersCount)}</Text>
          <Text className="text-sm text-gray-400">Followers</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.followingCount)}</Text>
          <Text className="text-sm text-gray-400">Following</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.postsCount)}</Text>
          <Text className="text-sm text-gray-400">Posts</Text>
        </View>
      </View>

      {/* Tabs */}
      <View className="flex-row border-b border-gray-200">
        <TouchableOpacity
          className={`flex-1 items-center py-3 ${activeTab === "posts" ? "border-b-2 border-[#E8763A]" : ""}`}
          onPress={() => setActiveTab("posts")}
        >
          <Text className={`text-base font-medium ${activeTab === "posts" ? "text-[#E8763A]" : "text-gray-400"}`}>
            Posts
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          className={`flex-1 items-center py-3 ${activeTab === "saved" ? "border-b-2 border-[#E8763A]" : ""}`}
          onPress={() => setActiveTab("saved")}
        >
          <Text className={`text-base font-medium ${activeTab === "saved" ? "text-[#E8763A]" : "text-gray-400"}`}>
            Saved Recipes
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-[#EEF8F5] justify-center items-center">
        <ActivityIndicator size="large" color="#194132" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white">
      {/* Fixed Profile Header */}
      <ProfileHeader />

      {/* Scrollable Posts */}
      <FlatList
        data={currentPosts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={["#194132"]}
            tintColor="#194132"
          />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16 px-8">
            <Ionicons
              name={activeTab === "posts" ? "document-text-outline" : "bookmark-outline"}
              size={64}
              color="#d1d5db"
            />
            <Text className="text-lg font-semibold text-gray-400 mt-4 text-center">
              {activeTab === "posts" ? "No posts yet" : "No saved recipes yet"}
            </Text>
            <Text className="text-sm text-gray-300 mt-2 text-center">
              {activeTab === "posts"
                ? "Create your first post to share with others"
                : "Bookmark recipes from the feed to see them here"}
            </Text>
          </View>
        }
      />

      {/* ── Comments Modal ── */}
      <Modal
        visible={showComments}
        animationType="slide"
        transparent
        onRequestClose={() => setShowComments(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
          <View style={{ flex: 1, justifyContent: "flex-end" }}>
            <TouchableOpacity
              style={{ ...StyleSheet.absoluteFillObject }}
              activeOpacity={1}
              onPress={() => setShowComments(false)}
            />
            <View style={{ backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, height: "100%", overflow: "hidden" }}>
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 4 }} />

              <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
                <TouchableOpacity onPress={() => setShowComments(false)} className="p-1 -ml-1 mr-3">
                  <Ionicons name="arrow-back" size={22} color="#374151" />
                </TouchableOpacity>
                <View className="flex-1">
                  <Text className="text-base font-bold text-gray-900">Comments</Text>
                  {selectedPost && (
                    <Text className="text-xs text-gray-400 mt-0.5" numberOfLines={1}>
                      {selectedPost.title ? `${selectedPost.title} · ` : ""}{selectedPost.user.name}
                    </Text>
                  )}
                </View>
                {selectedPost && (
                  <Text className="text-sm text-gray-400">{selectedPost.commentsCount}</Text>
                )}
              </View>

              {loadingComments ? (
                <View className="flex-1 items-center justify-center">
                  <ActivityIndicator size="large" color="#194132" />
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
                    <View className="flex-1 items-center justify-center py-20">
                      <Ionicons name="chatbubble-outline" size={52} color="#e5e7eb" />
                      <Text className="text-gray-400 mt-3 font-medium text-base">No comments yet</Text>
                      <Text className="text-gray-300 text-sm mt-1">Be the first to comment</Text>
                    </View>
                  }
                />
              )}

              <View
                className="flex-row items-center px-4 py-3 border-t border-gray-100 bg-white"
                style={{ paddingBottom: Platform.OS === "ios" ? 24 : 12 }}
              >
                <View className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center overflow-hidden mr-3">
                  {user?.profile_image_url ? (
                    <Image source={{ uri: user.profile_image_url }} style={{ width: 36, height: 36 }} />
                  ) : (
                    <Ionicons name="person" size={18} color="#9ca3af" />
                  )}
                </View>
                <TextInput
                  className="flex-1 bg-gray-100 rounded-full px-4 py-2 text-sm text-gray-800"
                  placeholder="Write a comment..."
                  placeholderTextColor="#9ca3af"
                  value={newComment}
                  onChangeText={setNewComment}
                  multiline
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!newComment.trim() || submittingComment}
                  className="w-9 h-9 rounded-full items-center justify-center ml-3"
                  style={{ backgroundColor: newComment.trim() ? "#194132" : "#e5e7eb" }}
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

      {/* ── Post Options Bottom Sheet ── */}
      <Modal
        visible={!!activeDropdown}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveDropdown(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setActiveDropdown(null)}
        >
          <View className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-4" />
            {activeDropdown && (
              <Text className="text-xs text-gray-400 px-5 mb-3 uppercase tracking-widest font-medium">
                {activeDropdown.title || "Post options"}
              </Text>
            )}

            {activeDropdown && isOwnPost(activeDropdown.user.id) ? (
              /* ── OWNER ACTIONS ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => {
                    const post = activeDropdown;
                    setActiveDropdown(null);
                    setTimeout(() => openEditModal(post), 300);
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
                    <Text className="text-xs text-gray-400 mt-0.5">
                      {(activeDropdown.ingredients?.length ?? 0) > 0 || (activeDropdown.instructions?.length ?? 0) > 0
                        ? "Edit title, caption, ingredients & steps"
                        : "Edit your caption"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => setShowPrivacyPicker(true)}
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
                      Currently: {activeDropdown.visibility ?? "public"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4"
                  onPress={() => setShowDeleteConfirm(true)}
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
              /* ── VIEWER ACTIONS (for saved posts from other users) ── */
              <>
                <TouchableOpacity
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => openReportModal("post")}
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
                      Stop seeing {activeDropdown?.user.name}'s posts
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  className="flex-row items-center px-5 py-4"
                  onPress={() => setShowBlockConfirm(true)}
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
                      Block {activeDropdown?.user.name} from your feed
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 items-center"
              onPress={() => setActiveDropdown(null)}
            >
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Privacy Picker Modal ── */}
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
              const icons = { public: "globe-outline", followers: "people-outline", private: "lock-closed-outline" } as const;
              const labels = { public: "Public", followers: "Followers only", private: "Only me" };
              const descs = { public: "Anyone can see this post", followers: "Only your accepted followers", private: "Only visible to you" };
              const isCurrent = activeDropdown?.visibility === v || (!activeDropdown?.visibility && v === "public");
              return (
                <TouchableOpacity
                  key={v}
                  className="flex-row items-center px-5 py-4 border-b border-gray-50"
                  onPress={() => handleUpdateVisibility(v)}
                  disabled={updatingPrivacy}
                >
                  <View className={`w-10 h-10 rounded-2xl items-center justify-center mr-3 ${isCurrent ? "bg-primary-50" : "bg-gray-100"}`}>
                    {updatingPrivacy && isCurrent ? (
                      <ActivityIndicator size="small" color="#194132" />
                    ) : (
                      <Ionicons name={icons[v]} size={20} color={isCurrent ? "#194132" : "#9ca3af"} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className={`font-semibold ${isCurrent ? "text-primary-800" : "text-gray-800"}`}>{labels[v]}</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">{descs[v]}</Text>
                  </View>
                  {isCurrent && <Ionicons name="checkmark" size={18} color="#194132" />}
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

      {/* ── Delete Confirmation Modal ── */}
      <Modal
        visible={showDeleteConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowDeleteConfirm(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View className="bg-white rounded-3xl p-6 w-full">
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fef2f2" }}>
              <Image
                source={require("../../../assets/images/trash-xmark-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text className="text-lg font-bold text-gray-900 text-center">Delete Post?</Text>
            <Text className="text-sm text-gray-400 text-center mt-2 leading-5">
              This will permanently remove the post
              {activeDropdown && ((activeDropdown.ingredients?.length ?? 0) > 0 || (activeDropdown.instructions?.length ?? 0) > 0)
                ? " and its recipe"
                : ""}. This cannot be undone.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-gray-100 items-center"
                onPress={() => setShowDeleteConfirm(false)}
                disabled={deletingPost}
              >
                <Text className="font-semibold text-gray-600">Cancel</Text>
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
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View className="bg-white rounded-3xl p-6 w-full">
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fff7ed" }}>
              <Image
                source={require("../../../assets/images/user-forbidden-alt-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text className="text-lg font-bold text-gray-900 text-center">
              Block {activeDropdownRef.current?.user.name}?
            </Text>
            <Text className="text-sm text-gray-400 text-center mt-2 leading-5">
              Their posts will no longer appear in your feed. You can unblock them later from your settings.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                className="flex-1 py-3.5 rounded-2xl bg-gray-100 items-center"
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
              >
                <Text className="font-semibold text-gray-600">Cancel</Text>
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
      <Modal
        visible={showEditModal}
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
            <View className="flex-row items-center justify-between px-5 py-4 border-b border-gray-100">
              <TouchableOpacity onPress={() => setShowEditModal(false)} disabled={savingEdit}>
                <Text className="text-base text-gray-400">Cancel</Text>
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900">Edit Post</Text>
              <TouchableOpacity onPress={saveEdit} disabled={savingEdit}>
                {savingEdit ? (
                  <ActivityIndicator size="small" color="#194132" />
                ) : (
                  <Text className="text-base font-semibold text-primary-800">Save</Text>
                )}
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
              {/* Media Section */}
              <View className="px-5 pt-5 pb-4">
                <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Media</Text>
                {editMedia !== null ? (
                  <View>
                    <View style={{ borderRadius: 16, overflow: "hidden" }}>
                      {(() => {
                        const post = activeDropdownRef.current;
                        const isVideo =
                          editMedia === "keep"
                            ? !post?.image && !!post?.video
                            : (editMedia as { uri: string; type: string }).type === "video";
                        const uri =
                          editMedia === "keep"
                            ? post?.image || post?.video || ""
                            : (editMedia as { uri: string }).uri;
                        return isVideo ? (
                          <View style={{ height: 180, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center" }}>
                            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
                              <Ionicons name="play" size={22} color="white" />
                            </View>
                            <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 8 }}>Video</Text>
                          </View>
                        ) : (
                          <Image source={{ uri }} style={{ width: "100%", height: 180 }} resizeMode="cover" />
                        );
                      })()}
                    </View>
                    <View className="flex-row gap-2 mt-3">
                      <TouchableOpacity
                        className="flex-1 flex-row items-center justify-center py-2.5 rounded-2xl bg-gray-100"
                        onPress={pickEditMedia}
                        disabled={savingEdit}
                      >
                        <Ionicons name="swap-horizontal-outline" size={16} color="#374151" />
                        <Text className="text-sm font-medium text-gray-700 ml-1.5">Change</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        className="flex-1 flex-row items-center justify-center py-2.5 rounded-2xl bg-red-50"
                        onPress={() => setEditMedia(null)}
                        disabled={savingEdit}
                      >
                        <Ionicons name="trash-outline" size={16} color="#ef4444" />
                        <Text className="text-sm font-medium text-red-500 ml-1.5">Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    className="border-2 border-dashed border-gray-200 rounded-2xl items-center justify-center py-8"
                    onPress={pickEditMedia}
                    disabled={savingEdit}
                  >
                    <Ionicons name="image-outline" size={28} color="#9ca3af" />
                    <Text className="text-sm text-gray-400 mt-2">Add Photo or Video</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View className="h-px bg-gray-100 mx-5 mb-1" />

              {/* Recipe fields */}
              {activeDropdownRef.current &&
              ((activeDropdownRef.current.ingredients?.length ?? 0) > 0 ||
                (activeDropdownRef.current.instructions?.length ?? 0) > 0) ? (
                <>
                  <View className="px-5 pt-5 pb-4">
                    <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Food Title</Text>
                    <TextInput
                      value={editTitle}
                      onChangeText={setEditTitle}
                      placeholder="Recipe name"
                      placeholderTextColor="#d1d5db"
                      style={{ fontSize: 20, color: "#111827", paddingVertical: 4 }}
                    />
                  </View>
                  <View className="h-px bg-gray-100 mx-5" />

                  <View className="px-5 pt-4 pb-4">
                    <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Caption</Text>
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
                  <View className="h-px bg-gray-100 mx-5" />

                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text className="text-base font-semibold text-gray-800">Ingredients</Text>
                      <TouchableOpacity
                        onPress={() => setEditIngredients((p) => [...p, { name: "", amount: "" }])}
                        className="flex-row items-center"
                      >
                        <Ionicons name="add" size={18} color="#194132" />
                        <Text className="text-sm text-primary-800 font-medium ml-0.5">Add</Text>
                      </TouchableOpacity>
                    </View>
                    {editIngredients.map((ing, idx) => (
                      <View key={idx} className="flex-row items-center py-2">
                        <View className="w-1.5 h-1.5 rounded-full bg-gray-300 mr-4 shrink-0" />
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

                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text className="text-base font-semibold text-gray-800">Steps</Text>
                      <TouchableOpacity
                        onPress={() => setEditInstructions((p) => [...p, ""])}
                        className="flex-row items-center"
                      >
                        <Ionicons name="add" size={18} color="#194132" />
                        <Text className="text-sm text-primary-800 font-medium ml-0.5">Add step</Text>
                      </TouchableOpacity>
                    </View>
                    {editInstructions.map((step, idx) => (
                      <View key={idx} className="flex-row items-start py-2">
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
                <View className="px-5 pt-5">
                  <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Caption</Text>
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
        </SafeAreaView>
      </Modal>

      {/* ── Report Reason Modal ── */}
      <Modal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl pb-10">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-2" />
            <View className="flex-row items-center justify-between px-5 py-3 border-b border-gray-100">
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="arrow-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900">
                {reportType === "post" ? "Report Post" : "Report User"}
              </Text>
              <View style={{ width: 22 }} />
            </View>
            <Text className="text-sm text-gray-500 px-5 py-3">
              Why are you reporting this {reportType}?
            </Text>
            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.key}
                className="flex-row items-center justify-between px-5 py-3.5 border-b border-gray-50"
                onPress={() => setSelectedReason(reason.key)}
              >
                <Text className="text-sm text-gray-800">{reason.label}</Text>
                <View
                  className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                    selectedReason === reason.key ? "border-primary-500 bg-primary-500" : "border-gray-300"
                  }`}
                >
                  {selectedReason === reason.key && (
                    <Ionicons name="checkmark" size={12} color="white" />
                  )}
                </View>
              </TouchableOpacity>
            ))}
            {selectedReason === "other" && (
              <View className="px-5 pt-3 pb-1">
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
                    borderColor: "#e5e7eb",
                    borderRadius: 14,
                    padding: 12,
                    fontSize: 14,
                    color: "#111827",
                    minHeight: 80,
                    lineHeight: 22,
                  }}
                />
                <Text style={{ fontSize: 11, color: "#9ca3af", textAlign: "right", marginTop: 4 }}>
                  {otherReasonText.length}/300
                </Text>
              </View>
            )}
            <TouchableOpacity
              className={`mx-5 mt-4 py-3.5 rounded-2xl items-center ${
                selectedReason && !(selectedReason === "other" && !otherReasonText.trim())
                  ? "bg-red-500"
                  : "bg-gray-100"
              }`}
              onPress={submitReport}
              disabled={!selectedReason || submittingReport || (selectedReason === "other" && !otherReasonText.trim())}
            >
              {submittingReport ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Text
                  className={`font-semibold ${
                    selectedReason && !(selectedReason === "other" && !otherReasonText.trim())
                      ? "text-white"
                      : "text-gray-400"
                  }`}
                >
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Share Bottom Sheet ── */}
      <ShareBottomSheet
        visible={showShareModal}
        post={shareModalPost}
        onDismiss={() => setShowShareModal(false)}
        onToast={() => {}}
      />

      {/* ── Media Viewer Modal ── */}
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

export default ProfileScreen;
