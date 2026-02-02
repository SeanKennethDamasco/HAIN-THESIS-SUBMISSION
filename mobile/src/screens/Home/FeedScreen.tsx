import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  RefreshControl,
  ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFeedStore } from "../../store/feedStore";
import { FeedPost, FeedUser } from "../../api/feedApi";

// Mock data for demonstration (remove when API is ready)
const MOCK_USERS: FeedUser[] = [
  { id: "1", name: "James", avatar: undefined, isVerified: false, isFollowing: false },
  { id: "2", name: "Kruss", avatar: undefined, isVerified: true, isFollowing: true },
  { id: "3", name: "Jessica", avatar: undefined, isVerified: false, isFollowing: false },
  { id: "4", name: "Danica", avatar: undefined, isVerified: true, isFollowing: false },
  { id: "5", name: "Carlos", avatar: undefined, isVerified: false, isFollowing: true },
];

const MOCK_POSTS: FeedPost[] = [
  {
    id: "1",
    user: { id: "2", name: "Kruss", avatar: undefined, isVerified: true, isFollowing: false },
    title: "Pork Adobo",
    description: "Finally tried making Pork Adobo from scratch today!",
    image: "https://images.unsplash.com/photo-1623689046286-01c2280f7a6c?w=800",
    tags: ["Pork", "Bay Leaves", "Oyster Sauce", "Soy Sauce"],
    likesCount: 1000,
    commentsCount: 320,
    isLiked: false,
    isBookmarked: false,
    createdAt: new Date(Date.now() - 17 * 60 * 1000).toISOString(),
  },
  {
    id: "2",
    user: { id: "4", name: "Danica", avatar: undefined, isVerified: true, isFollowing: false },
    title: "Sinigang na Baboy",
    description: "Rainy day calls for a warm bowl of sinigang! The sourness is perfect.",
    image: "https://images.unsplash.com/photo-1547928576-b822bc410bdf?w=800",
    tags: ["Pork", "Tamarind", "Vegetables", "Soup"],
    likesCount: 856,
    commentsCount: 142,
    isLiked: true,
    isBookmarked: false,
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
];

const FeedScreen = () => {
  const { posts, suggestedUsers, isRefreshing, fetchFeed, toggleLike, toggleBookmark, toggleFollow } = useFeedStore();
  const [localPosts, setLocalPosts] = useState<FeedPost[]>(MOCK_POSTS);
  const [localUsers, setLocalUsers] = useState<FeedUser[]>(MOCK_USERS);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await fetchFeed();
    } catch (error) {
      // Use mock data if API fails
      console.log("Using mock data");
    }
  };

  const onRefresh = async () => {
    await fetchFeed(true);
  };

  const formatTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));

    if (diffInMinutes < 60) {
      return `${diffInMinutes} mins ago`;
    } else if (diffInMinutes < 1440) {
      return `${Math.floor(diffInMinutes / 60)} hrs ago`;
    } else {
      return `${Math.floor(diffInMinutes / 1440)} days ago`;
    }
  };

  const formatCount = (count: number): string => {
    if (count >= 1000000) {
      return `${(count / 1000000).toFixed(1)}M`;
    } else if (count >= 1000) {
      return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
    }
    return count.toString();
  };

  const handleLike = (postId: string) => {
    // Try API first, fallback to local state
    toggleLike(postId).catch(() => {
      setLocalPosts(prev => prev.map(p =>
        p.id === postId
          ? { ...p, isLiked: !p.isLiked, likesCount: p.isLiked ? p.likesCount - 1 : p.likesCount + 1 }
          : p
      ));
    });
    // Also update local for immediate feedback
    setLocalPosts(prev => prev.map(p =>
      p.id === postId
        ? { ...p, isLiked: !p.isLiked, likesCount: p.isLiked ? p.likesCount - 1 : p.likesCount + 1 }
        : p
    ));
  };

  const handleBookmark = (postId: string) => {
    toggleBookmark(postId).catch(() => {});
    setLocalPosts(prev => prev.map(p =>
      p.id === postId ? { ...p, isBookmarked: !p.isBookmarked } : p
    ));
  };

  const handleFollow = (userId: string) => {
    toggleFollow(userId).catch(() => {});
    setLocalPosts(prev => prev.map(p =>
      p.user.id === userId
        ? { ...p, user: { ...p.user, isFollowing: !p.user.isFollowing } }
        : p
    ));
    setLocalUsers(prev => prev.map(u =>
      u.id === userId ? { ...u, isFollowing: !u.isFollowing } : u
    ));
  };

  const renderStoryUser = ({ item }: { item: FeedUser }) => (
    <TouchableOpacity className="items-center mx-2">
      <View className="w-16 h-16 rounded-full border-2 border-primary-500 p-0.5">
        <View className="w-full h-full rounded-full bg-gray-200 items-center justify-center overflow-hidden">
          {item.avatar ? (
            <Image source={{ uri: item.avatar }} className="w-full h-full" />
          ) : (
            <Ionicons name="person" size={28} color="#9ca3af" />
          )}
        </View>
      </View>
      <Text className="text-xs text-gray-700 mt-1 text-center" numberOfLines={1}>
        {item.name}
      </Text>
    </TouchableOpacity>
  );

  const renderPostCard = ({ item }: { item: FeedPost }) => (
    <View className="bg-white mb-4 mx-4 rounded-2xl shadow-sm border border-gray-100">
      {/* User Header */}
      <View className="flex-row items-center p-4">
        <View className="w-10 h-10 rounded-full bg-gray-200 items-center justify-center overflow-hidden">
          {item.user.avatar ? (
            <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
          ) : (
            <Ionicons name="person" size={20} color="#9ca3af" />
          )}
        </View>
        <View className="flex-1 ml-3">
          <View className="flex-row items-center">
            <Text className="font-semibold text-gray-800">{item.user.name}</Text>
            {item.user.isVerified && (
              <View className="ml-1 w-4 h-4 rounded-full bg-primary-500 items-center justify-center">
                <Ionicons name="checkmark" size={10} color="white" />
              </View>
            )}
          </View>
          <View className="flex-row items-center">
            <Text className="text-xs text-gray-400">{formatTimeAgo(item.createdAt)}</Text>
            <Text className="text-xs text-gray-400 mx-1">-</Text>
            <TouchableOpacity onPress={() => handleFollow(item.user.id)}>
              <Text className={`text-xs font-medium ${item.user.isFollowing ? "text-primary-500" : "text-primary-500"}`}>
                {item.user.isFollowing ? "Following" : "Follow"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <TouchableOpacity className="p-2">
          <Ionicons name="ellipsis-horizontal" size={20} color="#9ca3af" />
        </TouchableOpacity>
      </View>

      {/* Tags */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="px-4 mb-3"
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

      {/* Title & Description */}
      <View className="px-4 mb-3">
        <Text className="text-lg font-bold text-gray-800 mb-1">{item.title}</Text>
        <Text className="text-sm text-gray-500" numberOfLines={2}>
          {item.description}
          <Text className="text-primary-500 font-medium">...See more</Text>
        </Text>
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
      <View className="flex-row items-center justify-between px-4 py-3">
        <View className="flex-row items-center">
          {/* Like */}
          <TouchableOpacity
            className="flex-row items-center mr-4"
            onPress={() => handleLike(item.id)}
          >
            <Ionicons
              name={item.isLiked ? "heart" : "heart-outline"}
              size={22}
              color={item.isLiked ? "#ef4444" : "#6b7280"}
            />
            <Text className="text-sm text-gray-500 ml-1">{formatCount(item.likesCount)}</Text>
          </TouchableOpacity>

          {/* Comments */}
          <TouchableOpacity className="flex-row items-center mr-4">
            <Ionicons name="chatbubble-outline" size={20} color="#6b7280" />
            <Text className="text-sm text-gray-500 ml-1">{formatCount(item.commentsCount)}</Text>
          </TouchableOpacity>

          {/* Share */}
          <TouchableOpacity>
            <Ionicons name="share-outline" size={22} color="#6b7280" />
          </TouchableOpacity>
        </View>

        {/* Bookmark */}
        <TouchableOpacity onPress={() => handleBookmark(item.id)}>
          <Ionicons
            name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
            size={22}
            color={item.isBookmarked ? "#194132" : "#6b7280"}
          />
        </TouchableOpacity>
      </View>
    </View>
  );

  const displayPosts = posts.length > 0 ? posts : localPosts;
  const displayUsers = suggestedUsers.length > 0 ? suggestedUsers : localUsers;

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <Image
          source={require("../../../assets/images/hain_logov2.png")}
          className="w-10 h-10"
          resizeMode="contain"
        />
        <View className="flex-row items-center">
          <TouchableOpacity className="p-2 mr-2">
            <View className="w-10 h-10 rounded-full border border-gray-200 items-center justify-center">
              <Ionicons name="notifications-outline" size={22} color="#374151" />
            </View>
          </TouchableOpacity>
          <TouchableOpacity className="p-2">
            <View className="w-10 h-10 rounded-full border border-gray-200 items-center justify-center">
              <Ionicons name="mail-outline" size={22} color="#374151" />
            </View>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={displayPosts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
        }
        ListHeaderComponent={
          <View className="bg-white mb-4 pt-4 pb-2">
            {/* Stories */}
            <FlatList
              data={displayUsers}
              renderItem={renderStoryUser}
              keyExtractor={(item) => item.id}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 8 }}
            />
          </View>
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16">
            <Ionicons name="newspaper-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4">
              No posts yet
            </Text>
            <Text className="text-sm text-gray-300 mt-2">
              Be the first to share a recipe!
            </Text>
          </View>
        }
      />

      {/* Floating Action Button */}
      <TouchableOpacity
        className="absolute bottom-24 right-6 w-14 h-14 bg-primary-500 rounded-full items-center justify-center shadow-lg"
        style={{
          shadowColor: "#194132",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.3,
          shadowRadius: 8,
          elevation: 8,
        }}
      >
        <Ionicons name="add" size={28} color="white" />
      </TouchableOpacity>
    </SafeAreaView>
  );
};

export default FeedScreen;
