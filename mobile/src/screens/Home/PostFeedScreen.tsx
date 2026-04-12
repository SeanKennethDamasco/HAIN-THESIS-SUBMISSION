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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { FeedPost, feedApi } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useFeedStore } from "../../store/feedStore";

type PostFeedRouteProp = RouteProp<FeedStackParamList, "PostFeed">;
type Nav = NativeStackNavigationProp<FeedStackParamList>;

const PostFeedScreen = () => {
  const route = useRoute<PostFeedRouteProp>();
  const navigation = useNavigation<Nav>();
  const { postId } = route.params;

  const { user: currentUser } = useAuthStore();
  const { toggleLike, toggleBookmark, toggleFollow } = useFeedStore();

  const [focalPost, setFocalPost] = useState<FeedPost | null>(null);
  const [relatedPosts, setRelatedPosts] = useState<FeedPost[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());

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

  const renderPostCard = ({ item, index }: { item: FeedPost; index: number }) => {
    const isCaptionExpanded    = expandedCaptions.has(item.id);
    const isRecipePost         = !!(
      (item.ingredients && item.ingredients.length > 0) ||
      (item.instructions && item.instructions.length > 0)
    );
    const isOwn                = isOwnPost(item.user.id);
    const isFocal              = index === 0;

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

    const Media = item.image ? (
      <View className="px-5 mt-4">
        <Image source={{ uri: item.image }} style={{ width: "100%", height: 340, borderRadius: 20 }} resizeMode="cover" />
      </View>
    ) : null;

    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <TouchableOpacity className="flex-row items-center mr-7" onPress={() => toggleLike(item.id)} activeOpacity={0.6}>
          <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={24} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity className="flex-row items-center mr-7" activeOpacity={0.6}>
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </TouchableOpacity>
        <View className="flex-1" />
        <TouchableOpacity className="mr-6" onPress={() => toggleBookmark(item.id)} activeOpacity={0.6}>
          <Ionicons name={item.isBookmarked ? "bookmark" : "bookmark-outline"} size={24} color={item.isBookmarked ? "#194132" : "#9ca3af"} />
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.6}>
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
          <>
            {/* Title — tappable → RecipeDetailScreen */}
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
            {/* Media — tappable → RecipeDetailScreen */}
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
          <>
            {Caption}
            {Media}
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
        You've reached the bottom of the pot
      </Text>
      <Text className="text-sm text-gray-400 mt-2 text-center">
        That's all the flavor for now!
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
    </SafeAreaView>
  );
};

export default PostFeedScreen;
