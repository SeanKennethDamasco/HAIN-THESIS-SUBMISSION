import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  FlatList,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { feedApi, FeedPost } from "../../api/feedApi";

const ProfileScreen = () => {
  const navigation = useNavigation();
  const { user } = useAuthStore();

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

  const fetchProfileData = useCallback(async () => {
    try {
      const [statsData, postsData, bookmarksData] = await Promise.all([
        feedApi.getProfileStats(),
        feedApi.getProfilePosts(),
        feedApi.getBookmarkedPosts(),
      ]);
      setStats(statsData);
      setPosts(postsData);
      setSavedPosts(bookmarksData);
    } catch (error) {
      console.error("Error fetching profile data:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchProfileData();
  }, [fetchProfileData]);

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchProfileData();
  }, [fetchProfileData]);

  const formatCount = (count: number): string => {
    if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
    if (count >= 1000)
      return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}K`;
    return count.toString();
  };

  const formatTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor(
      (now.getTime() - date.getTime()) / (1000 * 60),
    );
    if (diffInMinutes < 1) return "Just now";
    if (diffInMinutes < 60) return `${diffInMinutes} minutes ago`;
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours} hours ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays} days ago`;
  };

  const currentPosts = activeTab === "posts" ? posts : savedPosts;

  const renderPostCard = ({ item }: { item: FeedPost }) => (
    <View className="bg-white mt-10 mx-4 rounded-2xl shadow-sm border border-gray-100">
      {/* User Header */}
      <View className="flex-row items-center p-3">
        <View className="w-10 h-10 rounded-full bg-gray-200 items-center justify-center overflow-hidden">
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
            <Text className="font-semibold text-gray-800">
              {item.user.name}
            </Text>
            {item.user.isVerified && (
              <View className="ml-1 w-4 h-4 rounded-full bg-primary-500 items-center justify-center">
                <Ionicons name="checkmark" size={10} color="white" />
              </View>
            )}
          </View>
          <Text className="text-xs text-gray-400">
            {formatTimeAgo(item.createdAt)} · Public
          </Text>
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
          <Text className="text-sm text-gray-600 leading-5">
            {item.description}
          </Text>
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
          <View className="flex-row items-center mr-4">
            <Ionicons
              name={item.isLiked ? "heart" : "heart-outline"}
              size={22}
              color={item.isLiked ? "#ef4444" : "#6b7280"}
            />
            <Text className="text-sm text-gray-500 ml-1">
              {formatCount(item.likesCount)}
            </Text>
          </View>
          <View className="flex-row items-center mr-4">
            <Ionicons name="chatbubble-outline" size={20} color="#6b7280" />
            <Text className="text-sm text-gray-500 ml-1">
              {formatCount(item.commentsCount)}
            </Text>
          </View>
          <Ionicons name="share-outline" size={22} color="#6b7280" />
        </View>
        <Ionicons
          name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
          size={22}
          color={item.isBookmarked ? "#194132" : "#6b7280"}
        />
      </View>
    </View>
  );

  const ProfileHeader = () => (
    <View>
      {/* Top buttons */}
      <View className="flex-row items-center justify-end gap-3 mx-6 mt-2">
        <TouchableOpacity
          onPress={() => navigation.navigate("Update" as never)}
          className="bg-[#1B4332] rounded-xl"
        >
          <Text className="text-white px-8 py-3">Edit Profile</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => navigation.navigate("AccountProfile" as never)}
          className="bg-[#DEE1E2] rounded-full p-4"
        >
          <Image
            source={require("../../../assets/images/settings.png")}
            className="h-6 w-6"
          />
        </TouchableOpacity>
      </View>

      {/* Profile Info */}
      <View className="items-center mt-6">
        <View className="w-24 h-24 rounded-full bg-primary-500 justify-center items-center mb-4 shadow-lg">
          {user?.profile_image_url ? (
            <Image
              source={{ uri: user.profile_image_url }}
              className="w-full h-full rounded-full"
            />
          ) : (
            <Text className="text-4xl font-bold text-white">
              {user?.username?.charAt(0).toUpperCase() || "U"}
            </Text>
          )}
        </View>
        <Text className="font-medium text-xl">{user?.display_name}</Text>
        {user?.bio ? (
          <Text className="text-gray-500 mt-1">{user.bio}</Text>
        ) : null}
      </View>

      {/* Stats Row */}
      <View className="flex-row justify-center items-center mt-6 mb-4 gap-10">
        <View className="items-center">
          <Text className="text-xl font-bold">
            {formatCount(stats.followersCount)}
          </Text>
          <Text className="text-sm text-gray-400">Followers</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">
            {formatCount(stats.followingCount)}
          </Text>
          <Text className="text-sm text-gray-400">Following</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">
            {formatCount(stats.postsCount)}
          </Text>
          <Text className="text-sm text-gray-400">Posts</Text>
        </View>
      </View>

      {/* Tabs */}
      <View className="flex-row border-b border-gray-200">
        <TouchableOpacity
          className={`flex-1 items-center py-3 ${
            activeTab === "posts" ? "border-b-2 border-[#E8763A]" : ""
          }`}
          onPress={() => setActiveTab("posts")}
        >
          <Text
            className={`text-base font-medium ${
              activeTab === "posts" ? "text-[#E8763A]" : "text-gray-400"
            }`}
          >
            Posts
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          className={`flex-1 items-center py-3 ${
            activeTab === "saved" ? "border-b-2 border-[#E8763A]" : ""
          }`}
          onPress={() => setActiveTab("saved")}
        >
          <Text
            className={`text-base font-medium ${
              activeTab === "saved" ? "text-[#E8763A]" : "text-gray-400"
            }`}
          >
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
    <SafeAreaView className="flex-1 bg-[#EEF8F5]">
      {/* Fixed Profile Header */}
      <ProfileHeader />

      {/* Scrollable Posts Section */}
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
          />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16 px-8">
            <Ionicons
              name={
                activeTab === "posts"
                  ? "document-text-outline"
                  : "bookmark-outline"
              }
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
    </SafeAreaView>
  );
};

export default ProfileScreen;
