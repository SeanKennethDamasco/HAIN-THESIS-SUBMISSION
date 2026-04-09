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
  feedApi,
} from "../../api/feedApi";
import AsyncStorage from "@react-native-async-storage/async-storage";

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
  const [searchData, setSearchData] = useState<SearchResults | null>(null);
  const [isSearching, setIsSearching] = useState(false);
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
    await Promise.all([
      fetchFeed(),
      fetchSuggestedUsers(),
      fetchFollowingUsers(),
    ]);
  }, [fetchFeed, fetchSuggestedUsers, fetchFollowingUsers]);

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
    await Promise.all([fetchFeed(true), fetchFollowingUsers()]);
  }, [fetchFeed, fetchFollowingUsers]);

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

  // Search with debounce
  const handleSearch = useCallback((query: string) => {
    setSearchQuery(query);

    if (searchTimeout.current) {
      clearTimeout(searchTimeout.current);
    }

    if (query.trim().length < 2) {
      setSearchData(null);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);

    searchTimeout.current = setTimeout(async () => {
      try {
        const results = await feedApi.search(query);
        setSearchData(results);
        saveRecentSearch(query);
      } catch (error) {
        console.error("Search error:", error);
        setSearchData(null);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, []);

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

  // ─── Render: Story chip ──────────────────────────────────────────────────
  const renderStoryUser = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity className="items-center mx-3" activeOpacity={0.7}>
      <View
        className="w-14 h-14 rounded-full bg-gray-100 items-center justify-center overflow-hidden"
        style={{ borderWidth: 2, borderColor: "#194132" }}
      >
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={24} color="#9ca3af" />
        )}
      </View>
      <Text
        className="text-[11px] text-gray-500 mt-1.5 text-center"
        numberOfLines={1}
        style={{ maxWidth: 56 }}
      >
        {item.name?.split(" ")[0]}
      </Text>
    </TouchableOpacity>
  );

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
      <View className="flex-row items-center px-4 pt-5 pb-3">
        <TouchableOpacity
          className="flex-row items-center flex-1"
          activeOpacity={0.7}
          onPress={() => {
            if (isOwnPost(item.user.id)) {
              // Own profile → switch to ProfileTab
              (navigation as any).navigate("ProfileTab");
            } else {
              navigation.navigate("UserProfile", { userId: item.user.id });
            }
          }}
        >
          <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
            {item.user.avatar ? (
              <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
            ) : (
              <Ionicons name="person" size={20} color="#9ca3af" />
            )}
          </View>

          <View className="ml-3 justify-center flex-1">
            <View className="flex-row items-center">
              <Text className="text-sm font-semibold text-primary-800">
                {item.user.name}
              </Text>
            </View>
          <View className="flex-row items-center mt-0.5">
            <Text className="text-xs text-gray-400">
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
                  style={{ width: 11, height: 11, tintColor: "#9ca3af" }}
                  resizeMode="contain"
                />
                <Text className="text-xs text-gray-400 ml-1 capitalize">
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
              className={`text-xs font-semibold ${item.user.followStatus === "pending" ? "text-gray-400" : "text-primary-700"}`}
            >
              {item.user.followStatus === "pending" ? "Requested" : "Follow"}
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          onPress={() => setActiveDropdown(item)}
          activeOpacity={0.6}
          className="p-1"
        >
          <Ionicons name="ellipsis-horizontal" size={18} color="#9ca3af" />
        </TouchableOpacity>
      </View>
    );

    // ── Shared: Caption with "See More" ──────────────────────────────────
    const Caption = !!item.description ? (
      <View className="px-4 mt-2">
        <Text
          className="text-sm text-gray-900 leading-[22px]"
          numberOfLines={isCaptionExpanded ? undefined : 3}
        >
          {item.description}
        </Text>
        {!isCaptionExpanded && (item.description.length > 120) && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-xs font-semibold text-primary-700 mt-1">
              See more
            </Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-xs font-semibold text-gray-400 mt-1">
              See less
            </Text>
          </TouchableOpacity>
        )}
      </View>
    ) : null;

    // ── Shared: Media ─────────────────────────────────────────────────────
    const Media = item.image ? (
      <View className="px-4 mt-3">
        <Image
          source={{ uri: item.image }}
          style={{ width: "100%", height: 320, borderRadius: 20 }}
          resizeMode="cover"
        />
      </View>
    ) : item.video ? (
      <View className="px-4 mt-3">
        <View
          style={{ height: 320, borderRadius: 20, overflow: "hidden" }}
          className="bg-gray-100 items-center justify-center"
        >
          <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
            <Ionicons name="play" size={28} color="white" />
          </View>
          <Text className="text-xs text-gray-400 mt-2">Video post</Text>
        </View>
      </View>
    ) : null;

    // ── Shared: Engagement Bar ────────────────────────────────────────────
    const EngagementBar = (
      <View className="flex-row items-center px-4 pt-3 pb-5">
        <TouchableOpacity
          className="flex-row items-center mr-6"
          onPress={() => toggleLike(item.id)}
          activeOpacity={0.6}
        >
          <Ionicons
            name={item.isLiked ? "heart" : "heart-outline"}
            size={22}
            color={item.isLiked ? "#ef4444" : "#9ca3af"}
          />
          <Text className={`text-sm ml-1.5 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          className="flex-row items-center mr-6"
          onPress={() => openComments(item)}
          activeOpacity={0.6}
        >
          <Ionicons name="chatbubble-outline" size={20} color="#9ca3af" />
          <Text className="text-sm text-gray-400 ml-1.5">
            {formatCount(item.commentsCount)}
          </Text>
        </TouchableOpacity>

        <View className="flex-1" />

        <TouchableOpacity
          className="mr-5"
          onPress={() => toggleBookmark(item.id)}
          activeOpacity={0.6}
        >
          <Ionicons
            name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
            size={22}
            color={item.isBookmarked ? "#194132" : "#9ca3af"}
          />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.6}>
          <Ionicons name="share-outline" size={22} color="#9ca3af" />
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
              <View className="px-4 mt-1 mb-2">
                <Text className="text-xl font-bold text-gray-900" numberOfLines={2}>
                  {item.title}
                </Text>
              </View>
            )}

            {/* 2. Ingredient tag chips */}
            {item.tags && item.tags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 4 }}
              >
                {item.tags.map((tag, index) => (
                  <View key={index} className="bg-primary-50 px-3 py-1 rounded-full mr-2">
                    <Text className="text-xs font-medium text-primary-700">{tag}</Text>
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
                className="flex-row items-center px-4 pt-3 pb-1"
              >
                <Ionicons name="restaurant-outline" size={13} color="#194132" />
                <Text className="text-xs font-semibold text-primary-700 ml-1.5">
                  View recipe
                </Text>
                <Ionicons name="chevron-down" size={12} color="#194132" style={{ marginLeft: 3 }} />
              </TouchableOpacity>
            )}

            {/* 6. Expanded recipe sections */}
            {isRecipeExpanded && (
              <View className="px-5 pt-4">

                {/* Ingredients */}
                {hasIngredients && (
                  <View>
                    <TouchableOpacity
                      className="flex-row items-center justify-between py-3 border-b border-gray-100"
                      onPress={() => toggleIngredients(item.id)}
                      activeOpacity={0.6}
                    >
                      <Text className="text-sm font-semibold text-gray-800">
                        Ingredients{" "}
                        <Text className="font-normal text-gray-400">
                          ({item.ingredients!.length})
                        </Text>
                      </Text>
                      <Ionicons
                        name={isIngredientsExpanded ? "chevron-up" : "chevron-down"}
                        size={14}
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
                            className="flex-row items-center py-3 border-b border-gray-100"
                          >
                            <View className="w-1.5 h-1.5 rounded-full bg-gray-300 mr-4 shrink-0" />
                            <Text className="text-sm text-gray-900 flex-1">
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
                      className="flex-row items-center justify-between py-3 border-b border-gray-100"
                      onPress={() => toggleInstructions(item.id)}
                      activeOpacity={0.6}
                    >
                      <Text className="text-sm font-semibold text-gray-800">Steps</Text>
                      <Ionicons
                        name={isInstructionsExpanded ? "chevron-up" : "chevron-down"}
                        size={14}
                        color="#9ca3af"
                      />
                    </TouchableOpacity>

                    {isInstructionsExpanded &&
                      item.instructions!.map((step, index) => (
                        <View
                          key={index}
                          className="flex-row items-start py-3 border-b border-gray-100"
                        >
                          {/* HAIN green step number */}
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "700",
                              color: "#194132",
                              minWidth: 28,
                              marginRight: 12,
                              marginTop: 2,
                            }}
                          >
                            {String(index + 1).padStart(2, "0")}
                          </Text>
                          <Text className="text-sm text-gray-900 flex-1 leading-[22px]">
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
                  className="flex-row items-center py-3"
                >
                  <Ionicons name="chevron-up" size={13} color="#9ca3af" />
                  <Text className="text-xs text-gray-400 ml-1.5">Hide recipe</Text>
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
        <View className="h-3 bg-gray-50" />
      </View>
    );
  };

  // ─── Render: Search result row ───────────────────────────────────────────
  const renderSearchResult = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity
      className="flex-row items-center px-4 py-3"
      activeOpacity={0.7}
    >
      <View className="w-14 h-14 rounded-full bg-gray-100 items-center justify-center overflow-hidden border-2 border-gray-100">
        {item.avatar ? (
          <Image source={{ uri: item.avatar }} className="w-full h-full" />
        ) : (
          <Ionicons name="person" size={28} color="#9ca3af" />
        )}
      </View>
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
        <Text className="text-sm text-gray-400 mt-0.5">
          {item.isFollowing ? "Following" : "Suggested for you"}
        </Text>
      </View>
      <TouchableOpacity
        className={`px-4 py-2 rounded-xl ${item.isFollowing ? "bg-gray-100" : "bg-primary-600"}`}
        onPress={() => handleFollowFromSearch(item.id)}
        activeOpacity={0.8}
      >
        <Text
          className={`text-sm font-semibold ${item.isFollowing ? "text-gray-600" : "text-white"}`}
        >
          {item.isFollowing ? "Following" : "Follow"}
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

      {/* ── Header ── */}
      <View className="flex-row items-center justify-between px-5 py-4">
        <Image
          source={require("../../../assets/images/hain_logov2.png")}
          style={{ width: 36, height: 36 }}
          resizeMode="contain"
        />
        <View className="flex-row items-center gap-3">
          <TouchableOpacity
            onPress={() => {
              setUnreadCount(0);
              navigation.navigate("Notifications" as never);
            }}
            activeOpacity={0.6}
          >
            <Ionicons name="notifications-outline" size={22} color="#374151" />
            {unreadCount > 0 && (
              <View className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-red-500" />
            )}
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.6}>
            <Ionicons name="mail-outline" size={22} color="#374151" />
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Search Bar ── */}
      <TouchableOpacity
        className="px-5 pb-4"
        onPress={() => setShowSearchResults(true)}
        activeOpacity={0.7}
      >
        <View className="flex-row items-center bg-gray-100 rounded-2xl px-4 py-3">
          <Ionicons name="search-outline" size={16} color="#9ca3af" />
          <Text className="flex-1 ml-2.5 text-sm text-gray-400">
            Search people and recipes...
          </Text>
        </View>
      </TouchableOpacity>

      <View className="h-px bg-gray-100" />

      {/* ── Search Full-Screen Modal ── */}
      <Modal
        visible={showSearchResults}
        animationType="fade"
        statusBarTranslucent
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          <View className="flex-row items-center px-4 py-3 border-b border-gray-100">
            <TouchableOpacity
              onPress={() => {
                setShowSearchResults(false);
                setSearchQuery("");
                setSearchData(null);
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
                <TouchableOpacity onPress={() => { setSearchQuery(""); setSearchData(null); }}>
                  <Ionicons name="close-circle" size={20} color="#9ca3af" />
                </TouchableOpacity>
              )}
            </View>
          </View>
          <View className="flex-1">
            {isSearching ? (
              <View className="items-center justify-center py-12">
                <ActivityIndicator size="large" color="#194132" />
              </View>
            ) : searchData && (searchData.users.length > 0 || searchData.posts.length > 0) ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingVertical: 8 }}>
                {/* People section */}
                {searchData.users.length > 0 && (
                  <>
                    <Text className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                      People
                    </Text>
                    {searchData.users.map((item) => (
                      <React.Fragment key={item.id}>
                        {renderSearchResult({ item })}
                        <View className="h-px bg-gray-50 mx-4" />
                      </React.Fragment>
                    ))}
                  </>
                )}
                {/* Posts section */}
                {searchData.posts.length > 0 && (
                  <>
                    <Text className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider mt-2">
                      Posts
                    </Text>
                    {searchData.posts.map((item) => (
                      <TouchableOpacity
                        key={item.id}
                        className="flex-row items-center px-4 py-3"
                        activeOpacity={0.7}
                        onPress={() => {
                          setShowSearchResults(false);
                          setSearchData(null);
                          setSearchQuery("");
                        }}
                      >
                        <View className="w-14 h-14 rounded-xl bg-gray-100 items-center justify-center overflow-hidden">
                          {item.image ? (
                            <Image source={{ uri: item.image }} className="w-full h-full" resizeMode="cover" />
                          ) : (
                            <Ionicons name="image-outline" size={28} color="#9ca3af" />
                          )}
                        </View>
                        <View className="flex-1 ml-4">
                          <Text className="font-semibold text-gray-900 text-base" numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text className="text-sm text-gray-400 mt-0.5" numberOfLines={1}>
                            {item.user.name}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </>
                )}
              </ScrollView>
            ) : searchQuery.length >= 2 ? (
              <View className="items-center justify-center py-16">
                <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                  <Ionicons name="search-outline" size={40} color="#d1d5db" />
                </View>
                <Text className="text-lg font-semibold text-gray-800">
                  No results found
                </Text>
                <Text className="text-sm text-gray-400 mt-1">
                  Try a different search term
                </Text>
              </View>
            ) : (
              <View className="px-4 pt-4">
                {recentSearches.length > 0 ? (
                  <>
                    <View className="flex-row justify-between items-center mb-2">
                      <Text className="text-sm font-semibold text-gray-700">Recent</Text>
                    </View>
                    {recentSearches.map((s) => (
                      <TouchableOpacity
                        key={s}
                        className="flex-row items-center py-3"
                        activeOpacity={0.7}
                        onPress={() => handleSearch(s)}
                      >
                        <Ionicons name="time-outline" size={18} color="#9ca3af" />
                        <Text className="flex-1 ml-3 text-sm text-gray-700">{s}</Text>
                        <TouchableOpacity onPress={() => removeRecentSearch(s)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <Ionicons name="close" size={16} color="#9ca3af" />
                        </TouchableOpacity>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : (
                  <View className="items-center justify-center py-12">
                    <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-4">
                      <Ionicons name="search" size={36} color="#d1d5db" />
                    </View>
                    <Text className="text-lg font-semibold text-gray-800">
                      Search Hain
                    </Text>
                    <Text className="text-sm text-gray-400 mt-1">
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
        data={posts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={["#194132"]}
            tintColor="#194132"
          />
        }
        ListHeaderComponent={
          followingUsers.length > 0 ? (
            <View>
              <FlatList
                data={followingUsers}
                renderItem={renderStoryUser}
                keyExtractor={(item) => item.id}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16 }}
              />
              <View className="h-px bg-gray-100" />
            </View>
          ) : null
        }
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
            <TouchableOpacity
              className="flex-row items-center px-5 py-4 border-b border-gray-50"
              onPress={() => openReportModal("post")}
            >
              <View className="w-10 h-10 rounded-2xl bg-red-50 items-center justify-center mr-3">
                <Ionicons name="flag-outline" size={20} color="#ef4444" />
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
              <View className="w-10 h-10 rounded-2xl bg-orange-50 items-center justify-center mr-3">
                <Ionicons name="person-remove-outline" size={20} color="#f97316" />
              </View>
              <View>
                <Text className="font-semibold text-gray-800">Report User</Text>
                <Text className="text-xs text-gray-400 mt-0.5">
                  Report {activeDropdown?.user.name} to our team
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              className="mx-5 mt-4 py-3.5 rounded-2xl bg-gray-100 items-center"
              onPress={() => setActiveDropdown(null)}
            >
              <Text className="font-semibold text-gray-600">Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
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
            <TouchableOpacity
              className={`mx-5 mt-4 py-3.5 rounded-2xl items-center ${
                selectedReason ? "bg-red-500" : "bg-gray-100"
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
