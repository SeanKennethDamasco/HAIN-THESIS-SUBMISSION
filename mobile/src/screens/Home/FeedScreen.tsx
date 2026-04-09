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
  OfficialRecipe,
  feedApi,
} from "../../api/feedApi";
import AsyncStorage from "@react-native-async-storage/async-storage";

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
    await fetchFeed(true);
  }, [fetchFeed]);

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
          onPress={() => setActiveDropdown(item)}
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

    // ── Shared: Media ─────────────────────────────────────────────────────
    const Media = item.image ? (
      <View className="px-5 mt-4">
        <Image
          source={{ uri: item.image }}
          style={{ width: "100%", height: 340, borderRadius: 20 }}
          resizeMode="cover"
        />
      </View>
    ) : item.video ? (
      <View className="px-5 mt-4">
        <View
          style={{ height: 340, borderRadius: 20, overflow: "hidden" }}
          className="bg-gray-100 items-center justify-center"
        >
          <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
            <Ionicons name="play" size={30} color="white" />
          </View>
          <Text className="text-sm text-gray-400 mt-2">Video post</Text>
        </View>
      </View>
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

        <TouchableOpacity activeOpacity={0.6}>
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

      {/* ── Create Post Shortcut ── */}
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
