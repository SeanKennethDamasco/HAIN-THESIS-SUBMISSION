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
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFeedStore } from "../../store/feedStore";
import { useAuthStore } from "../../store/authStore";
import { useFabStore } from "../../store/fabStore";
import {
  FeedPost,
  FeedUser,
  PostComment,
  ReportReason,
  feedApi,
} from "../../api/feedApi";
import { uploadApi } from "../../api/uploadApi";

const VISIBILITY_OPTIONS = [
  {
    value: "public" as const,
    label: "Public",
    desc: "Anyone can see this post",
    icon: require("../../../assets/images/globe-thin.png"),
  },
  {
    value: "followers" as const,
    label: "Followers",
    desc: "Only accepted followers",
    icon: require("../../../assets/images/followers-thin.png"),
  },
  {
    value: "private" as const,
    label: "Private",
    desc: "Only you",
    icon: require("../../../assets/images/lock-thin.png"),
  },
];

const FeedScreen = () => {
  const {
    posts,
    followingUsers,
    isLoading,
    isRefreshing,
    isLoadingMore,
    hasMore,
    fetchFeed,
    loadMorePosts,
    fetchSuggestedUsers,
    fetchFollowingUsers,
    toggleLike,
    toggleBookmark,
    toggleFollow,
  } = useFeedStore();

  const { user: currentUser } = useAuthStore();
  const fabTrigger = useFabStore((state) => state.trigger);
  const fabActiveTab = useFabStore((state) => state.activeTab);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<FeedUser[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);

  // Comments modal state
  const [showComments, setShowComments] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState("");
  const [loadingComments, setLoadingComments] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  const navigation = useNavigation();

  // Notifications state
  const [unreadCount, setUnreadCount] = useState(0);
  const [toastMessage, setToastMessage] = useState("");
  const toastAnim = useRef(new Animated.Value(-80)).current;

  // Create post modal state
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [postCaption, setPostCaption] = useState("");
  const [postIngredients, setPostIngredients] = useState<
    { name: string; amount: string }[]
  >([{ name: "", amount: "" }]);
  const [postInstructions, setPostInstructions] = useState<string[]>([""]);
  const [postMedia, setPostMedia] = useState<{
    uri: string;
    type: "image" | "video";
  } | null>(null);
  const [creatingPost, setCreatingPost] = useState(false);
  const [postMode, setPostMode] = useState<"simple" | "recipe">("simple");
  const [postVisibility, setPostVisibility] = useState<"public" | "followers" | "private">("public");
  const [showVisibilityPicker, setShowVisibilityPicker] = useState(false);

  // Derived post mode — recomputed on every render from state
  const validIngredients = postIngredients.filter((i) => i.name.trim());
  const validInstructions = postInstructions.filter((s) => s.trim());
  const isRecipeMode = postMode === "recipe";
  const isPostEnabled = isRecipeMode
    ? !!(postCaption.trim() && postMedia && validIngredients.length > 0 && validInstructions.length > 0)
    : postCaption.trim().length > 0;

  // Expanded description state
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());

  // Ingredients & instructions dropdown state
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [expandedInstructions, setExpandedInstructions] = useState<Set<string>>(
    new Set(),
  );

  // Dropdown & report state
  const [activeDropdown, setActiveDropdown] = useState<FeedPost | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportType, setReportType] = useState<"post" | "user" | null>(null);
  const [selectedReason, setSelectedReason] = useState<ReportReason | "">("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const REPORT_REASONS: { key: ReportReason; label: string }[] = [
    { key: "spam", label: "Spam" },
    { key: "inappropriate", label: "Inappropriate Content" },
    { key: "harassment", label: "Harassment or Bullying" },
    { key: "false_info", label: "False Information" },
    { key: "other", label: "Other" },
  ];

  const searchTimeout = useRef<NodeJS.Timeout | null>(null);
  const isFirstRender = useRef(true);

  const loadData = useCallback(async () => {
    await Promise.all([
      fetchFeed(),
      fetchSuggestedUsers(),
      fetchFollowingUsers(),
    ]);
  }, [fetchFeed, fetchSuggestedUsers, fetchFollowingUsers]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
      Animated.delay(3500),
      Animated.timing(toastAnim, { toValue: -80, duration: 300, useNativeDriver: true }),
    ]).start();
  }, [toastAnim]);

  const fetchUnreadCount = useCallback(async () => {
    try {
      const count = await feedApi.getUnreadNotificationCount();
      setUnreadCount(count);
      if (count > 0) {
        showToast(
          count === 1
            ? "You have 1 new notification"
            : `You have ${count} new notifications`
        );
      }
    } catch {}
  }, [showToast]);

  useEffect(() => {
    loadData();
    fetchUnreadCount();
  }, [loadData, fetchUnreadCount]);

  // Listen for FAB trigger from tab bar - only respond if FeedTab is active
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (fabActiveTab === "FeedTab") {
      setShowCreatePost(true);
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab]);

  const onRefresh = useCallback(async () => {
    await Promise.all([fetchFeed(true), fetchFollowingUsers()]);
  }, [fetchFeed, fetchFollowingUsers]);

  // Search with debounce
  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);

    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    if (query.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    setShowSearchResults(true);

    searchTimeout.current = setTimeout(async () => {
      try {
        const results = await feedApi.searchUsers(query);
        const seen = new Set<string>();
        setSearchResults(results.filter((u) => seen.has(u.id) ? false : (seen.add(u.id), true)));
      } catch (error) {
        console.error("Search error:", error);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, []);

  const handleFollowFromSearch = async (userId: string) => {
    await toggleFollow(userId);
    setSearchResults((prev) =>
      prev.map((u) =>
        u.id === userId ? { ...u, isFollowing: !u.isFollowing } : u,
      ),
    );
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

  // Media picker (PNG, JPEG, MP4 — video max 5 minutes)
  const pickMedia = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Permission needed",
        "Please allow access to your media library.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsEditing: false,
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      const isVideo = asset.type === "video";

      if (isVideo) {
        if (asset.duration && asset.duration > 300000) {
          Alert.alert(
            "Video too long",
            "Please select a video that is 5 minutes or shorter.",
          );
          return;
        }
        const ext = asset.uri.split(".").pop()?.toLowerCase();
        if (ext && !["mp4", "mov"].includes(ext)) {
          Alert.alert("Unsupported format", "Please select an MP4 video.");
          return;
        }
      } else {
        const ext = asset.uri.split(".").pop()?.toLowerCase();
        if (ext && !["jpg", "jpeg", "png"].includes(ext)) {
          Alert.alert(
            "Unsupported format",
            "Please select a PNG or JPEG image.",
          );
          return;
        }
      }

      setPostMedia({ uri: asset.uri, type: isVideo ? "video" : "image" });
    }
  };

  // Ingredient row helpers
  const addIngredient = () => {
    setPostIngredients((prev) => [...prev, { name: "", amount: "" }]);
  };

  const removeIngredient = (index: number) => {
    if (postIngredients.length === 1) return;
    setPostIngredients((prev) => prev.filter((_, i) => i !== index));
  };

  const updateIngredient = (
    index: number,
    field: "name" | "amount",
    value: string,
  ) => {
    setPostIngredients((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  };

  // Instruction row helpers
  const addInstruction = () => {
    setPostInstructions((prev) => [...prev, ""]);
  };

  const removeInstruction = (index: number) => {
    if (postInstructions.length === 1) return;
    setPostInstructions((prev) => prev.filter((_, i) => i !== index));
  };

  const updateInstruction = (index: number, value: string) => {
    setPostInstructions((prev) =>
      prev.map((item, i) => (i === index ? value : item)),
    );
  };

  // Create post — smart validation: Simple Post vs Recipe Post
  const handleCreatePost = async () => {
    if (creatingPost) return;

    // Recipe Mode: show friendly alert if not all fields are filled
    if (isRecipeMode && !isPostEnabled) {
      Alert.alert(
        "Almost There!",
        "Sharing a recipe? Make sure to include a photo, all ingredients, and the cooking steps so others can try it too!",
      );
      return;
    }

    // Simple Mode: silently block if no caption
    if (!isPostEnabled) return;

    setCreatingPost(true);
    try {
      let imageUrl: string | null = null;
      let videoUrl: string | null = null;

      if (postMedia) {
        try {
          if (postMedia.type === "video") {
            const uploadResult = await uploadApi.uploadVideo(postMedia.uri);
            videoUrl = uploadResult.url;
          } else {
            const uploadResult = await uploadApi.uploadImage(postMedia.uri);
            imageUrl = uploadResult.url;
          }
        } catch (uploadError) {
          console.error("Media upload error:", uploadError);
          Alert.alert(
            "Upload Error",
            "Failed to upload media. Please try again.",
          );
          setCreatingPost(false);
          return;
        }
      }

      const tags = validIngredients.map((i) => i.name.trim());

      await feedApi.createPost({
        title: null,
        description: postCaption.trim() || null,
        image: imageUrl,
        video: videoUrl,
        tags,
        ingredients: validIngredients.length > 0 ? validIngredients : null,
        instructions: validInstructions.length > 0 ? validInstructions : null,
        visibility: postVisibility,
      });

      closeCreatePost();
    } catch (error) {
      console.error("Error creating post:", error);
      Alert.alert("Error", "Failed to create post. Please try again.");
    } finally {
      setCreatingPost(false);
    }
  };

  const closeCreatePost = () => {
    setShowCreatePost(false);
    setPostMode("simple");
    setPostVisibility("public");
    setShowVisibilityPicker(false);
    setPostCaption("");
    setPostIngredients([{ name: "", amount: "" }]);
    setPostInstructions([""]);
    setPostMedia(null);
  };

  const reportTargetRef = useRef<FeedPost | null>(null);

  const openReportModal = (type: "post" | "user") => {
    reportTargetRef.current = activeDropdown;
    setReportType(type);
    setSelectedReason("");
    setActiveDropdown(null);
    setShowReportModal(true);
  };

  const submitReport = async () => {
    const target = reportTargetRef.current;
    if (!selectedReason || !target || submittingReport) return;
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

  const formatTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor(
      (now.getTime() - date.getTime()) / (1000 * 60),
    );

    if (diffInMinutes < 1) return "Just now";
    if (diffInMinutes < 60) return `${diffInMinutes}mins ago`;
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

  // Check if post belongs to current user
  const isOwnPost = (userId: string): boolean => {
    return currentUser?.user_id === userId;
  };

  const renderStoryUser = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity className="items-center mx-2" activeOpacity={0.7}>
      <View className="relative">
        <View className="w-16 h-16 rounded-full border-2 border-primary-500 p-0.5">
          <View className="w-full h-full rounded-full bg-gray-200 items-center justify-center overflow-hidden">
            {item.avatar ? (
              <Image source={{ uri: item.avatar }} className="w-full h-full" />
            ) : (
              <Ionicons name="person" size={28} color="#9ca3af" />
            )}
          </View>
        </View>
        {item.isOnline && (
          <View className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-green-500 border-2 border-white" />
        )}
      </View>
      <Text
        className="text-xs text-gray-700 mt-1 text-center"
        numberOfLines={1}
      >
        {item.name?.split(" ")[0]}
      </Text>
    </TouchableOpacity>
  );

  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isExpanded = expandedPosts.has(item.id);
    const isOwn = isOwnPost(item.user.id);
    const isIngredientsExpanded = expandedIngredients.has(item.id);
    const isInstructionsExpanded = expandedInstructions.has(item.id);
    const hasIngredients = item.ingredients && item.ingredients.length > 0;
    const hasInstructions = item.instructions && item.instructions.length > 0;
    const hasRecipe = hasIngredients || hasInstructions;
    // Simple post = no ingredients AND no instructions (image/foodName are optional extras)
    const isSimplePost = !hasIngredients && !hasInstructions;

    return (
      <View className="bg-white mb-3 mx-4 rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        {/* User Profile Header */}
        <View className="flex-row items-center px-4 pt-4 pb-2">
          <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
            {item.user.avatar ? (
              <Image
                source={{ uri: item.user.avatar }}
                className="w-full h-full"
              />
            ) : (
              <Ionicons name="person" size={20} color="#9ca3af" />
            )}
          </View>
          <View className="flex-1 ml-3">
            <View className="flex-row items-center">
              <Text className="font-semibold text-gray-900 text-sm">
                {item.user.name}
              </Text>
              {item.user.isVerified && (
                <View className="ml-1 w-4 h-4 rounded-full bg-primary-600 items-center justify-center">
                  <Ionicons name="checkmark" size={9} color="white" />
                </View>
              )}
            </View>
            <View className="flex-row items-center">
              <Text className="text-xs text-gray-400">
                {formatTimeAgo(item.createdAt)}
              </Text>
              {item.visibility && (
                <>
                  <Text className="text-xs text-gray-300 mx-1">·</Text>
                  <Image
                    source={
                      item.visibility === "followers"
                        ? require("../../../assets/images/followers-thin.png")
                        : item.visibility === "private"
                        ? require("../../../assets/images/lock-thin.png")
                        : require("../../../assets/images/globe-thin.png")
                    }
                    style={{ width: 11, height: 11, tintColor: "#9ca3af" }}
                    resizeMode="contain"
                  />
                  <Text className="text-xs text-gray-400 ml-1 capitalize">{item.visibility}</Text>
                </>
              )}
            </View>
          </View>
          {!isOwn && item.user.followStatus !== "accepted" && (
            <TouchableOpacity
              onPress={() => toggleFollow(item.user.id)}
              activeOpacity={0.7}
              className="mr-2"
            >
              {item.user.followStatus === "pending" ? (
                <View className="px-3 py-1 rounded-full border border-gray-300">
                  <Text className="text-xs text-gray-400">Requested</Text>
                </View>
              ) : (
                <View className="px-3 py-1 rounded-full border border-primary-400">
                  <Text className="text-xs text-primary-600">Follow</Text>
                </View>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            className="p-1"
            onPress={() => setActiveDropdown(item)}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color="#9ca3af" />
          </TouchableOpacity>
        </View>

        {/* Simple Post: clean card — foodName + caption + optional image */}
        {isSimplePost ? (
          <>
            {(!!item.title || !!item.description) && (
              <View className="px-4 pb-2">
                {!!item.title && (
                  <Text className="text-base font-bold text-gray-900 mb-1">{item.title}</Text>
                )}
                {!!item.description && (
                  <Text className="text-sm text-gray-500 leading-5">{item.description}</Text>
                )}
              </View>
            )}
            {item.image ? (
              <Image source={{uri: item.image}} className="w-full h-64" resizeMode="cover" />
            ) : item.video ? (
              <View className="w-full h-64 bg-gray-100 items-center justify-center">
                <View className="w-14 h-14 rounded-full bg-primary-700 items-center justify-center">
                  <Ionicons name="play" size={26} color="white" />
                </View>
                <Text className="text-xs text-gray-400 mt-2">Video post</Text>
              </View>
            ) : null}
          </>
        ) : (
          <>
            {/* Ingredient Tags — horizontal scrollable */}
            {item.tags && item.tags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="px-4 mb-2"
                contentContainerStyle={{paddingRight: 16}}
              >
                {item.tags.map((tag, index) => (
                  <View key={index} className="bg-primary-50 border border-primary-100 px-3 py-1 rounded-full mr-2">
                    <Text className="text-xs font-medium text-primary-700">{tag}</Text>
                  </View>
                ))}
              </ScrollView>
            )}

            {/* Card body — tap to reveal recipe details */}
            <TouchableOpacity
              activeOpacity={hasRecipe ? 0.95 : 1}
              onPress={() => hasRecipe && toggleExpanded(item.id)}
            >
              {/* Food Name */}
              <View className="px-4 mb-1">
                <Text className="text-base font-bold text-gray-900">{item.title}</Text>
              </View>

              {/* Caption */}
              {!!item.description && (
                <View className="px-4 mb-3">
                  <Text className="text-sm text-gray-500 leading-5">{item.description}</Text>
                </View>
              )}

              {/* Media */}
              {item.image ? (
                <Image source={{uri: item.image}} className="w-full h-64" resizeMode="cover" />
              ) : item.video ? (
                <View className="w-full h-64 bg-gray-100 items-center justify-center">
                  <View className="w-14 h-14 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={26} color="white" />
                  </View>
                  <Text className="text-xs text-gray-400 mt-2">Video post</Text>
                </View>
              ) : null}

              {/* Recipe hint when collapsed */}
              {hasRecipe && !isExpanded && (
                <View className="flex-row items-center px-4 py-2">
                  <Ionicons name="restaurant-outline" size={13} color="#16a34a" />
                  <Text className="text-xs text-primary-600 ml-1 font-medium">View recipe details</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Expanded: Ingredients + Instructions accordions */}
            {isExpanded && (
              <View className="px-4 mt-1 mb-2">
                {hasIngredients && (
                  <View>
                    <TouchableOpacity
                      className="flex-row items-center justify-between py-2.5"
                      onPress={() => toggleIngredients(item.id)}
                      activeOpacity={0.7}
                    >
                      <Text className="text-sm font-semibold text-gray-700">
                        Ingredients{" "}
                        <Text className="font-normal text-gray-400">({item.ingredients!.length})</Text>
                      </Text>
                      <Ionicons
                        name={isIngredientsExpanded ? "chevron-up" : "chevron-down"}
                        size={15}
                        color="#9ca3af"
                      />
                    </TouchableOpacity>
                    {isIngredientsExpanded && (
                      <View>
                        {item.ingredients!.map((ingredient, index) => {
                          const name = typeof ingredient === "string" ? ingredient : ingredient.name;
                          const amount = typeof ingredient === "string" ? "" : ingredient.amount;
                          return (
                            <View key={index} className="flex-row items-center py-2.5 border-b border-gray-100">
                              <Ionicons name="ellipse" size={5} color="#9ca3af" style={{ marginRight: 10 }} />
                              <Text className="text-sm text-gray-700 flex-1">
                                <Text className="font-medium">{name}</Text>
                                {amount ? <Text className="text-gray-400"> — {amount}</Text> : null}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                {hasIngredients && hasInstructions && (
                  <View className="h-px bg-gray-100 my-1" />
                )}

                {hasInstructions && (
                  <View>
                    <TouchableOpacity
                      className="flex-row items-center justify-between py-2.5"
                      onPress={() => toggleInstructions(item.id)}
                      activeOpacity={0.7}
                    >
                      <Text className="text-sm font-semibold text-gray-700">Instructions</Text>
                      <Ionicons
                        name={isInstructionsExpanded ? "chevron-up" : "chevron-down"}
                        size={15}
                        color="#9ca3af"
                      />
                    </TouchableOpacity>
                    {isInstructionsExpanded && (
                      <View>
                        {item.instructions!.map((step, index) => (
                          <View key={index} className="flex-row items-start py-2.5 border-b border-gray-100">
                            <Text className="text-sm font-bold text-primary-700 mr-3 w-6 shrink-0">
                              {String(index + 1).padStart(2, "0")}
                            </Text>
                            <Text className="text-sm text-gray-700 flex-1 leading-5">{step}</Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
          </>
        )}

        {/* Engagement Bar — Heart, Comment, Save, Share */}
        <View className="flex-row items-center px-4 py-3 border-t border-gray-50">
          <TouchableOpacity
            className="flex-row items-center mr-5"
            onPress={() => toggleLike(item.id)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={item.isLiked ? "heart" : "heart-outline"}
              size={22}
              color={item.isLiked ? "#ef4444" : "#9ca3af"}
            />
            <Text className="text-sm text-gray-400 ml-1.5">
              {formatCount(item.likesCount)}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="flex-row items-center mr-5"
            onPress={() => openComments(item)}
            activeOpacity={0.7}
          >
            <Ionicons name="chatbubble-outline" size={20} color="#9ca3af" />
            <Text className="text-sm text-gray-400 ml-1.5">
              {formatCount(item.commentsCount)}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="mr-5"
            onPress={() => toggleBookmark(item.id)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
              size={22}
              color={item.isBookmarked ? "#194132" : "#9ca3af"}
            />
          </TouchableOpacity>

          <TouchableOpacity activeOpacity={0.7}>
            <Ionicons name="share-outline" size={22} color="#9ca3af" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderSearchResult = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity
      className="flex-row items-center px-4 py-3"
      activeOpacity={0.7}
    >
      {/* Avatar */}
      <View className="w-14 h-14 rounded-full bg-gradient-to-br from-primary-100 to-primary-200 items-center justify-center overflow-hidden border-2 border-primary-100">
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} className="w-full h-full" />
        ) : (
          <View className="w-full h-full bg-gray-100 items-center justify-center">
            <Ionicons name="person" size={28} color="#9ca3af" />
          </View>
        )}
      </View>

      {/* User Info */}
      <View className="flex-1 ml-4">
        <View className="flex-row items-center">
          <Text className="font-semibold text-gray-900 text-base">
            {item.name}
          </Text>
          {item.isVerified && (
            <View className="ml-1.5 w-4 h-4 rounded-full bg-blue-500 items-center justify-center">
              <Ionicons name="checkmark" size={10} color="white" />
            </View>
          )}
        </View>
        <Text className="text-sm text-gray-500 mt-0.5">
          {item.isFollowing ? "Following" : "Suggested for you"}
        </Text>
      </View>

      {/* Follow Button */}
      <TouchableOpacity
        className={`px-5 py-2 rounded-lg ${item.isFollowing ? "bg-gray-100 border border-gray-300" : "bg-primary-500"}`}
        onPress={() => handleFollowFromSearch(item.id)}
        activeOpacity={0.8}
      >
        <Text
          className={`text-sm font-semibold ${item.isFollowing ? "text-gray-800" : "text-white"}`}
        >
          {item.isFollowing ? "Following" : "Follow"}
        </Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  const renderComment = ({ item }: { item: PostComment }) => (
    <View className="flex-row px-4 py-3">
      <View className="w-10 h-10 rounded-full bg-gray-200 items-center justify-center overflow-hidden">
        {item.user.avatar ? (
          <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={18} color="#9ca3af" />
        )}
      </View>
      <View className="flex-1 ml-3">
        <View className="flex-row items-center mb-1">
          <Text className="font-semibold text-gray-800">{item.user.name}</Text>
          {item.user.isVerified && (
            <View className="ml-1 w-3.5 h-3.5 rounded-full bg-primary-500 items-center justify-center">
              <Ionicons name="checkmark" size={8} color="white" />
            </View>
          )}
        </View>
        <Text className="text-sm text-gray-700 leading-5">{item.content}</Text>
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

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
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
          <Text className="text-white text-sm font-medium flex-1">{toastMessage}</Text>
        </View>
      </Animated.View>

      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-2 bg-white border-b border-gray-100">
        <Image
          source={require("../../../assets/images/hain_logov2.png")}
          className="w-10 h-10"
          resizeMode="contain"
        />
        <View className="flex-row items-center">
          <TouchableOpacity
            className="p-2 mr-1"
            onPress={() => {
              setUnreadCount(0);
              navigation.navigate("Notifications" as never);
            }}
          >
            <View className="w-9 h-9 rounded-full border border-gray-200 items-center justify-center">
              <Ionicons name="notifications-outline" size={20} color="#374151" />
              {unreadCount > 0 && (
                <View className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-red-500 border border-white" />
              )}
            </View>
          </TouchableOpacity>
          <TouchableOpacity className="p-2">
            <View className="w-9 h-9 rounded-full border border-gray-200 items-center justify-center">
              <Ionicons name="mail-outline" size={20} color="#374151" />
            </View>
          </TouchableOpacity>
        </View>
      </View>

      {/* Search Bar - Opens Search Modal */}
      <TouchableOpacity
        className="px-4 py-2 bg-white"
        onPress={() => setShowSearchResults(true)}
        activeOpacity={0.9}
      >
        <View className="flex-row items-center bg-gray-100 rounded-xl px-4 py-3">
          <Ionicons name="search" size={20} color="#9ca3af" />
          <Text className="flex-1 ml-3 text-sm text-gray-400">
            Search accounts...
          </Text>
        </View>
      </TouchableOpacity>

      {/* Search Modal - Full Screen like IG/FB */}
      <Modal
        visible={showSearchResults}
        animationType="fade"
        statusBarTranslucent
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          {/* Search Header */}
          <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
            <TouchableOpacity
              onPress={() => {
                setShowSearchResults(false);
                setSearchQuery("");
                setSearchResults([]);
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
                autoFocus
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery("")}>
                  <Ionicons name="close-circle" size={20} color="#9ca3af" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Search Results */}
          <View className="flex-1">
            {isSearching ? (
              <View className="items-center justify-center py-12">
                <ActivityIndicator size="large" color="#194132" />
              </View>
            ) : searchResults.length > 0 ? (
              <FlatList
                data={searchResults}
                renderItem={renderSearchResult}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingVertical: 8 }}
                ItemSeparatorComponent={() => (
                  <View className="h-px bg-gray-50 mx-4" />
                )}
              />
            ) : searchQuery.length >= 2 ? (
              <View className="items-center justify-center py-16">
                <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                  <Ionicons name="person-outline" size={40} color="#d1d5db" />
                </View>
                <Text className="text-lg font-semibold text-gray-800">
                  No results found
                </Text>
                <Text className="text-sm text-gray-400 mt-1">
                  Try searching for a different name
                </Text>
              </View>
            ) : (
              <View className="items-center justify-center py-16">
                <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                  <Ionicons name="search" size={36} color="#d1d5db" />
                </View>
                <Text className="text-lg font-semibold text-gray-800">
                  Search for people
                </Text>
                <Text className="text-sm text-gray-400 mt-1">
                  Find friends and family to follow
                </Text>
              </View>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Feed */}
      <FlatList
        data={posts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={["#194132"]}
          />
        }
        ListHeaderComponent={
          followingUsers.length > 0 ? (
            <View className="bg-white mb-3 pt-3 pb-2">
              <FlatList
                data={followingUsers}
                renderItem={renderStoryUser}
                keyExtractor={(item) => item.id}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 8 }}
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          isLoading ? (
            <View className="items-center justify-center py-16">
              <ActivityIndicator size="large" color="#194132" />
            </View>
          ) : (
            <View className="items-center justify-center py-16 px-8">
              <Ionicons name="people-outline" size={64} color="#d1d5db" />
              <Text className="text-lg font-semibold text-gray-400 mt-4 text-center">
                No posts yet
              </Text>
              <Text className="text-sm text-gray-300 mt-2 text-center">
                Follow some users to see their posts in your feed
              </Text>
            </View>
          )
        }
        onEndReached={() => { if (hasMore && !isLoadingMore) loadMorePosts(); }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          isLoadingMore ? (
            <View className="py-6 items-center">
              <ActivityIndicator size="small" color="#194132" />
            </View>
          ) : !hasMore && posts.length > 0 ? (
            <View className="py-6 items-center">
              <Text className="text-xs text-gray-300">You&apos;re all caught up</Text>
            </View>
          ) : null
        }
        removeClippedSubviews={true}
        maxToRenderPerBatch={5}
        windowSize={5}
        initialNumToRender={5}
      />

      {/* Comments Modal */}
      <Modal visible={showComments} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
        >
          <View className="flex-1 bg-black/50 justify-end">
            <View
              className="bg-white rounded-t-3xl"
              style={{ maxHeight: "85%", minHeight: 300 }}
            >
              {/* Modal Header */}
              <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-100">
                <View>
                  <Text className="text-lg font-bold text-gray-800">
                    Comments
                  </Text>
                  {selectedPost && (
                    <Text className="text-xs text-gray-400">
                      {selectedPost.title} by {selectedPost.user.name}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => setShowComments(false)}
                  className="p-2"
                >
                  <Ionicons name="close" size={24} color="#374151" />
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
                      <View className="items-center justify-center py-8">
                        <Ionicons
                          name="chatbubble-outline"
                          size={48}
                          color="#d1d5db"
                        />
                        <Text className="text-gray-400 mt-2">
                          No comments yet
                        </Text>
                      </View>
                    }
                  />
                )}
              </View>

              {/* Comment Input */}
              <View
                className="flex-row items-center px-4 py-3 border-t border-gray-100 bg-white"
                style={{ paddingBottom: Platform.OS === "ios" ? 20 : 10 }}
              >
                <View className="w-9 h-9 rounded-full bg-gray-200 items-center justify-center">
                  <Ionicons name="person" size={18} color="#9ca3af" />
                </View>
                <TextInput
                  className="flex-1 mx-3 bg-gray-100 rounded-full px-4 py-2 text-sm"
                  placeholder="Type your comments here"
                  placeholderTextColor="#9ca3af"
                  value={newComment}
                  onChangeText={setNewComment}
                  multiline
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!newComment.trim() || submittingComment}
                  className="w-9 h-9 rounded-full bg-primary-500 items-center justify-center"
                  style={{ opacity: newComment.trim() ? 1 : 0.5 }}
                >
                  {submittingComment ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons name="send" size={16} color="white" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Create Post Modal */}
      <Modal visible={showCreatePost} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <TouchableOpacity
            className="flex-1 bg-black/50 justify-end"
            activeOpacity={1}
            onPress={closeCreatePost}
          >
            <TouchableOpacity activeOpacity={1} onPress={(e) => e.stopPropagation()}>
            <View className="bg-white rounded-t-3xl" style={{maxHeight: "93%"}}>
              {/* Modal Header */}
              <View className="flex-row items-center justify-between px-5 py-4 border-b border-gray-100">
                <TouchableOpacity onPress={closeCreatePost}>
                  <Text className="text-gray-400 text-sm">Cancel</Text>
                </TouchableOpacity>
                <Text className="text-base font-bold text-gray-900">Create Post</Text>
                <TouchableOpacity
                  onPress={handleCreatePost}
                  disabled={creatingPost}
                  style={{opacity: isPostEnabled ? 1 : 0.35}}
                >
                  {creatingPost ? (
                    <ActivityIndicator size="small" color="#194132" />
                  ) : (
                    <Text className="text-sm font-bold text-primary-800">Post</Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Tab Switcher */}
              <View className="flex-row bg-white border-b border-gray-100">
                <TouchableOpacity
                  className={`flex-1 flex-row items-center justify-center py-3 border-b-2 ${postMode === "simple" ? "border-primary-600" : "border-transparent"}`}
                  onPress={() => setPostMode("simple")}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color={postMode === "simple" ? "#16a34a" : "#9ca3af"} />
                  <Text className={`text-sm font-semibold ml-1.5 ${postMode === "simple" ? "text-primary-600" : "text-gray-400"}`}>
                    Post
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  className={`flex-1 flex-row items-center justify-center py-3 border-b-2 ${postMode === "recipe" ? "border-primary-600" : "border-transparent"}`}
                  onPress={() => setPostMode("recipe")}
                  activeOpacity={0.8}
                >
                  <Ionicons name="restaurant-outline" size={14} color={postMode === "recipe" ? "#16a34a" : "#9ca3af"} />
                  <Text className={`text-sm font-semibold ml-1.5 ${postMode === "recipe" ? "text-primary-600" : "text-gray-400"}`}>
                    Recipe Post
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{padding: 20, paddingBottom: 40}}
              >
                {postMode === "simple" ? (
                  <>
                    {/* Caption + inline visibility */}
                    <View className="mb-4">
                      <View className="flex-row items-center justify-between mb-2">
                        <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                          Caption
                        </Text>
                        <TouchableOpacity
                          onPress={() => setShowVisibilityPicker((v) => !v)}
                          className="flex-row items-center"
                          activeOpacity={0.7}
                        >
                          <Image
                            source={VISIBILITY_OPTIONS.find((o) => o.value === postVisibility)!.icon}
                            style={{ width: 12, height: 12, tintColor: "#9ca3af" }}
                            resizeMode="contain"
                          />
                          <Text className="text-xs text-gray-400 mx-1">
                            {VISIBILITY_OPTIONS.find((o) => o.value === postVisibility)!.label}
                          </Text>
                          <Ionicons
                            name={showVisibilityPicker ? "chevron-up" : "chevron-down"}
                            size={10}
                            color="#9ca3af"
                          />
                        </TouchableOpacity>
                      </View>

                      {/* Inline dropdown */}
                      {showVisibilityPicker && (
                        <View className="bg-white rounded-2xl border border-gray-100 mb-2 overflow-hidden">
                          {VISIBILITY_OPTIONS.map((opt, idx) => (
                            <TouchableOpacity
                              key={opt.value}
                              onPress={() => { setPostVisibility(opt.value); setShowVisibilityPicker(false); }}
                              className={`flex-row items-center px-4 py-3 ${idx < VISIBILITY_OPTIONS.length - 1 ? "border-b border-gray-50" : ""}`}
                              activeOpacity={0.7}
                            >
                              <Image
                                source={opt.icon}
                                style={{ width: 16, height: 16, tintColor: postVisibility === opt.value ? "#194132" : "#9ca3af" }}
                                resizeMode="contain"
                              />
                              <View className="flex-1 ml-3">
                                <Text className={`text-sm font-medium ${postVisibility === opt.value ? "text-primary-800" : "text-gray-600"}`}>
                                  {opt.label}
                                </Text>
                                <Text className="text-xs text-gray-400 mt-0.5">{opt.desc}</Text>
                              </View>
                              {postVisibility === opt.value && (
                                <Ionicons name="checkmark" size={16} color="#194132" />
                              )}
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}

                      <TextInput
                        className="bg-gray-50 rounded-2xl px-4 py-3.5 text-sm text-gray-700 border border-gray-100"
                        placeholder="What's on your mind? Share a food memory..."
                        placeholderTextColor="#d1d5db"
                        value={postCaption}
                        onChangeText={setPostCaption}
                        multiline
                        textAlignVertical="top"
                        style={{minHeight: 90}}
                      />
                    </View>

                    {/* Photo / Video */}
                    <View>
                      <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
                        Photo / Video
                      </Text>
                      <Text className="text-xs text-gray-300 mb-3">PNG, JPEG or MP4 · max 5 minutes</Text>
                      {postMedia ? (
                        <View className="rounded-2xl overflow-hidden">
                          {postMedia.type === "image" ? (
                            <Image source={{uri: postMedia.uri}} className="w-full h-52" resizeMode="cover" />
                          ) : (
                            <View className="w-full h-52 bg-gray-100 items-center justify-center">
                              <Ionicons name="videocam" size={40} color="#9ca3af" />
                              <Text className="text-xs text-gray-400 mt-2">Video selected</Text>
                            </View>
                          )}
                          <TouchableOpacity
                            onPress={() => setPostMedia(null)}
                            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 items-center justify-center"
                          >
                            <Ionicons name="close" size={16} color="white" />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={pickMedia}
                          className="border-2 border-dashed border-gray-200 rounded-2xl py-8 items-center justify-center bg-gray-50"
                          activeOpacity={0.7}
                        >
                          <Ionicons name="cloud-upload-outline" size={32} color="#9ca3af" />
                          <Text className="text-sm text-gray-400 mt-2 font-medium">Tap to upload media</Text>
                          <Text className="text-xs text-gray-300 mt-0.5">PNG, JPEG, or MP4</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    {/* Live ingredient tag chips */}
                    {postIngredients.some((i) => i.name.trim()) && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        className="mb-4"
                        contentContainerStyle={{paddingRight: 4}}
                      >
                        {postIngredients
                          .filter((i) => i.name.trim())
                          .map((i, index) => (
                            <View key={index} className="bg-primary-50 border border-primary-100 px-3 py-1 rounded-full mr-2">
                              <Text className="text-xs font-medium text-primary-700">{i.name.trim()}</Text>
                            </View>
                          ))}
                      </ScrollView>
                    )}

                    {/* Caption + inline visibility */}
                    <View className="mb-5">
                      <View className="flex-row items-center justify-between mb-2">
                        <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                          Caption
                        </Text>
                        <TouchableOpacity
                          onPress={() => setShowVisibilityPicker((v) => !v)}
                          className="flex-row items-center"
                          activeOpacity={0.7}
                        >
                          <Image
                            source={VISIBILITY_OPTIONS.find((o) => o.value === postVisibility)!.icon}
                            style={{ width: 12, height: 12, tintColor: "#9ca3af" }}
                            resizeMode="contain"
                          />
                          <Text className="text-xs text-gray-400 mx-1">
                            {VISIBILITY_OPTIONS.find((o) => o.value === postVisibility)!.label}
                          </Text>
                          <Ionicons
                            name={showVisibilityPicker ? "chevron-up" : "chevron-down"}
                            size={10}
                            color="#9ca3af"
                          />
                        </TouchableOpacity>
                      </View>

                      {/* Inline dropdown */}
                      {showVisibilityPicker && (
                        <View className="bg-white rounded-2xl border border-gray-100 mb-2 overflow-hidden">
                          {VISIBILITY_OPTIONS.map((opt, idx) => (
                            <TouchableOpacity
                              key={opt.value}
                              onPress={() => { setPostVisibility(opt.value); setShowVisibilityPicker(false); }}
                              className={`flex-row items-center px-4 py-3 ${idx < VISIBILITY_OPTIONS.length - 1 ? "border-b border-gray-50" : ""}`}
                              activeOpacity={0.7}
                            >
                              <Image
                                source={opt.icon}
                                style={{ width: 16, height: 16, tintColor: postVisibility === opt.value ? "#194132" : "#9ca3af" }}
                                resizeMode="contain"
                              />
                              <View className="flex-1 ml-3">
                                <Text className={`text-sm font-medium ${postVisibility === opt.value ? "text-primary-800" : "text-gray-600"}`}>
                                  {opt.label}
                                </Text>
                                <Text className="text-xs text-gray-400 mt-0.5">{opt.desc}</Text>
                              </View>
                              {postVisibility === opt.value && (
                                <Ionicons name="checkmark" size={16} color="#194132" />
                              )}
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}

                      <TextInput
                        className="bg-gray-50 rounded-2xl px-4 py-3.5 text-sm text-gray-700 border border-gray-100"
                        placeholder="Describe your recipe, what makes it special?"
                        placeholderTextColor="#d1d5db"
                        value={postCaption}
                        onChangeText={setPostCaption}
                        multiline
                        textAlignVertical="top"
                        style={{minHeight: 90}}
                      />
                    </View>

                    {/* Ingredients */}
                    <View className="mb-5">
                      <View className="flex-row items-center justify-between mb-3">
                        <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                          Ingredients
                        </Text>
                        <TouchableOpacity onPress={addIngredient} className="flex-row items-center">
                          <Ionicons name="add-circle-outline" size={18} color="#194132" />
                          <Text className="text-xs font-semibold text-primary-800 ml-1">Add</Text>
                        </TouchableOpacity>
                      </View>
                      {postIngredients.map((ingredient, index) => (
                        <View key={index}>
                          {index > 0 && <View className="h-px bg-gray-100 my-1" />}
                          <View className="flex-row items-center py-1.5">
                            <TextInput
                              className="flex-1 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-800 border border-gray-100 mr-2"
                              placeholder="Ingredient name"
                              placeholderTextColor="#d1d5db"
                              value={ingredient.name}
                              onChangeText={(val) => updateIngredient(index, "name", val)}
                            />
                            <TextInput
                              className="w-24 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-800 border border-gray-100 mr-2"
                              placeholder="Amount"
                              placeholderTextColor="#d1d5db"
                              value={ingredient.amount}
                              onChangeText={(val) => updateIngredient(index, "amount", val)}
                            />
                            <TouchableOpacity
                              onPress={() => removeIngredient(index)}
                              disabled={postIngredients.length === 1}
                            >
                              <Ionicons
                                name="remove-circle-outline"
                                size={22}
                                color={postIngredients.length === 1 ? "#e5e7eb" : "#ef4444"}
                              />
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}
                    </View>

                    {/* Instructions * */}
                    <View className="mb-5">
                      <View className="flex-row items-center justify-between mb-3">
                        <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                          Instructions
                        </Text>
                        <TouchableOpacity onPress={addInstruction} className="flex-row items-center">
                          <Ionicons name="add-circle-outline" size={18} color="#194132" />
                          <Text className="text-xs font-semibold text-primary-800 ml-1">Add Step</Text>
                        </TouchableOpacity>
                      </View>
                      {postInstructions.map((step, index) => (
                        <View key={index}>
                          {index > 0 && <View className="h-px bg-gray-100 my-1" />}
                          <View className="flex-row items-start py-1.5">
                            <Text className="text-sm font-bold text-gray-300 mr-3 mt-2.5 w-6 shrink-0">
                              {String(index + 1).padStart(2, "0")}
                            </Text>
                            <TextInput
                              className="flex-1 bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-800 border border-gray-100 mr-2"
                              placeholder={index === 0 ? "Start with the first thing you do..." : `What's next? Continue step ${String(index + 1).padStart(2, "0")}...`}
                              placeholderTextColor="#d1d5db"
                              value={step}
                              onChangeText={(val) => updateInstruction(index, val)}
                              multiline
                              textAlignVertical="top"
                            />
                            <TouchableOpacity
                              onPress={() => removeInstruction(index)}
                              disabled={postInstructions.length === 1}
                              className="mt-2.5"
                            >
                              <Ionicons
                                name="remove-circle-outline"
                                size={22}
                                color={postInstructions.length === 1 ? "#e5e7eb" : "#ef4444"}
                              />
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}
                    </View>

                    {/* Photo / Video * */}
                    <View>
                      <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
                        Photo / Video
                      </Text>
                      <Text className="text-xs text-gray-300 mb-3">PNG, JPEG or MP4 · max 5 minutes</Text>
                      {postMedia ? (
                        <View className="rounded-2xl overflow-hidden">
                          {postMedia.type === "image" ? (
                            <Image source={{uri: postMedia.uri}} className="w-full h-52" resizeMode="cover" />
                          ) : (
                            <View className="w-full h-52 bg-gray-100 items-center justify-center">
                              <Ionicons name="videocam" size={40} color="#9ca3af" />
                              <Text className="text-xs text-gray-400 mt-2">Video selected</Text>
                            </View>
                          )}
                          <TouchableOpacity
                            onPress={() => setPostMedia(null)}
                            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 items-center justify-center"
                          >
                            <Ionicons name="close" size={16} color="white" />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={pickMedia}
                          className="border-2 border-dashed border-gray-200 rounded-2xl py-8 items-center justify-center bg-gray-50"
                          activeOpacity={0.7}
                        >
                          <Ionicons name="cloud-upload-outline" size={32} color="#9ca3af" />
                          <Text className="text-sm text-gray-400 mt-2 font-medium">Tap to upload media</Text>
                          <Text className="text-xs text-gray-300 mt-0.5">PNG, JPEG, or MP4</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                )}
              </ScrollView>
            </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
      {/* Post Options Dropdown */}
      <Modal
        visible={!!activeDropdown}
        animationType="fade"
        transparent
        onRequestClose={() => setActiveDropdown(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setActiveDropdown(null)}
        >
          <View className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl pb-8">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-4" />
            {activeDropdown && (
              <Text className="text-xs text-gray-400 px-5 mb-2 uppercase tracking-widest">
                {activeDropdown.title}
              </Text>
            )}
            <TouchableOpacity
              className="flex-row items-center px-5 py-4 border-b border-gray-100"
              onPress={() => openReportModal("post")}
            >
              <View className="w-9 h-9 rounded-full bg-red-50 items-center justify-center mr-3">
                <Ionicons name="flag-outline" size={18} color="#ef4444" />
              </View>
              <View>
                <Text className="font-semibold text-gray-800">Report Post</Text>
                <Text className="text-xs text-gray-400 mt-0.5">
                  Report this post to our team
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              className="flex-row items-center px-5 py-4"
              onPress={() => openReportModal("user")}
            >
              <View className="w-9 h-9 rounded-full bg-orange-50 items-center justify-center mr-3">
                <Ionicons
                  name="person-remove-outline"
                  size={18}
                  color="#f97316"
                />
              </View>
              <View>
                <Text className="font-semibold text-gray-800">Report User</Text>
                <Text className="text-xs text-gray-400 mt-0.5">
                  Report {activeDropdown?.user.name} to our team
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              className="mx-5 mt-3 py-3 rounded-xl bg-gray-100 items-center"
              onPress={() => setActiveDropdown(null)}
            >
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Report Reason Modal */}
      <Modal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-white rounded-t-3xl pb-8">
            <View className="w-10 h-1 bg-gray-200 rounded-full self-center mt-3 mb-2" />
            <View className="flex-row items-center justify-between px-5 py-3 border-b border-gray-100">
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="arrow-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-bold text-gray-800">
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
            <TouchableOpacity
              className={`mx-5 mt-4 py-3.5 rounded-xl items-center ${
                selectedReason ? "bg-red-500" : "bg-gray-200"
              }`}
              onPress={submitReport}
              disabled={!selectedReason || submittingReport}
            >
              {submittingReport ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Text
                  className={`font-semibold ${selectedReason ? "text-white" : "text-gray-400"}`}
                >
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
};

export default FeedScreen;
