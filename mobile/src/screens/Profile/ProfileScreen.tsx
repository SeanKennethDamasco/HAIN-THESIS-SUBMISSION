import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Platform,
  TextInput,
  Animated,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect, useIsFocused } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import { feedApi, FeedPost, ReportReason } from "../../api/feedApi";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../../api/uploadApi";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";
import CommentModal from "../../components/CommentModal";
import UserBadge from "../../components/UserBadge";
import { CircleIconButton, ProfileTopBar, ProfileInfo, PROFILE_PANEL } from "../../components/ProfileHeader";
import CoverCropper, { CropSource } from "../../components/CoverCropper";
import { BlurTargetView, BlurView } from "expo-blur";
import { ProfilePhotoSheet, ProfilePhotoViewer } from "../../components/ProfilePhotoSheet";
import ProfilePostGridCard, { GRID_SIDE_PADDING, GRID_GAP } from "../../components/ProfilePostGridCard";
import { POST_REPORT_REASONS, USER_REPORT_REASONS } from "../../constants/reportReasons";
import { formatTimeAgo } from "../../utils/date";
import { useTheme } from "../../hooks/useTheme";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetSlide, SheetPage } from "../../components/SheetModal";
import AmountInput from "../../components/AmountInput";
import { SkeletonProfile } from "../../components/Skeleton";
const ProfileScreen = () => {
  const navigation = useNavigation();
  const { user, loadUser, updateProfile } = useAuthStore();

  // ── Profile picture & cover photo: tap → "View" / "Change" sheet ──────────
  type PhotoKind = "profile" | "cover";
  const [photoSheet, setPhotoSheet] = useState<PhotoKind | null>(null);
  const [photoViewer, setPhotoViewer] = useState<PhotoKind | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState<PhotoKind | null>(null);
  // Remembered while the sheet closes (the sheet's kind is cleared on close).
  const sheetKindRef = useRef<PhotoKind>("profile");

  const openPhotoSheet = (kind: PhotoKind) => {
    sheetKindRef.current = kind;
    setPhotoSheet(kind);
  };

  // ProfilePhotoSheet calls these only after it has fully closed — iOS can't
  // open the viewer or the photo picker while the sheet is still closing.
  const viewPhoto = () => setPhotoViewer(sheetKindRef.current);

  const changePhoto = async () => {
    const kind = sheetKindRef.current;
    if (uploadingPhoto) return;
    const noun = kind === "cover" ? "cover photo" : "profile picture";

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert("Permission required", `Please allow access to your photo library to change your ${noun}.`);
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      // Profile pictures use the system's square crop. Covers go to our own
      // 3:1 cropper instead — iOS's crop tool can only do squares.
      allowsEditing: kind === "profile",
      aspect: [1, 1],
      quality: kind === "cover" ? 1 : 0.8,
    });
    if (result.canceled) return;

    const asset = result.assets[0];
    if (kind === "cover") {
      // Let the picker finish closing before the cropper opens (iOS).
      setTimeout(() => setCoverToCrop({ uri: asset.uri, width: asset.width, height: asset.height }), 350);
      return;
    }
    await savePhoto("profile", asset.uri);
  };

  const [coverToCrop, setCoverToCrop] = useState<CropSource | null>(null);

  // Uploads the (cropped) photo and saves it. Only this photo is sent — the
  // server keeps every other profile field.
  const savePhoto = async (kind: PhotoKind, uri: string) => {
    const noun = kind === "cover" ? "cover photo" : "profile picture";
    setUploadingPhoto(kind);
    try {
      if (kind === "cover") {
        const uploaded = await uploadApi.uploadCoverImage(uri);
        await updateProfile({ coverImageUrl: uploaded.url });
      } else {
        const uploaded = await uploadApi.uploadProfileImage(uri);
        await updateProfile({ profileImageUrl: uploaded.url });
      }
    } catch (err) {
      console.warn(`Changing ${noun} failed:`, err);
      hainAlert("Upload failed", `Could not change your ${noun}. Please try again.`);
    } finally {
      setUploadingPhoto(null);
    }
  };
  const theme = useTheme();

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

  const insets = useSafeAreaInsets();
  const scrollY = useRef(new Animated.Value(0)).current;
  const blurTargetRef = useRef<View>(null);
  const flatListRef = useRef<any>(null);
  // avatar + name + bio + stats — measured on layout so a long name or bio
  // never pushes the stats row past the header and clips "Following".
  const [PROFILE_INFO_HEIGHT, setProfileInfoHeight] = useState(210);
  const TABS_HEIGHT = 44;
  // White status bar icons over the dark top bar — only while this tab shows.
  const isFocused = useIsFocused();
  // Height of the floating blurred top bar (status bar included).
  const [topBarHeight, setTopBarHeight] = useState(insets.top + 56);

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

  const reportReasons = reportType === "user" ? USER_REPORT_REASONS : POST_REPORT_REASONS;

  // ── Data fetching ──────────────────────────────────────────────────────────
  const fetchProfileData = useCallback(async () => {
    try {
      await Promise.all([
        loadUser(),
        feedApi.getProfileStats().then(setStats),
        feedApi.getMyPosts().then((fresh) =>
          setPosts((cur) => {
            const curMap = new Map(cur.map((p) => [p.id, p]));
            return fresh.map((p) => {
              const live = curMap.get(p.id);
              return live ? { ...p, isLiked: live.isLiked, isBookmarked: live.isBookmarked } : p;
            });
          })
        ),
        feedApi.getBookmarkedPosts().then((fresh) =>
          setSavedPosts((cur) => {
            const curMap = new Map(cur.map((p) => [p.id, p]));
            return fresh.map((p) => {
              const live = curMap.get(p.id);
              return live ? { ...p, isLiked: live.isLiked, isBookmarked: live.isBookmarked } : p;
            });
          })
        ),
      ]);
    } catch (error) {
      console.error("Error fetching profile data:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [loadUser]);

  // Fetch profile data once on initial mount
  useEffect(() => {
    fetchProfileData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(
    useCallback(() => {
      // Re-fetch stats so follower/following count stays accurate after
      // follow/unfollow actions done in FollowersFollowingScreen
      feedApi.getProfileStats().then(setStats).catch(() => {});

      // Sync like/bookmark state from feedStore on every focus
      const feedStorePosts = useFeedStore.getState().posts;
      if (feedStorePosts.length > 0) {
        setPosts((prev) =>
          prev.map((p) => {
            const live = feedStorePosts.find((fp) => fp.id === p.id);
            return live ? { ...p, isLiked: live.isLiked, likesCount: live.likesCount, isBookmarked: live.isBookmarked } : p;
          })
        );
      }

      // Re-fetch bookmarked posts from the server on every focus — bookmarks
      // toggled from Feed/PostDetail/Recipe screens don't live in this
      // screen's local state, so the Saved tab must pull fresh data rather
      // than rely on stale state from initial mount.
      feedApi.getBookmarkedPosts().then((fresh) =>
        setSavedPosts((cur) => {
          const curMap = new Map(cur.map((p) => [p.id, p]));
          return fresh.map((p) => {
            const live = curMap.get(p.id);
            return live ? { ...p, isLiked: live.isLiked, isBookmarked: live.isBookmarked } : p;
          });
        })
      ).catch(() => {});
    }, [])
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

  const isOwnPost = (userId: string) => user?.user_id === userId;

  const currentPosts = activeTab === "posts" ? posts : savedPosts;

  // ── Caption expand ─────────────────────────────────────────────────────────
  const toggleCaption = (postId: string) =>
    setExpandedCaptions((prev) => { const n = new Set(prev); n.has(postId) ? n.delete(postId) : n.add(postId); return n; });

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

  const collectRecipeSteps = (...values: unknown[]): string[] => {
    for (const value of values) {
      if (!Array.isArray(value)) continue;
      const steps = value.flatMap((step: any) =>
        splitInstructionText(
          typeof step === "string"
            ? step
            : String(step?.text ?? step?.step ?? step ?? "").trim()
        )
      ).filter((step) => step.length > 0);
      if (steps.length > 0) return steps;
    }
    return [];
  };

  // ── Like / Bookmark ────────────────────────────────────────────────────────
  const updateBothLists = (updater: (prev: FeedPost[]) => FeedPost[]) => {
    setPosts(updater);
    setSavedPosts(updater);
  };

  const likingInProgress = React.useRef(new Set<string>()).current;

  const toggleLike = async (postId: string) => {
    if (likingInProgress.has(postId)) return;
    const target = [...posts, ...savedPosts].find((p) => p.id === postId);
    if (!target) return;
    likingInProgress.add(postId);
    const wasLiked = target.isLiked;
    const optimisticCount = wasLiked ? target.likesCount - 1 : target.likesCount + 1;

    // Optimistic update
    updateBothLists((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, isLiked: !wasLiked, likesCount: optimisticCount } : p
      )
    );
    useFeedStore.setState((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId ? { ...p, isLiked: !wasLiked, likesCount: optimisticCount } : p
      ),
    }));

    try {
      const result = wasLiked
        ? await feedApi.unlikePost(postId)
        : await feedApi.likePost(postId);

      // Overwrite with server-confirmed values
      updateBothLists((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount } : p
        )
      );
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount } : p
        ),
      }));
    } catch {
      // Revert on failure
      updateBothLists((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, isLiked: wasLiked, likesCount: target.likesCount } : p
        )
      );
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId ? { ...p, isLiked: wasLiked, likesCount: target.likesCount } : p
        ),
      }));
    } finally {
      likingInProgress.delete(postId);
    }
  };

  const toggleBookmark = async (postId: string) => {
    const target = [...posts, ...savedPosts].find((p) => p.id === postId);
    if (!target) return;
    const wasBookmarked = target.isBookmarked;

    // Update local state
    updateBothLists((prev) =>
      prev.map((p) => p.id === postId ? { ...p, isBookmarked: !wasBookmarked } : p)
    );
    // Sync feedStore
    useFeedStore.setState((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId ? { ...p, isBookmarked: !wasBookmarked } : p
      ),
    }));

    try {
      if (wasBookmarked) await feedApi.removeBookmark(postId);
      else await feedApi.bookmarkPost(postId);
    } catch {
      updateBothLists((prev) =>
        prev.map((p) => p.id === postId ? { ...p, isBookmarked: wasBookmarked } : p)
      );
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId ? { ...p, isBookmarked: wasBookmarked } : p
        ),
      }));
    }
  };

  // ── Comments ───────────────────────────────────────────────────────────────
  const openComments = (post: FeedPost) => {
    setSelectedPost(post);
    setShowComments(true);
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
      const extraText = selectedReason === "other" ? otherReasonText.trim() : undefined;
      if (reportType === "post") await feedApi.reportPost(target.id, selectedReason as ReportReason, extraText);
      else if (reportType === "user") await feedApi.reportUser(target.user.id, selectedReason as ReportReason, extraText);
      setShowReportModal(false);
      hainAlert("Report Submitted", "Thank you for your report. We will review it shortly.");
    } catch {
      hainAlert("Error", "Failed to submit report. Please try again.");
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
      collectRecipeSteps((post as any).steps, (post as any).instructions, (post as any).methods)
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
        (target.instructions && target.instructions.length > 0) ||
        (target.steps && target.steps.length > 0);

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
      hainAlert("Error", "Failed to save changes. Please try again.");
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
      hainAlert("Error", "Failed to delete post. Please try again.");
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
      hainAlert("Error", "Failed to update privacy. Please try again.");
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
      hainAlert("Error", "Failed to block user. Please try again.");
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
      hainAlert("Error", "Failed to unfollow. Please try again.");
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
    const isRecipePost      = item.postType === 'recipe' || !!(
      (item.ingredients && item.ingredients.length > 0) ||
      (item.instructions && item.instructions.length > 0) ||
      (item.steps && item.steps.length > 0)
    );
    const own = isOwnPost(item.user.id);

    // ── User Header ──────────────────────────────────────────────────────────
    const UserHeader = (
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <View className="w-12 h-12 rounded-full bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center overflow-hidden">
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
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93]">{formatTimeAgo(item.createdAt)}</Text>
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
                <Text className="text-sm text-gray-400 dark:text-[#8e8e93] ml-1 capitalize">{item.visibility}</Text>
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
          className="text-base text-gray-900 dark:text-[#f2f2f7] leading-[26px]"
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
            <Text className="text-sm font-semibold text-gray-400 dark:text-[#8e8e93] mt-1.5">See less</Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    // ── Status Banner (pending / rejected / permanently_rejected) ────────────
    const postStatus = item.status?.toLowerCase();
    const isApproved = !postStatus || postStatus === "approved";
    // needs revision = admin set status to REVISION with a reason, user still has edit chance
    const needsRevision =
      postStatus === "revision" &&
      !!(item.rejectionReason ?? (item as any).adminRemarks) &&
      (item.editAttempts ?? (item.canResubmit ? 0 : 1)) < 1;

    const StatusBanner = !isApproved ? (
      <View style={{ marginHorizontal: 20, marginTop: 12, marginBottom: 16, borderRadius: 14, overflow: "hidden" }}>
        {/* ── Needs Revision: admin returned post for one edit chance ── */}
        {needsRevision && (
          <View style={{ backgroundColor: "#fff7ed", borderWidth: 1, borderColor: "#fed7aa", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
              <Ionicons name="create-outline" size={16} color="#ea580c" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#9a3412", marginLeft: 6 }}>
                Needs Revision
              </Text>
            </View>
            {!!item.rejectionReason && (
              <Text style={{ fontSize: 12, color: "#c2410c", lineHeight: 18, marginBottom: 10 }}>
                {item.rejectionReason}
              </Text>
            )}
            <TouchableOpacity
              activeOpacity={0.8}
              style={{ backgroundColor: "#194132", borderRadius: 10, paddingVertical: 10, alignItems: "center" }}
              onPress={() => (navigation as any).navigate("CreatePost", { resubmitPostId: item.id, post: item })}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: "white" }}>Edit & Resubmit</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Under Review: pending (initial or after resubmit) ── */}
        {(postStatus === "pending" || postStatus === "resubmitted") && (
          <View style={{ backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
              <Ionicons name="time-outline" size={16} color="#d97706" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#92400e", marginLeft: 6 }}>
                Under Review
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: "#b45309", lineHeight: 18 }}>
              Your post is waiting for admin approval before it appears in the feed.
            </Text>
          </View>
        )}

        {/* ── Rejected: permanent ── */}
        {(postStatus === "rejected" || postStatus === "permanently_rejected") && (
          <View style={{ backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", borderRadius: 14, padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
              <Ionicons name="ban-outline" size={16} color="#dc2626" />
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#991b1b", marginLeft: 6 }}>
                Post Rejected
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: "#b91c1c", lineHeight: 18 }}>
              {item.rejectionReason
                ? item.rejectionReason
                : "This post did not meet our community guidelines."}
            </Text>
          </View>
        )}
      </View>
    ) : null;

    // ── Engagement Bar ───────────────────────────────────────────────────────
    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6" style={{ opacity: isApproved ? 1 : 0.4 }}>
        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => isApproved && toggleLike(item.id)}
          activeOpacity={isApproved ? 0.6 : 1}
          disabled={!isApproved}
        >
          <Ionicons
            name={item.isLiked ? "heart" : "heart-outline"}
            size={24}
            color={item.isLiked ? "#ef4444" : "#9ca3af"}
          />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400 dark:text-[#8e8e93]"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => isApproved && openComments(item)}
          activeOpacity={isApproved ? 0.6 : 1}
          disabled={!isApproved}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 dark:text-[#8e8e93] ml-2">{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>

        <View className="flex-1" />

        <TouchableOpacity
          className="mr-6"
          onPress={() => isApproved && toggleBookmark(item.id)}
          activeOpacity={isApproved ? 0.6 : 1}
          disabled={!isApproved}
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
          disabled={!isApproved}
        >
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    return (
      <View className="bg-white dark:bg-[#0f0f0f]">
        {UserHeader}

        {/* ══════════════════════════════════════
            RECIPE POST  (tap media → RecipeDetailScreen)
            Order: Title → Tags → Caption → Media
            ══════════════════════════════════════ */}
        {isRecipePost ? (
          <>
            {/* 1. Food title — tappable → RecipeDetailScreen (owner can always view) */}
            {!!item.title && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-2 mb-2"
              >
                <Text className="text-2xl font-bold text-gray-900 dark:text-[#f2f2f7]" numberOfLines={2}>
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

            {/* 4. Media — tappable → RecipeDetailScreen (owner can always view) */}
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
                  className="bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-2">Tap to view recipe</Text>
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
                  className="bg-gray-100 dark:bg-[#2c2c2e] items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-2">Tap to play</Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </>
        )}

        {StatusBanner}

        {EngagementBar}

        {/* Post spacer */}
        <View className="h-4" />
      </View>
    );
  };

  // Grid tile — tap opens the post; ⋯ (own posts) opens edit / delete / visibility.
  const renderGridCard = ({ item }: { item: FeedPost }) => (
    <ProfilePostGridCard
      post={item}
      onPress={() => (navigation as any).navigate("RecipeDetail", { postId: item.id })}
      onLike={() => toggleLike(item.id)}
      onMore={isOwnPost(item.user.id) ? () => openOptionsMenu(item) : undefined}
    />
  );

  // ── Profile header ─────────────────────────────────────────────────────────
  // Top bar floats over the content as frosted glass: the cover photo runs up
  // behind it (and posts scroll under it), blurred. Your own profile: no back
  // button; settings stays on the right.
  const TopBar = (
    <View
      style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 }}
      onLayout={(e) => {
        const h = Math.ceil(e.nativeEvent.layout.height);
        if (h > 0 && h !== topBarHeight) setTopBarHeight(h);
      }}
    >
      {/* Dark frosted glass. The dark tint also covers Android, where the
          blur itself isn't available. */}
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
          title={user?.display_name || "Profile"}
          right={
            <TouchableOpacity onPress={() => (navigation as any).navigate("AccountProfile")} style={{ padding: 6 }}>
              <Ionicons name="settings-sharp" size={24} color="#fff" />
            </TouchableOpacity>
          }
        />
      </BlurView>
    </View>
  );

  // Collapsible header animations. Everything sits under the floating bar,
  // so the tabs stop (and stick) just below it.
  const collapseDistance = Math.max(1, PROFILE_INFO_HEIGHT - topBarHeight);
  const headerTranslate = scrollY.interpolate({
    inputRange: [0, PROFILE_INFO_HEIGHT],
    outputRange: [0, -PROFILE_INFO_HEIGHT],
    extrapolate: "clamp",
  });
  const headerOpacity = scrollY.interpolate({
    inputRange: [0, PROFILE_INFO_HEIGHT * 0.55],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const tabsTranslate = scrollY.interpolate({
    inputRange: [0, collapseDistance],
    outputRange: [PROFILE_INFO_HEIGHT, topBarHeight],
    extrapolate: "clamp",
  });


  const Tabs = (
    <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dfe2e6", backgroundColor: PROFILE_PANEL }}>
      <TouchableOpacity
        style={{ flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: activeTab === "posts" ? "#E8763A" : "transparent" }}
        onPress={() => setActiveTab("posts")}
      >
        <Text style={{ fontSize: 14, fontWeight: activeTab === "posts" ? "700" : "500", color: activeTab === "posts" ? "#E8763A" : theme.textFaint }}>Posts</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={{ flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: activeTab === "saved" ? "#E8763A" : "transparent" }}
        onPress={() => setActiveTab("saved")}
      >
        <Text style={{ fontSize: 14, fontWeight: activeTab === "saved" ? "700" : "500", color: activeTab === "saved" ? "#E8763A" : theme.textFaint }}>Saved Posts</Text>
      </TouchableOpacity>
    </View>
  );

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 dark:bg-[#0f0f0f]" edges={["top"]}>
        <SkeletonProfile />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-[#0f0f0f]" edges={["left", "right", "bottom"]}>
      {isFocused && <StatusBar style="light" />}
      {TopBar}

      {/* Scrollable area with absolute header overlays */}
      {/* Blur target: the frosted top bar blurs this content on Android too
          (iOS blurs whatever is behind it). */}
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1, overflow: "hidden", backgroundColor: PROFILE_PANEL }}>
        {/* Collapsible profile info — slides up and fades as you scroll */}
        <Animated.View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: PROFILE_INFO_HEIGHT,
            backgroundColor: PROFILE_PANEL,
            zIndex: 5,
            transform: [{ translateY: headerTranslate }],
            opacity: headerOpacity,
          }}
        >
          <View
            onLayout={(e) => {
              const h = Math.ceil(e.nativeEvent.layout.height);
              if (h > 0 && h !== PROFILE_INFO_HEIGHT) setProfileInfoHeight(h);
            }}
          >
          <ProfileInfo
            avatarUrl={user?.profile_image_url}
            name={user?.display_name || user?.username || "You"}
            username={user?.username}
            subscriptionTier={user?.subscription_tier}
            bio={user?.bio}
            onAvatarPress={() => openPhotoSheet("profile")}
            cover={{
              url: user?.cover_image_url,
              onPress: () => openPhotoSheet("cover"),
              editable: true,
              topInset: topBarHeight,
            }}
            actions={
              <CircleIconButton
                icon="create-outline"
                label="Edit profile"
                onPress={() => (navigation as any).navigate("Update")}
              />
            }
            stats={[
              {
                label: "Followers",
                value: formatCount(stats.followersCount),
                onPress: () => (navigation as any).navigate("FollowersFollowing", { initialTab: "followers" }),
              },
              {
                label: "Following",
                value: formatCount(stats.followingCount),
                onPress: () => (navigation as any).navigate("FollowersFollowing", { initialTab: "following" }),
              },
              {
                label: "Posts",
                value: formatCount(stats.postsCount),
                onPress: () => flatListRef.current?.scrollToOffset({ offset: collapseDistance, animated: true }),
              },
            ]}
          />
          </View>
        </Animated.View>

        {/* Tabs — slides up with profile info, then sticks below TopBar */}
        <Animated.View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 6,
            backgroundColor: PROFILE_PANEL,
            transform: [{ translateY: tabsTranslate }],
          }}
        >
          {Tabs}
        </Animated.View>

        <Animated.FlatList
          ref={flatListRef}
          data={currentPosts}
          renderItem={renderGridCard}
          keyExtractor={(item) => item.id}
          // A fixed key so the list mounts fresh as a 2-column grid (React Native
          // can't switch numColumns on a list that is already on screen).
          key="profile-posts-grid-2"
          numColumns={2}
          columnWrapperStyle={{ gap: GRID_GAP, paddingHorizontal: GRID_SIDE_PADDING, marginBottom: GRID_GAP }}
          contentContainerStyle={{ paddingTop: PROFILE_INFO_HEIGHT + TABS_HEIGHT + GRID_GAP, paddingBottom: 100 }}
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
              // Show the spinner below the floating top bar, not behind it.
              progressViewOffset={topBarHeight}
            />
          }
          ListEmptyComponent={
            <View className="items-center justify-center py-16 px-8">
              <Ionicons
                name={activeTab === "posts" ? "document-text-outline" : "bookmark-outline"}
                size={64}
                color="#d1d5db"
              />
              <Text className="text-lg font-semibold text-gray-400 dark:text-[#8e8e93] mt-4 text-center">
                {activeTab === "posts" ? "No posts yet" : "No saved posts yet"}
              </Text>
              <Text className="text-sm text-gray-300 dark:text-[#636366] mt-2 text-center">
                {activeTab === "posts"
                  ? "Create your first post to share with others"
                  : "Bookmark recipes from the feed to see them here"}
              </Text>
            </View>
          }
        />
      </BlurTargetView>

      {/* ── Comments Modal ── */}
      {selectedPost && (
        <CommentModal
          key={selectedPost.id}
          visible={showComments}
          onClose={() => setShowComments(false)}
          post={selectedPost}
          currentUser={user}
          onCommentsCountChange={(postId, count) => {
            updateBothLists((prev) =>
              prev.map((p) => p.id === postId ? { ...p, commentsCount: count } : p)
            );
            useFeedStore.setState((state) => ({
              posts: state.posts.map((p) =>
                p.id === postId ? { ...p, commentsCount: count } : p
              ),
            }));
          }}
        />
      )}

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
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: theme.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 40 }}>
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
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}
                  onPress={() => {
                    const post = activeDropdown;
                    setActiveDropdown(null);
                    setTimeout(() => openEditModal(post), 300);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3">
                    <Image
                      source={require("../../../assets/images/edit-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text style={{ fontWeight: "600", color: theme.text }}>Edit Post</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>
                      {(activeDropdown.ingredients?.length ?? 0) > 0 || (activeDropdown.instructions?.length ?? 0) > 0 || (activeDropdown.steps?.length ?? 0) > 0
                        ? "Edit title, caption, ingredients & steps"
                        : "Edit your caption"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}
                  onPress={() => setShowPrivacyPicker(true)}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3">
                    <Image
                      source={require("../../../assets/images/eye-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text style={{ fontWeight: "600", color: theme.text }}>Change Privacy</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2, textTransform: "capitalize" }}>
                      Currently: {activeDropdown.visibility ?? "public"}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
                  onPress={() => setShowDeleteConfirm(true)}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3">
                    <Image
                      source={require("../../../assets/images/trash-xmark-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text className="font-semibold text-red-500">Delete Post</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>This cannot be undone</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              /* ── VIEWER ACTIONS (for saved posts from other users) ── */
              <>
                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}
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
                    <Text style={{ fontWeight: "600", color: theme.text }}>Report Post</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>Report this post to our team</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}
                  onPress={handleUnfollow}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: theme.bgSubtle }}>
                    <Image
                      source={require("../../../assets/images/remove-user-feed.png")}
                      style={{ width: 22, height: 22 }}
                      resizeMode="contain"
                    />
                  </View>
                  <View>
                    <Text style={{ fontWeight: "600", color: theme.text }}>Unfollow</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>
                      Stop seeing {activeDropdown?.user.name}&apos;s posts
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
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
                    <Text style={{ fontWeight: "600", color: theme.text }}>Block User</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>
                      Block {activeDropdown?.user.name} from your feed
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 16, backgroundColor: theme.bgSubtle, alignItems: "center" }}
              onPress={() => setActiveDropdown(null)}
            >
              <Text style={{ fontWeight: "600", color: theme.textSecondary }}>Cancel</Text>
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
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: theme.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 40 }}>
            <View className="w-10 h-1 bg-gray-200 dark:bg-[#3a3a3c] rounded-full self-center mt-3 mb-2" />
            <View style={{ paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.border }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.text }}>Change Privacy</Text>
              <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>Who can see this post?</Text>
            </View>
            {(["public", "followers", "private"] as const).map((v) => {
              const icons = { public: "globe-outline", followers: "people-outline", private: "lock-closed-outline" } as const;
              const labels = { public: "Public", followers: "Followers only", private: "Only me" };
              const descs = { public: "Anyone can see this post", followers: "Only your accepted followers", private: "Only visible to you" };
              const isCurrent = activeDropdown?.visibility === v || (!activeDropdown?.visibility && v === "public");
              return (
                <TouchableOpacity
                  key={v}
                  style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}
                  onPress={() => handleUpdateVisibility(v)}
                  disabled={updatingPrivacy}
                >
                  <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: 12, backgroundColor: isCurrent ? (theme.isDark ? "#1a3329" : "#f0fdf4") : theme.bgSubtle }}>
                    {updatingPrivacy && isCurrent ? (
                      <ActivityIndicator size="small" color="#194132" />
                    ) : (
                      <Ionicons name={icons[v]} size={20} color={isCurrent ? "#194132" : theme.textFaint} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: "600", color: isCurrent ? "#194132" : theme.text }}>{labels[v]}</Text>
                    <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>{descs[v]}</Text>
                  </View>
                  {isCurrent && <Ionicons name="checkmark" size={18} color="#194132" />}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 16, backgroundColor: theme.bgSubtle, alignItems: "center" }}
              onPress={() => setShowPrivacyPicker(false)}
            >
              <Text style={{ fontWeight: "600", color: theme.textSecondary }}>Cancel</Text>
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
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: theme.bgCard, borderRadius: 24, padding: 24, width: "100%" }}>
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fef2f2" }}>
              <Image
                source={require("../../../assets/images/trash-xmark-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.text, textAlign: "center" }}>Delete Post?</Text>
            <Text style={{ fontSize: 14, color: theme.textFaint, textAlign: "center", marginTop: 8, lineHeight: 20 }}>
              This will permanently remove the post
              {activeDropdown && ((activeDropdown.ingredients?.length ?? 0) > 0 || (activeDropdown.instructions?.length ?? 0) > 0 || (activeDropdown.steps?.length ?? 0) > 0)
                ? " and its recipe"
                : ""}. This cannot be undone.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 14, borderRadius: 16, backgroundColor: theme.bgSubtle, alignItems: "center" }}
                onPress={() => setShowDeleteConfirm(false)}
                disabled={deletingPost}
              >
                <Text style={{ fontWeight: "600", color: theme.textSecondary }}>Cancel</Text>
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
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: theme.bgCard, borderRadius: 24, padding: 24, width: "100%" }}>
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fff7ed" }}>
              <Image
                source={require("../../../assets/images/user-forbidden-alt-feed.png")}
                style={{ width: 30, height: 30 }}
                resizeMode="contain"
              />
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.text, textAlign: "center" }}>
              Block {activeDropdownRef.current?.user.name}?
            </Text>
            <Text style={{ fontSize: 14, color: theme.textFaint, textAlign: "center", marginTop: 8, lineHeight: 20 }}>
              Their posts will no longer appear in your feed. You can unblock them later from your settings.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <TouchableOpacity
                style={{ flex: 1, paddingVertical: 14, borderRadius: 16, backgroundColor: theme.bgSubtle, alignItems: "center" }}
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
              >
                <Text style={{ fontWeight: "600", color: theme.textSecondary }}>Cancel</Text>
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
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.bgCard }} edges={[]}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.border }}>
              <TouchableOpacity onPress={() => setShowEditModal(false)} disabled={savingEdit}>
                <Text style={{ fontSize: 16, color: theme.textFaint }}>Cancel</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.text }}>Edit Post</Text>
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
                <Text style={{ fontSize: 11, fontWeight: "600", color: theme.textFaint, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Media</Text>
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
                          <View style={{ height: 180, backgroundColor: theme.bgSubtle, alignItems: "center", justifyContent: "center" }}>
                            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
                              <Ionicons name="play" size={22} color="white" />
                            </View>
                            <Text style={{ fontSize: 13, color: theme.textFaint, marginTop: 8 }}>Video</Text>
                          </View>
                        ) : (
                          <Image source={{ uri }} style={{ width: "100%", height: 180 }} resizeMode="cover" />
                        );
                      })()}
                    </View>
                    <View className="flex-row gap-2 mt-3">
                      <TouchableOpacity
                        style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 10, borderRadius: 16, backgroundColor: theme.bgSubtle }}
                        onPress={pickEditMedia}
                        disabled={savingEdit}
                      >
                        <Ionicons name="swap-horizontal-outline" size={16} color={theme.textSecondary} />
                        <Text style={{ fontSize: 14, fontWeight: "500", color: theme.textSecondary, marginLeft: 6 }}>Change</Text>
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
                    style={{ borderWidth: 2, borderStyle: "dashed", borderColor: theme.border, borderRadius: 16, alignItems: "center", justifyContent: "center", paddingVertical: 32 }}
                    onPress={pickEditMedia}
                    disabled={savingEdit}
                  >
                    <Ionicons name="image-outline" size={28} color={theme.textFaint} />
                    <Text style={{ fontSize: 14, color: theme.textFaint, marginTop: 8 }}>Add Photo or Video</Text>
                  </TouchableOpacity>
                )}
              </View>
              <View style={{ height: 1, backgroundColor: theme.border, marginHorizontal: 20, marginBottom: 4 }} />

              {/* Recipe fields */}
              {activeDropdownRef.current &&
              ((activeDropdownRef.current.ingredients?.length ?? 0) > 0 ||
                (activeDropdownRef.current.instructions?.length ?? 0) > 0 ||
                (activeDropdownRef.current.steps?.length ?? 0) > 0) ? (
                <>
                  <View className="px-5 pt-5 pb-4">
                    <Text style={{ fontSize: 11, fontWeight: "600", color: theme.textFaint, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Food Title</Text>
                    <TextInput
                      value={editTitle}
                      onChangeText={setEditTitle}
                      placeholder="Recipe name"
                      placeholderTextColor="#d1d5db"
                      style={{ fontSize: 20, color: theme.text, paddingVertical: 4 }}
                    />
                  </View>
                  <View style={{ height: 1, backgroundColor: theme.border, marginHorizontal: 20 }} />

                  <View className="px-5 pt-4 pb-4">
                    <Text style={{ fontSize: 11, fontWeight: "600", color: theme.textFaint, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Caption</Text>
                    <TextInput
                      value={editDescription}
                      onChangeText={setEditDescription}
                      placeholder="What makes this dish special?"
                      placeholderTextColor="#d1d5db"
                      multiline
                      textAlignVertical="top"
                      style={{ fontSize: 15, color: theme.text, lineHeight: 24, minHeight: 80 }}
                    />
                  </View>
                  <View style={{ height: 1, backgroundColor: theme.border, marginHorizontal: 20 }} />

                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text style={{ fontSize: 16, fontWeight: "600", color: theme.text }}>Ingredients</Text>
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
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.textFaint, marginRight: 16, flexShrink: 0 }} />
                        <TextInput
                          value={ing.name}
                          onChangeText={(v) => setEditIngredients((p) => p.map((x, i) => i === idx ? { ...x, name: v } : x))}
                          placeholder="Ingredient name"
                          placeholderTextColor="#d1d5db"
                          style={{ flex: 1, fontSize: 15, color: theme.text, paddingVertical: 6 }}
                        />
                        <AmountInput
                          value={ing.amount}
                          onChangeText={(v) => setEditIngredients((p) => p.map((x, i) => i === idx ? { ...x, amount: v } : x))}
                          placeholder="Amount"
                          placeholderTextColor="#d1d5db"
                          style={{ width: 84, fontSize: 14, color: theme.textMuted, textAlign: "right", paddingVertical: 6, marginRight: 12 }}
                        />
                        <TouchableOpacity
                          onPress={() => setEditIngredients((p) => p.filter((_, i) => i !== idx))}
                          disabled={editIngredients.length === 1}
                        >
                          <Ionicons name="remove-circle-outline" size={20} color={editIngredients.length === 1 ? theme.border : theme.textFaint} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  <View className="px-5 pt-5 pb-2">
                    <View className="flex-row items-center justify-between mb-4">
                      <Text style={{ fontSize: 16, fontWeight: "600", color: theme.text }}>Steps</Text>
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
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.textFaint, minWidth: 22, paddingTop: 8, marginRight: 14 }}>
                          {idx + 1}
                        </Text>
                        <TextInput
                          value={step}
                          onChangeText={(v) => setEditInstructions((p) => p.map((x, i) => i === idx ? v : x))}
                          placeholder={idx === 0 ? "First, what do you do?" : `Step ${idx + 1}...`}
                          placeholderTextColor="#d1d5db"
                          multiline
                          textAlignVertical="top"
                          style={{ flex: 1, fontSize: 15, color: theme.text, lineHeight: 24, paddingVertical: 6, marginRight: 12 }}
                        />
                        <TouchableOpacity
                          onPress={() => setEditInstructions((p) => p.filter((_, i) => i !== idx))}
                          disabled={editInstructions.length === 1}
                          style={{ paddingTop: 8 }}
                        >
                          <Ionicons name="remove-circle-outline" size={20} color={editInstructions.length === 1 ? theme.border : theme.textFaint} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                /* Simple post — caption only */
                <View className="px-5 pt-5">
                  <Text style={{ fontSize: 11, fontWeight: "600", color: theme.textFaint, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>Caption</Text>
                  <TextInput
                    value={editDescription}
                    onChangeText={setEditDescription}
                    placeholder="Share a food memory, tip, or moment..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    style={{ fontSize: 15, color: theme.text, lineHeight: 24, minHeight: 120 }}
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
        onRequestClose={() => { setShowReportModal(false); setActiveDropdown(null); }}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", paddingTop: insets.top }}>
          <SheetSlide style={{ flex: 1, backgroundColor: theme.bgCard, borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.border, alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.borderSubtle }}>
              <TouchableOpacity onPress={() => { setShowReportModal(false); setActiveDropdown(null); }}>
                <Ionicons name="arrow-back" size={22} color={theme.textSecondary} />
              </TouchableOpacity>
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.text }}>
                {reportType === "post" ? "Report Post" : "Report User"}
              </Text>
              <View style={{ width: 22 }} />
            </View>
            <Text style={{ fontSize: 13, color: theme.textMuted, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
              Why are you reporting this {reportType}?
            </Text>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {reportReasons.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.divider }}
                  onPress={() => setSelectedReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: theme.text }}>{reason.label}</Text>
                    {reason.sublabel ? (
                      <Text style={{ fontSize: 13, color: theme.textFaint, marginTop: 3 }}>{reason.sublabel}</Text>
                    ) : null}
                  </View>
                  <View style={{
                    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
                    borderColor: selectedReason === reason.key ? "#194132" : theme.border,
                    backgroundColor: selectedReason === reason.key ? "#194132" : "transparent",
                    alignItems: "center", justifyContent: "center",
                  }}>
                    {selectedReason === reason.key && <Ionicons name="checkmark" size={12} color="white" />}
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
                    style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 14, padding: 12, fontSize: 14, color: theme.text, minHeight: 80, lineHeight: 22 }}
                  />
                  <Text style={{ fontSize: 11, color: theme.textFaint, textAlign: "right", marginTop: 4 }}>
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            <View style={{ paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: 1, borderTopColor: theme.borderSubtle }}>
              <TouchableOpacity
                style={{
                  paddingVertical: 14, borderRadius: 16, alignItems: "center",
                  backgroundColor: (selectedReason && !(selectedReason === "other" && !otherReasonText.trim())) ? "#ef4444" : theme.bgSubtle,
                }}
                onPress={submitReport}
                disabled={!selectedReason || submittingReport || (selectedReason === "other" && !otherReasonText.trim())}
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={{ fontWeight: "600", fontSize: 15, color: (selectedReason && !(selectedReason === "other" && !otherReasonText.trim())) ? "white" : theme.textFaint }}>
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </SheetSlide>
        </View>
      </SheetModal>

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

      <ProfilePhotoSheet
        visible={photoSheet !== null}
        kind={photoSheet ?? sheetKindRef.current}
        hasPhoto={!!(sheetKindRef.current === "cover" ? user?.cover_image_url : user?.profile_image_url)}
        onClose={() => setPhotoSheet(null)}
        onView={viewPhoto}
        onChange={changePhoto}
      />
      <CoverCropper
        source={coverToCrop}
        onCancel={() => setCoverToCrop(null)}
        onDone={(uri) => {
          setCoverToCrop(null);
          savePhoto("cover", uri);
        }}
      />
      <ProfilePhotoViewer
        visible={photoViewer !== null}
        uri={photoViewer === "cover" ? user?.cover_image_url : user?.profile_image_url}
        aspectRatio={photoViewer === "cover" ? 3 : 1}
        name={user?.display_name || user?.username}
        onClose={() => setPhotoViewer(null)}
      />
      {uploadingPhoto && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
            alignItems: "center", justifyContent: "center",
            backgroundColor: "rgba(0,0,0,0.25)",
          }}
        >
          <View
            style={{
              flexDirection: "row", alignItems: "center", gap: 10,
              paddingVertical: 12, paddingHorizontal: 18, borderRadius: 999,
              backgroundColor: theme.bgCard,
            }}
          >
            <ActivityIndicator size="small" color="#194132" />
            <Text style={{ fontWeight: "600", color: theme.text }}>
              {uploadingPhoto === "cover" ? "Updating cover photo…" : "Updating profile picture…"}
            </Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

export default ProfileScreen;
