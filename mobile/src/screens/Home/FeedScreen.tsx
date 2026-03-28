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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFeedStore } from "../../store/feedStore";
import { useAuthStore } from "../../store/authStore";
import { useFabStore } from "../../store/fabStore";
import { FeedPost, FeedUser, PostComment, feedApi } from "../../api/feedApi";
import { uploadApi } from "../../api/uploadApi";

const FeedScreen = () => {
  const {
    posts,
    suggestedUsers,
    followingUsers,
    isLoading,
    isRefreshing,
    fetchFeed,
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

  // Create post modal state
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [postTitle, setPostTitle] = useState("");
  const [postDescription, setPostDescription] = useState("");
  const [postTags, setPostTags] = useState("");
  const [postImage, setPostImage] = useState<string | null>(null);
  const [creatingPost, setCreatingPost] = useState(false);

  // Expanded description state
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());

  const searchTimeout = useRef<NodeJS.Timeout | null>(null);
  const isFirstRender = useRef(true);

  const loadData = useCallback(async () => {
    await Promise.all([fetchFeed(), fetchSuggestedUsers(), fetchFollowingUsers()]);
  }, [fetchFeed, fetchSuggestedUsers, fetchFollowingUsers]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
        setSearchResults(results);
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
    } catch (error) {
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

  // Image picker
  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Permission needed",
        "Please allow access to your photo library.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setPostImage(result.assets[0].uri);
    }
  };

  // Create post
  const handleCreatePost = async () => {
    if (!postTitle.trim() || creatingPost) return;

    setCreatingPost(true);
    try {
      let imageUrl: string | undefined;

      // Upload image to Cloudinary if selected
      if (postImage) {
        try {
          const uploadResult = await uploadApi.uploadImage(postImage);
          imageUrl = uploadResult.url;
        } catch (uploadError) {
          console.error("Image upload error:", uploadError);
          Alert.alert("Upload Error", "Failed to upload image. Please try again.");
          setCreatingPost(false);
          return;
        }
      }

      const tags = postTags
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t);
      await feedApi.createPost({
        title: postTitle.trim(),
        description: postDescription.trim(),
        image: imageUrl,
        tags,
      });
      setShowCreatePost(false);
      setPostTitle("");
      setPostDescription("");
      setPostTags("");
      setPostImage(null);
      await fetchFeed(true);
    } catch (error) {
      console.error("Error creating post:", error);
      Alert.alert("Error", "Failed to create post. Please try again.");
    } finally {
      setCreatingPost(false);
    }
  };

  const closeCreatePost = () => {
    setShowCreatePost(false);
    setPostTitle("");
    setPostDescription("");
    setPostTags("");
    setPostImage(null);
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

  // Check if post belongs to current user
  const isOwnPost = (userId: string): boolean => {
    return currentUser?.user_id === userId;
  };

  const renderStoryUser = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity className="items-center mx-2" activeOpacity={0.7}>
      <View className="w-16 h-16 rounded-full border-2 border-primary-500 p-0.5">
        <View className="w-full h-full rounded-full bg-gray-200 items-center justify-center overflow-hidden">
          {item.avatar ? (
            <Image source={{ uri: item.avatar }} className="w-full h-full" />
          ) : (
            <Ionicons name="person" size={28} color="#9ca3af" />
          )}
        </View>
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
    const shouldTruncate = item.description && item.description.length > 100;
    const isOwn = isOwnPost(item.user.id);

    return (
      <View className="bg-white mb-3 mx-4 rounded-2xl shadow-sm border border-gray-100">
        {/* User Header */}
        <View className="flex-row items-center p-3">
          <TouchableOpacity className="w-10 h-10 rounded-full bg-gray-200 items-center justify-center overflow-hidden">
            {item.user.avatar ? (
              <Image
                source={{ uri: item.user.avatar }}
                className="w-full h-full"
              />
            ) : (
              <Ionicons name="person" size={20} color="#9ca3af" />
            )}
          </TouchableOpacity>
          <View className="flex-1 ml-3">
            <View className="flex-row items-center">
              <Text className="font-semibold text-gray-800">
                {item.user.name}
              </Text>
              {item.user.isVerified && (
                <View className="ml-1 w-4 h-4 rounded-full bg-primary-500 items-center justify-center">
                  <Ionicons name="checkmark" size={10} color="white" />
                </View>
              )}
            </View>
            <View className="flex-row items-center">
              <Text className="text-xs text-gray-400">
                {formatTimeAgo(item.createdAt)}
              </Text>
              {!isOwn && (
                <>
                  <Text className="text-xs text-gray-400 mx-1">·</Text>
                  <TouchableOpacity onPress={() => toggleFollow(item.user.id)}>
                    <Text
                      className={`text-xs font-medium ${item.user.isFollowing ? "text-primary-600" : "text-primary-500"}`}
                    >
                      {item.user.isFollowing ? "Following" : "Follow"}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
          <TouchableOpacity className="p-2">
            <Ionicons name="ellipsis-horizontal" size={20} color="#9ca3af" />
          </TouchableOpacity>
        </View>

        {/* Tags */}
        {item.tags && item.tags.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="px-3 mb-2"
          >
            {item.tags.map((tag, index) => (
              <View
                key={index}
                className="bg-primary-50 px-3 py-1 rounded-full mr-2"
              >
                <Text className="text-xs text-primary-700">{tag}</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {/* Title & Description */}
        <View className="px-3 mb-2">
          <Text className="text-lg font-bold text-gray-800 mb-1">
            {item.title}
          </Text>
          {item.description && (
            <TouchableOpacity
              onPress={() => shouldTruncate && toggleExpanded(item.id)}
              activeOpacity={0.8}
            >
              <Text className="text-sm text-gray-600 leading-5">
                {isExpanded || !shouldTruncate
                  ? item.description
                  : `${item.description.slice(0, 100)}...`}
                {shouldTruncate && !isExpanded && (
                  <Text className="text-primary-500 font-medium">See more</Text>
                )}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Image */}
        {item.image && (
          <Image
            source={{ uri: item.image }}
            className="w-full h-64"
            resizeMode="cover"
          />
        )}

        {/* Actions */}
        <View className="flex-row items-center justify-between px-3 py-3">
          <View className="flex-row items-center">
            <TouchableOpacity
              className="flex-row items-center mr-4"
              onPress={() => toggleLike(item.id)}
              activeOpacity={0.7}
            >
              <Ionicons
                name={item.isLiked ? "heart" : "heart-outline"}
                size={22}
                color={item.isLiked ? "#ef4444" : "#6b7280"}
              />
              <Text className="text-sm text-gray-500 ml-1">
                {formatCount(item.likesCount)}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-row items-center mr-4"
              onPress={() => openComments(item)}
              activeOpacity={0.7}
            >
              <Ionicons name="chatbubble-outline" size={20} color="#6b7280" />
              <Text className="text-sm text-gray-500 ml-1">
                {formatCount(item.commentsCount)}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity activeOpacity={0.7}>
              <Ionicons name="share-outline" size={22} color="#6b7280" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => toggleBookmark(item.id)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
              size={22}
              color={item.isBookmarked ? "#194132" : "#6b7280"}
            />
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
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-2 bg-white border-b border-gray-100">
        <Image
          source={require("../../../assets/images/hain_logov2.png")}
          className="w-10 h-10"
          resizeMode="contain"
        />
        <View className="flex-row items-center">
          <TouchableOpacity className="p-2 mr-1">
            <View className="w-9 h-9 rounded-full border border-gray-200 items-center justify-center">
              <Ionicons
                name="notifications-outline"
                size={20}
                color="#374151"
              />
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
            <View className="bg-white rounded-t-3xl" style={{ maxHeight: '85%', minHeight: 300 }}>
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
                        <Text className="text-gray-400 mt-2">No comments yet</Text>
                      </View>
                    }
                  />
                )}
              </View>

              {/* Comment Input */}
              <View className="flex-row items-center px-4 py-3 border-t border-gray-100 bg-white" style={{ paddingBottom: Platform.OS === 'ios' ? 20 : 10 }}>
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
          <View className="flex-1 bg-black/50 justify-end">
            <View className="bg-white rounded-t-3xl" style={{ maxHeight: '90%' }}>
              {/* Modal Header */}
              <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-100">
                <TouchableOpacity onPress={closeCreatePost}>
                  <Text className="text-gray-500">Cancel</Text>
                </TouchableOpacity>
                <Text className="text-lg font-bold text-gray-800">
                  Create Post
                </Text>
                <TouchableOpacity
                  onPress={handleCreatePost}
                  disabled={!postTitle.trim() || creatingPost}
                >
                  {creatingPost ? (
                    <ActivityIndicator size="small" color="#194132" />
                  ) : (
                    <Text
                      className={`font-semibold ${postTitle.trim() ? "text-primary-500" : "text-gray-300"}`}
                    >
                      Post
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              <ScrollView
                className="px-4 py-4"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 20 }}
              >
                <TextInput
                  className="text-lg font-semibold text-gray-800 mb-3"
                  placeholder="Title (e.g., Pork Adobo)"
                  placeholderTextColor="#9ca3af"
                  value={postTitle}
                  onChangeText={setPostTitle}
                />
                <TextInput
                  className="text-sm text-gray-600 mb-4 min-h-[100px]"
                  placeholder="Share your recipe story, tips, or experience..."
                  placeholderTextColor="#9ca3af"
                  value={postDescription}
                  onChangeText={setPostDescription}
                  multiline
                  textAlignVertical="top"
                />
                <View className="mb-4">
                  <Text className="text-sm text-gray-500 mb-2">
                    Tags (comma separated)
                  </Text>
                  <TextInput
                    className="bg-gray-100 rounded-xl px-4 py-3 text-sm"
                    placeholder="Pork, Bay Leaves, Soy Sauce"
                    placeholderTextColor="#9ca3af"
                    value={postTags}
                    onChangeText={setPostTags}
                  />
                </View>

                {/* Image Section */}
                <TouchableOpacity onPress={pickImage} className="mb-6">
                  {postImage ? (
                    <View className="relative">
                      <Image
                        source={{ uri: postImage }}
                        className="w-full h-48 rounded-xl"
                        resizeMode="cover"
                      />
                      <TouchableOpacity
                        onPress={() => setPostImage(null)}
                        className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/50 items-center justify-center"
                      >
                        <Ionicons name="close" size={18} color="white" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View className="flex-row items-center justify-center bg-gray-100 rounded-xl py-4">
                      <Ionicons name="image-outline" size={24} color="#6b7280" />
                      <Text className="text-gray-500 ml-2">Add Photo</Text>
                    </View>
                  )}
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

export default FeedScreen;
