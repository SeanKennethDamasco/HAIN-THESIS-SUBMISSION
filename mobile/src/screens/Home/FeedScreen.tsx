import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  RefreshControl,
  ScrollView,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Keyboard,
  Alert,
  Animated,
  Linking,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFeedStore } from "../../store/feedStore";
import { useAuthStore } from "../../store/authStore";
import { useFabStore } from "../../store/fabStore";
import {
  FeedPost,
  FeedUser,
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

const FeedScreen = () => {
  const {
    posts,
    isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    fetchFeed,
    loadMorePosts,
    fetchSuggestedUsers,
    toggleLike,
    toggleBookmark,
    toggleFollow,
  } = useFeedStore();

  const { user: currentUser } = useAuthStore();
  const fabTrigger = useFabStore((state) => state.trigger);
  const fabActiveTab = useFabStore((state) => state.activeTab);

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
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [loadingComments, setLoadingComments] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  const navigation = useNavigation<NativeStackNavigationProp<FeedStackParamList>>();

  // Notifications state
  const [unreadCount, setUnreadCount] = useState(0);
  const [toastMessage, setToastMessage] = useState("");
  const toastAnim = useRef(new Animated.Value(-80)).current;

  // Create-post bar hide/show on scroll
  const createPostAnim = useRef(new Animated.Value(1)).current;
  const isCreatePostVisible = useRef(true);
  const lastScrollY = useRef(0);
  const CREATE_POST_HEIGHT = 72;

  const handleFeedScroll = useCallback((event: any) => {
    const currentY = event.nativeEvent.contentOffset.y;
    const diff = currentY - lastScrollY.current;
    lastScrollY.current = currentY;

    // Only react after scrolling past a small threshold to avoid jitter
    if (Math.abs(diff) < 4) return;

    const scrollingDown = diff > 0; // content moving up = user scrolling down
    if (scrollingDown && isCreatePostVisible.current) {
      isCreatePostVisible.current = false;
      Animated.timing(createPostAnim, {
        toValue: 0,
        duration: 220,
        useNativeDriver: false,
      }).start();
    } else if (!scrollingDown && !isCreatePostVisible.current) {
      isCreatePostVisible.current = true;
      Animated.timing(createPostAnim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: false,
      }).start();
    }
  }, [createPostAnim]);

  // Recipe section expand/collapse
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());

  // Caption "See More" expand
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());

  // Ingredients & instructions accordion
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [expandedInstructions, setExpandedInstructions] = useState<
    Set<string>
  >(new Set());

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
  const [editIngredients, setEditIngredients] = useState<{ name: string; amount: string }[]>([]);
  const [editInstructions, setEditInstructions] = useState<string[]>([]);
  const [editMedia, setEditMedia] = useState<{ uri: string; type: "image" | "video" } | "keep" | null>(null);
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

  const REPORT_REASONS: { key: ReportReason; label: string }[] = [
    { key: "spam", label: "Spam" },
    { key: "inappropriate", label: "Inappropriate Content" },
    { key: "harassment", label: "Harassment or Bullying" },
    { key: "false_info", label: "False Information" },
    { key: "other", label: "Other" },
  ];

  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  const loadData = useCallback(async () => {
    await Promise.all([fetchFeed(), fetchSuggestedUsers()]);
  }, [fetchFeed, fetchSuggestedUsers]);

  const showToast = useCallback(
    (message: string) => {
      setToastMessage(message);
      Animated.sequence([
        Animated.timing(toastAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.delay(3500),
        Animated.timing(toastAnim, {
          toValue: -80,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [toastAnim],
  );

  const fetchUnreadCount = useCallback(async () => {
    try {
      const count = await feedApi.getUnreadNotificationCount();
      setUnreadCount(count);
      if (count > 0) {
        showToast(
          count === 1
            ? "You have 1 new notification"
            : `You have ${count} new notifications`,
        );
      }
    } catch {}
  }, [showToast]);

  // ── Recent searches persistence ────────────────────────────────────────
  const RECENT_KEY = "hain_recent_searches";

  const loadRecentSearches = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(RECENT_KEY);
      if (raw) setRecentSearches(JSON.parse(raw));
    } catch {}
  }, []);

  useEffect(() => {
    loadData();
    fetchUnreadCount();
    loadRecentSearches();
  }, [loadData, fetchUnreadCount, loadRecentSearches]);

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
    // Reset create-post bar to visible when feed refreshes
    isCreatePostVisible.current = true;
    lastScrollY.current = 0;
    Animated.timing(createPostAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: false,
    }).start();
    await fetchFeed(true);
  }, [fetchFeed, createPostAnim]);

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
  const handleSubmitSearch = useCallback(async (q: string) => {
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
  }, [saveRecentSearch]);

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
  const openComments = async (post: FeedPost) => {
    setSelectedPost(post);
    setShowComments(true);
    setLoadingComments(true);
    try {
      const fetchedComments = await feedApi.getComments(post.id);
      setComments(fetchedComments || []);
    } catch (error) {
      console.error("Error fetching comments:", error);
    } finally {
      setLoadingComments(false);
    }
  };

  const submitComment = async () => {
    if (!newComment.trim() || !selectedPost || submittingComment) return;

    Keyboard.dismiss();
    setSubmittingComment(true);
    try {
      const comment = await feedApi.addComment(
        selectedPost.id,
        newComment.trim(),
      );
      setComments((prev) => [...prev, comment]);
      setNewComment("");
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === selectedPost.id
            ? { ...p, commentsCount: p.commentsCount + 1 }
            : p,
        ),
      }));
    } catch (error) {
      console.error("Error adding comment:", error);
    } finally {
      setSubmittingComment(false);
    }
  };

  const toggleCommentLike = async (commentId: string) => {
    const comment = comments.find((c) => c.id === commentId);
    setComments((prev) =>
      prev.map((c) =>
        c.id === commentId
          ? {
              ...c,
              isLiked: !c.isLiked,
              likesCount: c.isLiked ? c.likesCount - 1 : c.likesCount + 1,
            }
          : c,
      ),
    );
    try {
      if (comment?.isLiked) {
        await feedApi.unlikeComment(selectedPost!.id, commentId);
      } else {
        await feedApi.likeComment(selectedPost!.id, commentId);
      }
    } catch {
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                isLiked: !c.isLiked,
                likesCount: c.isLiked ? c.likesCount - 1 : c.likesCount + 1,
              }
            : c,
        ),
      );
    }
  };

  const formatTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor(
      (now.getTime() - date.getTime()) / (1000 * 60),
    );
    if (diffInMinutes < 1) return "Just now";
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)}h ago`;
    return `${Math.floor(diffInMinutes / 1440)}d ago`;
  };

  const formatCount = (count: number): string => {
    if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
    if (count >= 1000)
      return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
    return count.toString();
  };

  const toggleExpanded = (postId: string) => {
    setExpandedPosts((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const toggleCaption = (postId: string) => {
    setExpandedCaptions((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const toggleIngredients = (postId: string) => {
    setExpandedIngredients((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const toggleInstructions = (postId: string) => {
    setExpandedInstructions((prev) => {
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
        await feedApi.reportPost(target.id, selectedReason as ReportReason);
      } else if (reportType === "user") {
        await feedApi.reportUser(
          target.user.id,
          selectedReason as ReportReason,
        );
      }
      setShowReportModal(false);
      Alert.alert(
        "Report Submitted",
        "Thank you for your report. We will review it shortly.",
      );
    } catch {
      Alert.alert("Error", "Failed to submit report. Please try again.");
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
        : []
    );
    setEditInstructions(
      post.instructions && post.instructions.length > 0
        ? (post.instructions as string[])
        : []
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
        ingredients: isRecipe ? editIngredients.filter((i) => i.name.trim()) : null,
        instructions: isRecipe ? editInstructions.filter((s) => s.trim()) : null,
        ...(imageUpdate !== undefined && { image: imageUpdate }),
        ...(videoUpdate !== undefined && { video: videoUpdate }),
      });

      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === target.id ? { ...p, ...updated } : p
        ),
      }));
      setShowEditModal(false);
    } catch {
      Alert.alert("Error", "Failed to save changes. Please try again.");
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
      Alert.alert("Error", "Failed to delete post. Please try again.");
    } finally {
      setDeletingPost(false);
    }
  };

  // ─── Owner: update visibility ────────────────────────────────────────────
  const handleUpdateVisibility = async (v: "public" | "followers" | "private") => {
    const target = activeDropdownRef.current;
    if (!target || updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await feedApi.updatePostVisibility(target.id, v);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === target.id ? { ...p, visibility: v } : p
        ),
      }));
      setShowPrivacyPicker(false);
      setActiveDropdown(null);
    } catch {
      Alert.alert("Error", "Failed to update privacy. Please try again.");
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
      Alert.alert("Error", "Failed to block user. Please try again.");
    } finally {
      setBlockingUser(false);
    }
  };

  // ─── Viewer: unfollow ────────────────────────────────────────────────────
  const handleUnfollow = async () => {
    const target = activeDropdownRef.current;
    if (!target) return;
    setActiveDropdown(null);
    try {
      await feedApi.unfollowUser(target.user.id);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.user.id === target.user.id
            ? { ...p, user: { ...p.user, isFollowing: false, followStatus: "none" } }
            : p
        ),
      }));
    } catch {
      Alert.alert("Error", "Failed to unfollow. Please try again.");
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
    } catch {}
    finally { setLoadingDetailComments(false); }
  };

  const handleDetailLike = () => {
    if (!detailPost) return;
    const wasLiked = detailPost.isLiked;
    setDetailPost((p) => p ? { ...p, isLiked: !wasLiked, likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1 } : p);
    toggleLike(detailPost.id);
  };

  const handleDetailBookmark = () => {
    if (!detailPost) return;
    const wasBookmarked = detailPost.isBookmarked;
    setDetailPost((p) => p ? { ...p, isBookmarked: !wasBookmarked } : p);
    toggleBookmark(detailPost.id);
  };

  const handleOpenShare = (post: FeedPost) => {
    setShareModalPost(post);
    setShowShareModal(true);
  };

  const openMediaViewer = (post: FeedPost) => {
    setMediaViewerPost({ ...post });
    setShowMediaViewer(true);
  };

  const handleMediaLike = () => {
    if (!mediaViewerPost) return;
    const wasLiked = mediaViewerPost.isLiked;
    setMediaViewerPost((p) =>
      p ? { ...p, isLiked: !wasLiked, likesCount: wasLiked ? p.likesCount - 1 : p.likesCount + 1 } : p
    );
    toggleLike(mediaViewerPost.id);
  };

  const handleMediaBookmark = () => {
    if (!mediaViewerPost) return;
    const wasBookmarked = mediaViewerPost.isBookmarked;
    setMediaViewerPost((p) => p ? { ...p, isBookmarked: !wasBookmarked } : p);
    toggleBookmark(mediaViewerPost.id);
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
    if (!detailNewComment.trim() || !detailPost || submittingDetailComment) return;
    Keyboard.dismiss();
    setSubmittingDetailComment(true);
    try {
      const comment = await feedApi.addComment(detailPost.id, detailNewComment.trim());
      setDetailComments((prev) => [...prev, comment]);
      setDetailNewComment("");
      setDetailPost((p) => p ? { ...p, commentsCount: p.commentsCount + 1 } : p);
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === detailPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        ),
      }));
    } catch {}
    finally { setSubmittingDetailComment(false); }
  };

  // ─── Render: Post card ───────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isRecipeExpanded    = expandedPosts.has(item.id);
    const isCaptionExpanded   = expandedCaptions.has(item.id);
    const isOwn               = isOwnPost(item.user.id);
    const isIngredientsExpanded = expandedIngredients.has(item.id);
    const isInstructionsExpanded = expandedInstructions.has(item.id);
    const hasIngredients      = !!(item.ingredients && item.ingredients.length > 0);
    const hasInstructions     = !!(item.instructions && item.instructions.length > 0);
    const isRecipePost        = hasIngredients || hasInstructions;

    // ── Shared: User Header ──────────────────────────────────────────────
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
            {item.user.avatar ? (
              <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
            ) : (
              <Ionicons name="person" size={24} color="#9ca3af" />
            )}
          </View>

          <View className="ml-3 justify-center flex-1">
            <View className="flex-row items-center">
              <Text className="text-base font-semibold text-primary-800">
                {item.user.name}
              </Text>
              {item.user.isPremium && (
                <View
                  className="ml-1.5 px-1.5 py-0.5 rounded"
                  style={{ backgroundColor: "#194132" }}
                >
                  <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
                </View>
              )}
            </View>
            <View className="flex-row items-center mt-0.5">
              <Text className="text-sm text-gray-400">
                {formatTimeAgo(item.createdAt)}
              </Text>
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
                  <Text className="text-sm text-gray-400 ml-1 capitalize">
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
          className="text-base text-gray-900 leading-[26px]"
          numberOfLines={isCaptionExpanded ? undefined : 3}
        >
          {item.description}
        </Text>
        {!isCaptionExpanded && (item.description.length > 120) && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-primary-700 mt-1.5">
              See more
            </Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-gray-400 mt-1.5">
              See less
            </Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    // ── Shared: Media (tappable → opens full-screen media viewer) ──────────
    const Media = item.image ? (
      <TouchableOpacity activeOpacity={0.92} onPress={() => openMediaViewer(item)} className="px-5 mt-4">
        <Image
          source={{ uri: item.image }}
          style={{ width: "100%", height: 340, borderRadius: 20 }}
          resizeMode="cover"
        />
      </TouchableOpacity>
    ) : item.video ? (
      <TouchableOpacity activeOpacity={0.92} onPress={() => openMediaViewer(item)} className="px-5 mt-4">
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
    ) : null;

    // ── Shared: Engagement Bar ────────────────────────────────────────────
    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity
          className="flex-row items-center mr-7"
          onPress={() => toggleLike(item.id)}
          activeOpacity={0.6}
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
          onPress={() => openComments(item)}
          activeOpacity={0.6}
        >
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">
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

        <TouchableOpacity activeOpacity={0.6} onPress={() => handleOpenShare(item)}>
          <Ionicons name="share-outline" size={24} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    return (
      <View className="bg-white">
        {UserHeader}

        {/* ════════════════════════════════════════
            RECIPE POST
            Order: Title → Tags → Caption → Media → Collapsible
            ════════════════════════════════════════ */}
        {isRecipePost ? (
          <>
            {/* 1. Food title */}
            {!!item.title && (
              <View className="px-5 mt-2 mb-2">
                <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>
                  {item.title}
                </Text>
              </View>
            )}

            {/* 2. Ingredient tag chips */}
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

            {/* 4. Media */}
            {Media}

            {/* 5. View recipe hint (collapsed) */}
            {!isRecipeExpanded && (
              <TouchableOpacity
                onPress={() => toggleExpanded(item.id)}
                activeOpacity={0.6}
                className="flex-row items-center px-5 pt-4 pb-2"
              >
                <Ionicons name="restaurant-outline" size={15} color="#194132" />
                <Text className="text-sm font-semibold text-primary-700 ml-1.5">
                  View recipe
                </Text>
                <Ionicons name="chevron-down" size={14} color="#194132" style={{ marginLeft: 3 }} />
              </TouchableOpacity>
            )}

            {/* 6. Expanded recipe sections */}
            {isRecipeExpanded && (
              <View className="px-5 pt-5">

                {/* Ingredients */}
                {hasIngredients && (
                  <View>
                    <TouchableOpacity
                      className="flex-row items-center justify-between py-4 border-b border-gray-100"
                      onPress={() => toggleIngredients(item.id)}
                      activeOpacity={0.6}
                    >
                      <Text className="text-base font-semibold text-gray-800">
                        Ingredients{" "}
                        <Text className="font-normal text-gray-400">
                          ({item.ingredients!.length})
                        </Text>
                      </Text>
                      <Ionicons
                        name={isIngredientsExpanded ? "chevron-up" : "chevron-down"}
                        size={16}
                        color="#9ca3af"
                      />
                    </TouchableOpacity>

                    {isIngredientsExpanded &&
                      item.ingredients!.map((ingredient, index) => {
                        const name   = typeof ingredient === "string" ? ingredient : ingredient.name;
                        const amount = typeof ingredient === "string" ? "" : ingredient.amount;
                        return (
                          <View
                            key={index}
                            className="flex-row items-center py-3.5 border-b border-gray-100"
                          >
                            <View className="w-2 h-2 rounded-full bg-gray-300 mr-4 shrink-0" />
                            <Text className="text-base text-gray-900 flex-1">
                              {name}
                              {amount ? (
                                <Text className="text-gray-600"> — {amount}</Text>
                              ) : null}
                            </Text>
                          </View>
                        );
                      })}
                  </View>
                )}

                {/* Steps */}
                {hasInstructions && (
                  <View className="mt-1">
                    <TouchableOpacity
                      className="flex-row items-center justify-between py-4 border-b border-gray-100"
                      onPress={() => toggleInstructions(item.id)}
                      activeOpacity={0.6}
                    >
                      <Text className="text-base font-semibold text-gray-800">Steps</Text>
                      <Ionicons
                        name={isInstructionsExpanded ? "chevron-up" : "chevron-down"}
                        size={16}
                        color="#9ca3af"
                      />
                    </TouchableOpacity>

                    {isInstructionsExpanded &&
                      item.instructions!.map((step, index) => (
                        <View
                          key={index}
                          className="flex-row items-start py-3.5 border-b border-gray-100"
                        >
                          <Text
                            style={{
                              fontSize: 15,
                              fontWeight: "700",
                              color: "#194132",
                              minWidth: 32,
                              marginRight: 12,
                              marginTop: 2,
                            }}
                          >
                            {String(index + 1).padStart(2, "0")}
                          </Text>
                          <Text className="text-base text-gray-900 flex-1 leading-[26px]">
                            {step}
                          </Text>
                        </View>
                      ))}
                  </View>
                )}

                {/* Collapse */}
                <TouchableOpacity
                  onPress={() => toggleExpanded(item.id)}
                  activeOpacity={0.6}
                  className="flex-row items-center py-4"
                >
                  <Ionicons name="chevron-up" size={15} color="#9ca3af" />
                  <Text className="text-sm text-gray-400 ml-1.5">Hide recipe</Text>
                </TouchableOpacity>
              </View>
            )}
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
        <View className="h-4 bg-gray-50" />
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
        if (isOwnPost(item.id)) {
          (navigation as any).navigate("ProfileTab");
        } else {
          navigation.navigate("UserProfile", { userId: item.id });
        }
      }}
    >
      {/* User avatar */}
      <View className="w-12 h-12 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={24} color="#9ca3af" />
        )}
      </View>

      {/* Name + badges */}
      <View className="flex-1 ml-3">
        <View className="flex-row items-center flex-wrap">
          <Text className="font-semibold text-gray-900 text-base" numberOfLines={1}>
            {item.name}
          </Text>
          {item.isVerified && (
            <View className="ml-1.5 w-4 h-4 rounded-full bg-primary-700 items-center justify-center">
              <Ionicons name="checkmark" size={10} color="white" />
            </View>
          )}
          {item.isPremium && (
            <View
              className="ml-1.5 px-1.5 py-0.5 rounded"
              style={{ backgroundColor: "#194132" }}
            >
              <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
            </View>
          )}
        </View>
        <Text className="text-sm text-gray-400 mt-0.5">
          {item.isFollowing ? "Following" : "Suggested for you"}
        </Text>
      </View>

      {/* Latest recipe post thumbnail — image if available, food icon if not */}
      {item.latestPost !== undefined && (
        <View
          className="w-12 h-12 rounded-xl overflow-hidden mx-3"
          style={{ backgroundColor: "#f1f5f9" }}
        >
          {item.latestPost?.image ? (
            <Image source={{ uri: item.latestPost.image }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Ionicons name="restaurant-outline" size={20} color="#9ca3af" />
            </View>
          )}
        </View>
      )}

      {/* Follow / Following button */}
      <TouchableOpacity
        className={`px-3 py-2 rounded-xl ${item.isFollowing ? "bg-gray-100" : "bg-primary-600"}`}
        onPress={(e) => { e.stopPropagation(); handleFollowFromSearch(item.id); }}
        activeOpacity={0.8}
      >
        <Text className={`text-sm font-semibold ${item.isFollowing ? "text-gray-600" : "text-white"}`}>
          {item.followStatus === "pending" ? "Requested" : item.isFollowing ? "Following" : "Follow"}
        </Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  // ─── Render: Comment row ─────────────────────────────────────────────────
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
          <Text className="font-semibold text-gray-800 text-sm">
            {item.user.name}
          </Text>
          {item.user.isVerified && (
            <View className="ml-1 w-3.5 h-3.5 rounded-full bg-primary-500 items-center justify-center">
              <Ionicons name="checkmark" size={8} color="white" />
            </View>
          )}
        </View>
        <Text className="text-sm text-gray-700 leading-[22px]">
          {item.content}
        </Text>
        <View className="flex-row items-center mt-2">
          <Text className="text-xs text-gray-400">
            {formatTimeAgo(item.createdAt)}
          </Text>
          <TouchableOpacity
            className="flex-row items-center ml-4"
            onPress={() => toggleCommentLike(item.id)}
          >
            <Ionicons
              name={item.isLiked ? "heart" : "heart-outline"}
              size={14}
              color={item.isLiked ? "#ef4444" : "#9ca3af"}
            />
            <Text className="text-xs text-gray-400 ml-1">
              {item.likesCount || 0}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity className="ml-4">
            <Text className="text-xs text-gray-500 font-medium">Reply</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // ─── Main Render ─────────────────────────────────────────────────────────
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Toast Banner */}
      <Animated.View
        style={{ transform: [{ translateY: toastAnim }] }}
        className="absolute top-0 left-0 right-0 z-50 mx-4 mt-3"
        pointerEvents="none"
      >
        <View className="bg-gray-900 rounded-2xl px-4 py-3 flex-row items-center shadow-lg">
          <View className="w-7 h-7 rounded-full bg-primary-500 items-center justify-center mr-3">
            <Ionicons name="notifications" size={14} color="white" />
          </View>
          <Text className="text-white text-sm font-medium flex-1">
            {toastMessage}
          </Text>
        </View>
      </Animated.View>

      {/* ── Top Bar ── */}
      <View className="flex-row items-center justify-between px-6 pt-2 pb-1">
        <Text className="text-3xl font-bold text-[#194132]">Newsfeed</Text>
        <View className="flex-row items-center gap-3">
          {/* Search icon with circle background */}
          <TouchableOpacity
            onPress={() => setShowSearchResults(true)}
            activeOpacity={0.7}
          >
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 19,
                backgroundColor: "#f1f5f9",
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
                backgroundColor: "#f1f5f9",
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
              <View className="absolute top-0 right-0 w-2 h-2 rounded-full bg-red-500" />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Create Post Shortcut (hides on scroll down) ── */}
      <Animated.View
        style={{
          overflow: "hidden",
          maxHeight: createPostAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, CREATE_POST_HEIGHT],
          }),
          opacity: createPostAnim,
        }}
      >
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => navigation.navigate("CreatePost")}
          style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 }}
          className="flex-row items-center gap-3"
        >
          <View className="w-12 h-12 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
            {currentUser?.profile_image_url ? (
              <Image
                source={{ uri: currentUser.profile_image_url }}
                className="w-full h-full"
              />
            ) : (
              <Ionicons name="person" size={24} color="#9ca3af" />
            )}
          </View>
          <View
            style={{ flex: 1, backgroundColor: "#f1f5f9", borderRadius: 24, paddingHorizontal: 20, paddingVertical: 16 }}
          >
            <Text className="text-base text-gray-400">What's today's meal?</Text>
          </View>
        </TouchableOpacity>
        <View className="h-px bg-gray-100" />
      </Animated.View>

      {/* ── Search Full-Screen Modal ── */}
      <Modal
        visible={showSearchResults}
        animationType="fade"
        statusBarTranslucent
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          {/* Search bar */}
          <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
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
              <Ionicons name="arrow-back" size={24} color="#374151" />
            </TouchableOpacity>
            <View className="flex-1 flex-row items-center bg-gray-100 rounded-xl px-4 py-2.5 ml-2">
              <Ionicons name="search" size={18} color="#9ca3af" />
              <TextInput
                className="flex-1 ml-2 text-base text-gray-800"
                placeholder="Search"
                placeholderTextColor="#9ca3af"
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
              <View className="items-center justify-center py-12">
                <ActivityIndicator size="large" color="#194132" />
              </View>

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
                      <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                        <Ionicons name="search-outline" size={40} color="#d1d5db" />
                      </View>
                      <Text className="text-lg font-semibold text-gray-800 text-center">
                        No results found for "{searchQuery}"
                      </Text>
                      <Text className="text-sm text-gray-400 mt-1 text-center">
                        Try a different term or check the spelling
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          setSearchQuery("");
                          setSearchData(null);
                          setHasSubmittedSearch(false);
                          setSuggestions([]);
                        }}
                        className="mt-5 px-6 py-2.5 rounded-full border border-gray-300"
                        activeOpacity={0.7}
                      >
                        <Text className="text-sm font-semibold text-gray-600">Clear Search</Text>
                      </TouchableOpacity>
                    </View>
                  );
                }

                // ── Weighted section order ─────────────────────────────────
                // If people score > recipe scores → People first
                // User recipe posts ALWAYS render before official recipes
                const showPeopleFirst =
                  searchData.userScore > (searchData.postScore + searchData.officialScore);

                // ── People section ─────────────────────────────────────────
                const PeopleSection = searchData.users.length > 0 ? (
                  <>
                    <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                      People
                    </Text>
                    {searchData.users.map((item) => (
                      <React.Fragment key={item.id}>
                        {renderSearchResult({ item })}
                        <View className="h-px bg-gray-50 mx-4" />
                      </React.Fragment>
                    ))}
                  </>
                ) : null;

                // ── User recipe posts ──────────────────────────────────────
                const UserPostsSection = searchData.posts.length > 0 ? (
                  <>
                    <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">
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
                          navigation.navigate("PostFeed", { postId: item.id, query: searchQuery });
                        }}
                      >
                        {/* Recipe image or food icon */}
                        <View
                          className="w-14 h-14 rounded-xl overflow-hidden"
                          style={{ backgroundColor: "#f1f5f9" }}
                        >
                          {item.image ? (
                            <Image source={{ uri: item.image }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                          ) : (
                            <View className="flex-1 items-center justify-center">
                              <Ionicons name="restaurant-outline" size={26} color="#9ca3af" />
                            </View>
                          )}
                        </View>

                        <View className="flex-1 ml-4">
                          <Text className="font-semibold text-gray-900 text-base" numberOfLines={1}>
                            {item.title}
                          </Text>
                          <View className="flex-row items-center mt-0.5 flex-wrap">
                            <Text className="text-sm text-gray-400" numberOfLines={1}>
                              {item.user.name}
                            </Text>
                            {(item.user as any).isPremium && (
                              <View
                                className="ml-1.5 px-1.5 py-0.5 rounded"
                                style={{ backgroundColor: "#194132" }}
                              >
                                <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
                              </View>
                            )}
                          </View>
                          {item.tags && item.tags.length > 0 && (
                            <Text className="text-xs text-gray-300 mt-0.5" numberOfLines={1}>
                              {item.tags.slice(0, 3).join(" · ")}
                            </Text>
                          )}
                        </View>
                        <Ionicons name="chevron-forward" size={16} color="#d1d5db" />
                      </TouchableOpacity>
                    ))}
                  </>
                ) : null;

                // ── Official HAIN Library (always below user posts) ────────
                const OfficialSection = searchData.officialRecipes.length > 0 ? (
                  <>
                    {/* Only show header if there are no user posts above (to avoid double "Recipes" label) */}
                    {searchData.posts.length === 0 && (
                      <Text className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                        Recipes
                      </Text>
                    )}
                    <Text className="px-4 pt-2 pb-1 text-xs font-medium text-gray-300">
                      From HAIN Library
                    </Text>
                    {searchData.officialRecipes.map((item: OfficialRecipe) => (
                      <TouchableOpacity
                        key={item.id}
                        className="flex-row items-center px-4 py-3"
                        activeOpacity={0.7}
                        onPress={() => {
                          setShowSearchResults(false);
                          setHasSubmittedSearch(false);
                          navigation.navigate("OfficialRecipeDetail", { recipeId: item.id, title: item.title });
                        }}
                      >
                        {/* Recipe image or HAIN leaf icon */}
                        <View
                          className="w-14 h-14 rounded-xl overflow-hidden items-center justify-center"
                          style={{ backgroundColor: "#e8f5f0" }}
                        >
                          {item.image ? (
                            <Image source={{ uri: item.image }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                          ) : (
                            <Ionicons name="leaf-outline" size={26} color="#194132" />
                          )}
                        </View>

                        <View className="flex-1 ml-4">
                          <View className="flex-row items-center flex-wrap">
                            <Text className="font-semibold text-gray-900 text-base mr-2" numberOfLines={1} style={{ flexShrink: 1 }}>
                              {item.title}
                            </Text>
                            <View
                              className="px-1.5 py-0.5 rounded-full"
                              style={{ backgroundColor: "#194132" }}
                            >
                              <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>OFFICIAL</Text>
                            </View>
                          </View>
                          <Text className="text-sm text-gray-400 mt-0.5">HAIN Official</Text>
                          {item.cookingTime ? (
                            <Text className="text-xs text-gray-300 mt-0.5">
                              {item.cookingTime}{item.cuisine ? ` · ${item.cuisine}` : ""}
                            </Text>
                          ) : null}
                        </View>

                        {/* "Cook" action — navigates to detail screen */}
                        <View
                          className="px-3 py-1.5 rounded-xl"
                          style={{ backgroundColor: "#194132" }}
                        >
                          <Text style={{ color: "white", fontSize: 12, fontWeight: "600" }}>Cook</Text>
                        </View>
                      </TouchableOpacity>
                    ))}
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
                      <>{PeopleSection}{UserPostsSection}{OfficialSection}</>
                    ) : (
                      // Recipe-intent: User Recipe Posts → Official → People
                      <>{UserPostsSection}{OfficialSection}{PeopleSection}</>
                    )}
                  </ScrollView>
                );
              })()

            ) : !hasSubmittedSearch && searchQuery.length >= 2 ? (
              /* ── Suggestions while typing (no recent save) ── */
              <View className="px-4 pt-2">
                {isSuggesting ? (
                  <ActivityIndicator size="small" color="#194132" style={{ marginTop: 20 }} />
                ) : suggestions.length > 0 ? (
                  suggestions.map((s) => (
                    <TouchableOpacity
                      key={s}
                      className="flex-row items-center py-3.5 border-b border-gray-50"
                      activeOpacity={0.7}
                      onPress={() => handleSubmitSearch(s)}
                    >
                      <Ionicons name="search-outline" size={17} color="#9ca3af" />
                      <Text className="flex-1 ml-3 text-sm text-gray-700">{s}</Text>
                      {/* Diagonal arrow = fill search bar with this term */}
                      <TouchableOpacity
                        onPress={() => { setSearchQuery(s); handleSearch(s); }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="arrow-up-outline" size={16} color="#d1d5db" style={{ transform: [{ rotate: "45deg" }] }} />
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
                    <Ionicons name="search-outline" size={17} color="#9ca3af" />
                    <Text className="flex-1 ml-3 text-sm text-gray-700">
                      Search for "<Text className="font-semibold">{searchQuery}</Text>"
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

            ) : (
              /* ── Default: Recent searches (up to 5) ── */
              <View className="px-4 pt-4">
                {recentSearches.length > 0 ? (
                  <>
                    <Text className="text-sm font-semibold text-gray-700 mb-2">Recent</Text>
                    {recentSearches.slice(0, 5).map((s) => (
                      <TouchableOpacity
                        key={s}
                        className="flex-row items-center py-3 border-b border-gray-50"
                        activeOpacity={0.7}
                        onPress={() => handleSubmitSearch(s)}
                      >
                        {/* Clock icon on left */}
                        <Ionicons name="time-outline" size={18} color="#9ca3af" />
                        <Text className="flex-1 ml-3 text-sm text-gray-700">{s}</Text>
                        {/* Diagonal arrow on right (tap to fill the search bar) */}
                        <TouchableOpacity
                          onPress={() => { setSearchQuery(s); handleSearch(s); }}
                          hitSlop={{ top: 8, bottom: 8, left: 12, right: 8 }}
                        >
                          <Ionicons name="arrow-up-outline" size={16} color="#9ca3af" style={{ transform: [{ rotate: "45deg" }] }} />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : (
                  <View className="items-center justify-center py-12">
                    <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                      <Ionicons name="search" size={36} color="#d1d5db" />
                    </View>
                    <Text className="text-lg font-semibold text-gray-800">Search Hain</Text>
                    <Text className="text-sm text-gray-400 mt-1">Find people and recipes</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* ── Feed List ── */}
      <FlatList
        data={posts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        onScroll={handleFeedScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={["#194132"]}
            tintColor="#194132"
          />
        }
        ListHeaderComponent={null}
        ListEmptyComponent={
          isLoading ? (
            <View className="items-center justify-center py-24">
              <ActivityIndicator size="large" color="#194132" />
            </View>
          ) : (
            <View className="items-center justify-center py-24 px-8">
              <Ionicons name="people-outline" size={48} color="#d1d5db" />
              <Text className="text-base font-semibold text-gray-500 mt-4 text-center">
                No posts yet
              </Text>
              <Text className="text-sm text-gray-400 mt-2 text-center leading-6">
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
              <Text className="text-xs text-gray-300">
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
      <Modal visible={showComments} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <View className="flex-1 bg-black/40 justify-end">
            <View
              className="bg-white rounded-t-3xl"
              style={{ maxHeight: "85%", minHeight: 300 }}
            >
              {/* Handle bar */}
              <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-1" />

              {/* Header */}
              <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-100">
                <View>
                  <Text className="text-base font-bold text-gray-900">
                    Comments
                  </Text>
                  {selectedPost && (
                    <Text className="text-xs text-gray-400 mt-0.5">
                      {selectedPost.title
                        ? `${selectedPost.title} · `
                        : ""}
                      {selectedPost.user.name}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => setShowComments(false)}
                  className="w-8 h-8 rounded-full bg-gray-100 items-center justify-center"
                >
                  <Ionicons name="close" size={18} color="#374151" />
                </TouchableOpacity>
              </View>

              {/* Comments List */}
              <View style={{ flex: 1 }}>
                {loadingComments ? (
                  <View className="items-center justify-center py-8">
                    <ActivityIndicator size="small" color="#194132" />
                  </View>
                ) : (
                  <FlatList
                    data={comments}
                    extraData={comments}
                    renderItem={renderComment}
                    keyExtractor={(item) => item.id}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ paddingBottom: 8, flexGrow: 1 }}
                    ListEmptyComponent={
                      <View className="items-center justify-center py-10">
                        <Ionicons
                          name="chatbubble-outline"
                          size={44}
                          color="#e5e7eb"
                        />
                        <Text className="text-gray-400 mt-2 font-medium">
                          No comments yet
                        </Text>
                        <Text className="text-gray-300 text-xs mt-1">
                          Be the first to comment
                        </Text>
                      </View>
                    }
                  />
                )}
              </View>

              {/* Comment Input */}
              <View
                className="flex-row items-center px-4 py-3 border-t border-gray-100 bg-white"
                style={{
                  paddingBottom: Platform.OS === "ios" ? 24 : 12,
                }}
              >
                <View className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
                  <Ionicons name="person" size={18} color="#9ca3af" />
                </View>
                <TextInput
                  className="flex-1 mx-3 bg-gray-100 rounded-full px-4 py-2 text-sm text-gray-800"
                  placeholder="Write a comment..."
                  placeholderTextColor="#9ca3af"
                  value={newComment}
                  onChangeText={setNewComment}
                  multiline
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!newComment.trim() || submittingComment}
                  className="w-9 h-9 rounded-full bg-primary-600 items-center justify-center"
                  style={{ opacity: newComment.trim() ? 1 : 0.4 }}
                >
                  {submittingComment ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons name="send" size={15} color="white" />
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
                    <Image source={require("../../../assets/images/edit-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
                  onPress={() => {
                    setShowPrivacyPicker(true);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#f0f4ff" }}>
                    <Image source={require("../../../assets/images/eye-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
                  onPress={() => {
                    setShowDeleteConfirm(true);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fef2f2" }}>
                    <Image source={require("../../../assets/images/trash-xmark-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
                  onPress={() => openReportModal("post")}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fef2f2" }}>
                    <Image source={require("../../../assets/images/pennant-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
                    <Image source={require("../../../assets/images/remove-user-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
                  onPress={() => {
                    setShowBlockConfirm(true);
                  }}
                >
                  <View className="w-10 h-10 rounded-2xl items-center justify-center mr-3" style={{ backgroundColor: "#fff7ed" }}>
                    <Image source={require("../../../assets/images/user-forbidden-alt-feed.png")} style={{ width: 22, height: 22 }} resizeMode="contain" />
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
      <Modal visible={showPrivacyPicker} animationType="slide" transparent onRequestClose={() => setShowPrivacyPicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }} activeOpacity={1} onPress={() => setShowPrivacyPicker(false)}>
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
                    {updatingPrivacy && isCurrent
                      ? <ActivityIndicator size="small" color="#194132" />
                      : <Ionicons name={icons[v]} size={20} color={isCurrent ? "#194132" : "#9ca3af"} />
                    }
                  </View>
                  <View className="flex-1">
                    <Text className={`font-semibold ${isCurrent ? "text-primary-800" : "text-gray-800"}`}>{labels[v]}</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">{descs[v]}</Text>
                  </View>
                  {isCurrent && <Ionicons name="checkmark" size={18} color="#194132" />}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 items-center" onPress={() => setShowPrivacyPicker(false)}>
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Delete Confirmation Modal ── */}
      <Modal visible={showDeleteConfirm} animationType="fade" transparent onRequestClose={() => setShowDeleteConfirm(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View className="bg-white rounded-3xl p-6 w-full">
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fef2f2" }}>
              <Image source={require("../../../assets/images/trash-xmark-feed.png")} style={{ width: 30, height: 30 }} resizeMode="contain" />
            </View>
            <Text className="text-lg font-bold text-gray-900 text-center">Delete Post?</Text>
            <Text className="text-sm text-gray-400 text-center mt-2 leading-5">
              This will permanently remove the post{activeDropdown && ((activeDropdown.ingredients?.length ?? 0) > 0 || (activeDropdown.instructions?.length ?? 0) > 0) ? " and its recipe" : ""}. This cannot be undone.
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
                {deletingPost
                  ? <ActivityIndicator size="small" color="white" />
                  : <Text className="font-semibold text-white">Delete</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Block Confirmation Modal ── */}
      <Modal visible={showBlockConfirm} animationType="fade" transparent onRequestClose={() => setShowBlockConfirm(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View className="bg-white rounded-3xl p-6 w-full">
            <View className="w-14 h-14 rounded-full items-center justify-center self-center mb-4" style={{ backgroundColor: "#fff7ed" }}>
              <Image source={require("../../../assets/images/user-forbidden-alt-feed.png")} style={{ width: 30, height: 30 }} resizeMode="contain" />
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
                {blockingUser
                  ? <ActivityIndicator size="small" color="white" />
                  : <Text className="font-semibold text-white">Block</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Edit Post Modal ── */}
      <Modal visible={showEditModal} animationType="slide" onRequestClose={() => setShowEditModal(false)}>
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
            {/* Header */}
            <View className="flex-row items-center justify-between px-5 py-4 border-b border-gray-100">
              <TouchableOpacity onPress={() => setShowEditModal(false)} disabled={savingEdit}>
                <Text className="text-base text-gray-400">Cancel</Text>
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900">Edit Post</Text>
              <TouchableOpacity onPress={saveEdit} disabled={savingEdit}>
                {savingEdit
                  ? <ActivityIndicator size="small" color="#194132" />
                  : <Text className="text-base font-semibold text-primary-800">Save</Text>
                }
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
              {/* ── Media Section ── */}
              <View className="px-5 pt-5 pb-4">
                <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Media</Text>
                {editMedia !== null ? (
                  <View>
                    {/* Preview */}
                    <View style={{ borderRadius: 16, overflow: "hidden" }}>
                      {(() => {
                        const post = activeDropdownRef.current;
                        const isVideo =
                          editMedia === "keep"
                            ? !post?.image && !!post?.video
                            : (editMedia as { uri: string; type: string }).type === "video";
                        const uri =
                          editMedia === "keep"
                            ? (post?.image || post?.video || "")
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
                      {/* Change */}
                      <TouchableOpacity
                        className="flex-1 flex-row items-center justify-center py-2.5 rounded-2xl bg-gray-100"
                        onPress={pickEditMedia}
                        disabled={savingEdit}
                      >
                        <Ionicons name="swap-horizontal-outline" size={16} color="#374151" />
                        <Text className="text-sm font-medium text-gray-700 ml-1.5">Change</Text>
                      </TouchableOpacity>
                      {/* Remove */}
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
                  /* No media — show add button */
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

              {/* Recipe post fields */}
              {activeDropdownRef.current && ((activeDropdownRef.current.ingredients?.length ?? 0) > 0 || (activeDropdownRef.current.instructions?.length ?? 0) > 0) ? (
                <>
                  {/* Title */}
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

                  {/* Caption */}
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

                  {/* Ingredients */}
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
                        <TouchableOpacity onPress={() => setEditIngredients((p) => p.filter((_, i) => i !== idx))} disabled={editIngredients.length === 1}>
                          <Ionicons name="remove-circle-outline" size={20} color={editIngredients.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  {/* Steps */}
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
                        <TouchableOpacity onPress={() => setEditInstructions((p) => p.filter((_, i) => i !== idx))} disabled={editInstructions.length === 1} style={{ paddingTop: 8 }}>
                          <Ionicons name="remove-circle-outline" size={20} color={editInstructions.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                /* Simple post - caption only */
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
                    selectedReason === reason.key
                      ? "border-primary-500 bg-primary-500"
                      : "border-gray-300"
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
      {/* ── Post Detail Modal ── */}
      <Modal
        visible={showPostDetail}
        animationType="slide"
        onRequestClose={() => setShowPostDetail(false)}
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
            {/* Header */}
            <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
              <TouchableOpacity onPress={() => setShowPostDetail(false)} className="p-1 -ml-1">
                <Ionicons name="arrow-back" size={24} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-900 ml-3 flex-1" numberOfLines={1}>
                {detailPost?.title || "Post"}
              </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
              {/* Hero image */}
              {detailPost?.image && (
                <Image
                  source={{ uri: detailPost.image }}
                  style={{ width: "100%", height: 300 }}
                  resizeMode="cover"
                />
              )}
              {!detailPost?.image && detailPost?.video && (
                <View style={{ height: 300, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center" }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="play" size={28} color="white" />
                  </View>
                  <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 8 }}>Video</Text>
                </View>
              )}

              {/* User info */}
              {detailPost && (
                <View className="flex-row items-center px-5 pt-4 pb-2">
                  <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
                    {detailPost.user.avatar
                      ? <Image source={{ uri: detailPost.user.avatar }} className="w-full h-full" />
                      : <Ionicons name="person" size={20} color="#9ca3af" />
                    }
                  </View>
                  <View className="ml-3 flex-1">
                    <Text className="text-sm font-semibold text-gray-900">{detailPost.user.name}</Text>
                    <Text className="text-xs text-gray-400 mt-0.5">{formatTimeAgo(detailPost.createdAt)}</Text>
                  </View>
                </View>
              )}

              {/* Engagement bar */}
              {detailPost && (
                <View className="flex-row items-center px-5 py-2">
                  <TouchableOpacity className="flex-row items-center mr-6" onPress={handleDetailLike} activeOpacity={0.6}>
                    <Ionicons name={detailPost.isLiked ? "heart" : "heart-outline"} size={24} color={detailPost.isLiked ? "#ef4444" : "#9ca3af"} />
                    <Text className={`text-sm ml-1.5 ${detailPost.isLiked ? "text-red-400" : "text-gray-400"}`}>
                      {formatCount(detailPost.likesCount)}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    className="flex-row items-center mr-6"
                    activeOpacity={0.6}
                    onPress={() => detailCommentInputRef.current?.focus()}
                  >
                    <Ionicons name="chatbubble-outline" size={22} color="#9ca3af" />
                    <Text className="text-sm text-gray-400 ml-1.5">{formatCount(detailPost.commentsCount)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity activeOpacity={0.6} onPress={() => detailPost && handleOpenShare(detailPost)}>
                    <Ionicons name="share-outline" size={22} color="#9ca3af" />
                  </TouchableOpacity>
                  <View className="flex-1" />
                  <TouchableOpacity onPress={handleDetailBookmark} activeOpacity={0.6}>
                    <Ionicons
                      name={detailPost.isBookmarked ? "bookmark" : "bookmark-outline"}
                      size={22}
                      color={detailPost.isBookmarked ? "#194132" : "#9ca3af"}
                    />
                  </TouchableOpacity>
                </View>
              )}

              <View className="h-px bg-gray-100 mx-5 mt-1" />

              {/* Title */}
              {detailPost?.title && (
                <Text className="px-5 pt-5 text-2xl font-bold text-gray-900">{detailPost.title}</Text>
              )}

              {/* Tags */}
              {detailPost?.tags && detailPost.tags.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 2 }}>
                  {detailPost.tags.map((tag, i) => (
                    <View key={i} className="bg-primary-50 px-4 py-1.5 rounded-full mr-2">
                      <Text className="text-sm font-medium text-primary-700">{tag}</Text>
                    </View>
                  ))}
                </ScrollView>
              )}

              {/* Caption */}
              {!!detailPost?.description && (
                <Text className="px-5 pt-3 text-base text-gray-800 leading-7">{detailPost.description}</Text>
              )}

              {/* Ingredients — fully expanded */}
              {detailPost?.ingredients && detailPost.ingredients.length > 0 && (
                <View className="px-5 mt-6">
                  <Text className="text-base font-bold text-gray-900 mb-1">
                    Ingredients{" "}
                    <Text className="font-normal text-gray-400">({detailPost.ingredients.length})</Text>
                  </Text>
                  {detailPost.ingredients.map((ing, i) => {
                    const name   = typeof ing === "string" ? ing : ing.name;
                    const amount = typeof ing === "string" ? "" : ing.amount;
                    return (
                      <View key={i} className="flex-row items-center py-3.5 border-b border-gray-50">
                        <View className="w-2 h-2 rounded-full mr-4 shrink-0" style={{ backgroundColor: "#194132" }} />
                        <Text className="text-base text-gray-900 flex-1">{name}</Text>
                        {!!amount && <Text className="text-sm text-gray-400 ml-2">{amount}</Text>}
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Steps — fully expanded */}
              {detailPost?.instructions && detailPost.instructions.length > 0 && (
                <View className="px-5 mt-6">
                  <Text className="text-base font-bold text-gray-900 mb-1">Steps</Text>
                  {detailPost.instructions.map((step, i) => (
                    <View key={i} className="flex-row items-start py-4 border-b border-gray-50">
                      <View
                        className="items-center justify-center rounded-full mr-4 shrink-0"
                        style={{ width: 28, height: 28, backgroundColor: "#e8f5f0" }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: "700", color: "#194132" }}>{i + 1}</Text>
                      </View>
                      <Text className="text-base text-gray-900 flex-1 leading-7 pt-0.5">{step}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Comments */}
              <View className="px-5 mt-6">
                <Text className="text-base font-bold text-gray-900 mb-4">
                  Comments{detailPost?.commentsCount ? ` (${detailPost.commentsCount})` : ""}
                </Text>
                {loadingDetailComments ? (
                  <ActivityIndicator size="small" color="#194132" />
                ) : detailComments.length === 0 ? (
                  <Text className="text-sm text-gray-400 text-center py-4">No comments yet. Be the first!</Text>
                ) : (
                  detailComments.map((comment) => (
                    <View key={comment.id} className="flex-row items-start mb-4">
                      <View className="w-8 h-8 rounded-full bg-gray-100 items-center justify-center overflow-hidden mr-3 shrink-0">
                        {comment.user.avatar
                          ? <Image source={{ uri: comment.user.avatar }} className="w-full h-full" />
                          : <Ionicons name="person" size={16} color="#9ca3af" />
                        }
                      </View>
                      <View className="flex-1 bg-gray-50 rounded-2xl px-4 py-3">
                        <Text className="text-sm font-semibold text-gray-800 mb-1">{comment.user.name}</Text>
                        <Text className="text-sm text-gray-700 leading-5">{comment.content}</Text>
                        <Text className="text-xs text-gray-400 mt-1.5">{formatTimeAgo(comment.createdAt)}</Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>

            {/* Comment input — fixed at bottom */}
            <View className="flex-row items-center px-4 py-3 border-t border-gray-100">
              <View className="w-8 h-8 rounded-full bg-gray-100 items-center justify-center overflow-hidden mr-3 shrink-0">
                {currentUser?.profile_image_url
                  ? <Image source={{ uri: currentUser.profile_image_url }} className="w-full h-full" />
                  : <Ionicons name="person" size={16} color="#9ca3af" />
                }
              </View>
              <View className="flex-1 flex-row items-center bg-gray-100 rounded-full px-4 py-2.5">
                <TextInput
                  ref={detailCommentInputRef}
                  value={detailNewComment}
                  onChangeText={setDetailNewComment}
                  placeholder="Add a comment..."
                  placeholderTextColor="#9ca3af"
                  style={{ flex: 1, fontSize: 14, color: "#111827" }}
                  returnKeyType="send"
                  onSubmitEditing={submitDetailComment}
                />
                {detailNewComment.trim().length > 0 && (
                  <TouchableOpacity onPress={submitDetailComment} disabled={submittingDetailComment} style={{ marginLeft: 8 }}>
                    {submittingDetailComment
                      ? <ActivityIndicator size="small" color="#194132" />
                      : <Ionicons name="send" size={18} color="#194132" />
                    }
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
