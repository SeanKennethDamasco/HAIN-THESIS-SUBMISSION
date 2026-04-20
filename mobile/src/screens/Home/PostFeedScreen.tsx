import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  ScrollView,
  Keyboard,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { FeedPost, PostComment, feedApi } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";
import ShareBottomSheet from "../../components/ShareBottomSheet";
import MediaViewerModal from "../../components/MediaViewerModal";

type PostFeedRouteProp = RouteProp<FeedStackParamList, "PostFeed">;
type Nav = NativeStackNavigationProp<FeedStackParamList>;

const PostFeedScreen = () => {
  const route      = useRoute<PostFeedRouteProp>();
  const navigation = useNavigation<Nav>();
  const { postId } = route.params;

  const { user: currentUser } = useAuthStore();
  const { toggleLike, toggleBookmark, toggleFollow } = useFeedStore();

  const [focalPost, setFocalPost]     = useState<FeedPost | null>(null);
  const [relatedPosts, setRelatedPosts] = useState<FeedPost[]>([]);
  const [isLoading, setIsLoading]     = useState(true);

  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());

  // Comments modal
  const [showComments, setShowComments]           = useState(false);
  const [selectedPost, setSelectedPost]           = useState<FeedPost | null>(null);
  const [comments, setComments]                   = useState<PostComment[]>([]);
  const [newComment, setNewComment]               = useState("");
  const [loadingComments, setLoadingComments]     = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Share modal
  const [showShareModal, setShowShareModal] = useState(false);
  const [sharePost, setSharePost]           = useState<FeedPost | null>(null);

  // Media viewer
  const [showMediaViewer, setShowMediaViewer]   = useState(false);
  const [mediaViewerPost, setMediaViewerPost]   = useState<FeedPost | null>(null);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await feedApi.getRelatedPosts(postId);
      setFocalPost(result.focalPost);
      setRelatedPosts(result.relatedPosts);
    } catch {
      Alert.alert("Error", "Could not load post.");
      navigation.goBack();
    } finally {
      setIsLoading(false);
    }
  }, [postId, navigation]);

  useEffect(() => { loadData(); }, [loadData]);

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
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  };

  const isOwnPost = (uid: string) => currentUser?.user_id === uid;

  // ── Update local post lists ──────────────────────────────────────────────
  const updateLocalPost = (postId: string, updater: (p: FeedPost) => FeedPost) => {
    setFocalPost((prev) => prev?.id === postId ? updater(prev) : prev);
    setRelatedPosts((prev) => prev.map((p) => p.id === postId ? updater(p) : p));
  };

  // ── Comments ─────────────────────────────────────────────────────────────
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
    Keyboard.dismiss();
    setSubmittingComment(true);
    try {
      const comment = await feedApi.addComment(selectedPost.id, newComment.trim());
      setComments((prev) => [...prev, comment]);
      setNewComment("");
      updateLocalPost(selectedPost.id, (p) => ({ ...p, commentsCount: p.commentsCount + 1 }));
      useFeedStore.setState((state) => ({
        posts: state.posts.map((p) =>
          p.id === selectedPost.id ? { ...p, commentsCount: p.commentsCount + 1 } : p
        ),
      }));
    } catch {
      Alert.alert("Error", "Could not submit comment.");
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
      comment?.isLiked
        ? await feedApi.unlikeComment(selectedPost!.id, commentId)
        : await feedApi.likeComment(selectedPost!.id, commentId);
    } catch {
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? { ...c, isLiked: comment!.isLiked, likesCount: comment!.likesCount }
            : c
        )
      );
    }
  };

  // ── Media viewer handlers ─────────────────────────────────────────────────
  const openMediaViewer = (post: FeedPost) => {
    setMediaViewerPost({ ...post });
    setShowMediaViewer(true);
  };

  const handleMediaLike = () => {
    if (!mediaViewerPost) return;
    const wasLiked = mediaViewerPost.isLiked;
    const newCount = wasLiked ? mediaViewerPost.likesCount - 1 : mediaViewerPost.likesCount + 1;
    setMediaViewerPost((p) => p ? { ...p, isLiked: !wasLiked, likesCount: newCount } : p);
    updateLocalPost(mediaViewerPost.id, (p) => ({ ...p, isLiked: !wasLiked, likesCount: newCount }));
    toggleLike(mediaViewerPost.id);
  };

  const handleMediaBookmark = () => {
    if (!mediaViewerPost) return;
    const wasBookmarked = mediaViewerPost.isBookmarked;
    setMediaViewerPost((p) => p ? { ...p, isBookmarked: !wasBookmarked } : p);
    updateLocalPost(mediaViewerPost.id, (p) => ({ ...p, isBookmarked: !wasBookmarked }));
    toggleBookmark(mediaViewerPost.id);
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

  // ── Render comment row ────────────────────────────────────────────────────
  const renderComment = ({ item }: { item: PostComment }) => (
    <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {item.user.avatar
          ? <Image source={{ uri: item.user.avatar }} style={{ width: 40, height: 40 }} />
          : <Ionicons name="person" size={18} color="#9ca3af" />
        }
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
          <Text style={{ fontWeight: "600", color: "#1f2937", fontSize: 14 }}>{item.user.name}</Text>
          {item.user.isVerified && (
            <View style={{ marginLeft: 4, width: 14, height: 14, borderRadius: 7, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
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
          <TouchableOpacity style={{ marginLeft: 16 }}>
            <Text style={{ fontSize: 12, color: "#6b7280", fontWeight: "500" }}>Reply</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // ── Render post card ──────────────────────────────────────────────────────
  const renderPostCard = ({ item, index }: { item: FeedPost; index: number }) => {
    const isCaptionExpanded = expandedCaptions.has(item.id);
    const isRecipePost      = !!(
      (item.ingredients && item.ingredients.length > 0) ||
      (item.instructions && item.instructions.length > 0)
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
              {item.user.isPremium && (
                <View className="ml-1.5 px-1.5 py-0.5 rounded" style={{ backgroundColor: "#194132" }}>
                  <Text style={{ color: "white", fontSize: 9, fontWeight: "700" }}>PRO</Text>
                </View>
              )}
              {isFocal && (
                <View className="ml-2 px-2 py-0.5 rounded-full bg-primary-50">
                  <Text className="text-xs font-semibold text-primary-700">Selected</Text>
                </View>
              )}
            </View>
            <Text className="text-sm text-gray-400 mt-0.5">{formatTimeAgo(item.createdAt)}</Text>
          </View>
        </TouchableOpacity>

        {!isOwn && item.user.followStatus !== "accepted" && (
          <TouchableOpacity onPress={() => toggleFollow(item.user.id)} activeOpacity={0.6} className="mr-3">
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
          onPress={() => toggleLike(item.id)}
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
                className="px-5 mt-2 mb-2"
              >
                <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>{item.title}</Text>
              </TouchableOpacity>
            )}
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
            {/* Recipe media → RecipeDetail screen */}
            {item.image ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-4"
              >
                <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
              </TouchableOpacity>
            ) : item.video ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => navigation.navigate("RecipeDetail", { postId: item.id })}
                className="px-5 mt-4"
              >
                <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }} className="bg-gray-100 items-center justify-center">
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 mt-2">Tap to view recipe</Text>
                </View>
              </TouchableOpacity>
            ) : null}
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
                <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }} className="bg-gray-100 items-center justify-center">
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="play" size={30} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 mt-2">Tap to play</Text>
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
      <SafeAreaView className="flex-1 bg-white items-center justify-center" edges={["top"]}>
        <ActivityIndicator size="large" color="#194132" />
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

      <FlatList
        data={allPosts}
        renderItem={renderPostCard}
        keyExtractor={(item, i) => `${item.id}-${i}`}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={<ListFooter />}
        removeClippedSubviews={true}
        maxToRenderPerBatch={5}
        windowSize={5}
        initialNumToRender={3}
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

              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
                <TouchableOpacity onPress={() => setShowComments(false)} style={{ padding: 4, marginLeft: -4, marginRight: 12 }}>
                  <Ionicons name="arrow-back" size={22} color="#374151" />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>Comments</Text>
                  {selectedPost && (
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }} numberOfLines={1}>
                      {selectedPost.title ? `${selectedPost.title} · ` : ""}{selectedPost.user.name}
                    </Text>
                  )}
                </View>
                {selectedPost && (
                  <Text style={{ fontSize: 14, color: "#9ca3af" }}>{selectedPost.commentsCount}</Text>
                )}
              </View>

              {loadingComments ? (
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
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
                    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 80 }}>
                      <Ionicons name="chatbubble-outline" size={52} color="#e5e7eb" />
                      <Text style={{ color: "#9ca3af", marginTop: 12, fontWeight: "500", fontSize: 16 }}>No comments yet</Text>
                      <Text style={{ color: "#d1d5db", fontSize: 14, marginTop: 4 }}>Be the first to comment</Text>
                    </View>
                  }
                />
              )}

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
                  {currentUser?.profile_image_url
                    ? <Image source={{ uri: currentUser.profile_image_url }} style={{ width: 36, height: 36 }} />
                    : <Ionicons name="person" size={18} color="#9ca3af" />
                  }
                </View>
                <TextInput
                  style={{ flex: 1, backgroundColor: "#f3f4f6", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, color: "#111827" }}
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
                    backgroundColor: newComment.trim() ? "#194132" : "#e5e7eb",
                    alignItems: "center", justifyContent: "center", marginLeft: 12,
                  }}
                >
                  {submittingComment
                    ? <ActivityIndicator size="small" color="white" />
                    : <Ionicons name="send" size={15} color={newComment.trim() ? "white" : "#9ca3af"} />
                  }
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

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
