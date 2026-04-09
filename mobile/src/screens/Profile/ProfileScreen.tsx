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
  const { user, loadUser } = useAuthStore();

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
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(new Set());
  const [expandedInstructions, setExpandedInstructions] = useState<Set<string>>(new Set());

  const fetchProfileData = useCallback(async () => {
    try {
      await Promise.all([
        loadUser(),
        feedApi.getProfileStats().then(setStats),
        feedApi.getProfilePosts().then(setPosts),
        feedApi.getBookmarkedPosts().then(setSavedPosts),
      ]);
    } catch (error) {
      console.error("Error fetching profile data:", error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [loadUser]);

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

  const toggleExpanded = (postId: string) => {
    setExpandedPosts((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId); else next.add(postId);
      return next;
    });
  };

  const toggleCaption = (postId: string) => {
    setExpandedCaptions((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId); else next.add(postId);
      return next;
    });
  };

  const toggleIngredients = (postId: string) => {
    setExpandedIngredients((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId); else next.add(postId);
      return next;
    });
  };

  const toggleInstructions = (postId: string) => {
    setExpandedInstructions((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId); else next.add(postId);
      return next;
    });
  };

  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isRecipeExpanded     = expandedPosts.has(item.id);
    const isCaptionExpanded    = expandedCaptions.has(item.id);
    const isIngredientsExpanded = expandedIngredients.has(item.id);
    const isInstructionsExpanded = expandedInstructions.has(item.id);
    const hasIngredients       = !!(item.ingredients && item.ingredients.length > 0);
    const hasInstructions      = !!(item.instructions && item.instructions.length > 0);
    const isRecipePost         = hasIngredients || hasInstructions;

    // ── Shared: User Header ──────────────────────────────────────────────
    const UserHeader = (
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <View className="w-12 h-12 rounded-full bg-gray-100 items-center justify-center overflow-hidden">
          {item.user.avatar ? (
            <Image source={{ uri: item.user.avatar }} className="w-full h-full" />
          ) : (
            <Ionicons name="person" size={24} color="#9ca3af" />
          )}
        </View>
        <View className="flex-1 ml-3 justify-center">
          <View className="flex-row items-center">
            <Text className="text-base font-semibold text-primary-800">{item.user.name}</Text>
            {item.user.isVerified && (
              <View className="ml-1 w-4 h-4 rounded-full bg-primary-600 items-center justify-center">
                <Ionicons name="checkmark" size={9} color="white" />
              </View>
            )}
          </View>
          <View className="flex-row items-center mt-0.5">
            <Text className="text-sm text-gray-400">{formatTimeAgo(item.createdAt)}</Text>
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
                <Text className="text-sm text-gray-400 ml-1 capitalize">{item.visibility}</Text>
              </>
            )}
          </View>
        </View>
        <TouchableOpacity className="p-1" activeOpacity={0.6}>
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
        {!isCaptionExpanded && item.description.length > 120 && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-primary-700 mt-1.5">See more</Text>
          </TouchableOpacity>
        )}
        {isCaptionExpanded && (
          <TouchableOpacity onPress={() => toggleCaption(item.id)} activeOpacity={0.6}>
            <Text className="text-sm font-semibold text-gray-400 mt-1.5">See less</Text>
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
        <View className="flex-row items-center mr-7">
          <Ionicons
            name={item.isLiked ? "heart" : "heart-outline"}
            size={24}
            color={item.isLiked ? "#ef4444" : "#9ca3af"}
          />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>
            {formatCount(item.likesCount)}
          </Text>
        </View>
        <View className="flex-row items-center mr-7">
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </View>
        <View className="flex-1" />
        <View className="mr-6">
          <Ionicons
            name={item.isBookmarked ? "bookmark" : "bookmark-outline"}
            size={24}
            color={item.isBookmarked ? "#194132" : "#9ca3af"}
          />
        </View>
        <Ionicons name="share-outline" size={24} color="#9ca3af" />
      </View>
    );

    return (
      <View className="bg-white">
        {UserHeader}

        {/* ══════════════════════════════════════
            RECIPE POST
            Order: Title → Tags → Caption → Media → Collapsible
            ══════════════════════════════════════ */}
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
                <Text className="text-sm font-semibold text-primary-700 ml-1.5">View recipe</Text>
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
                          <View key={index} className="flex-row items-center py-3.5 border-b border-gray-100">
                            <View className="w-2 h-2 rounded-full bg-gray-300 mr-4 shrink-0" />
                            <Text className="text-base text-gray-900 flex-1">
                              {name}
                              {amount ? <Text className="text-gray-600"> — {amount}</Text> : null}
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
                        <View key={index} className="flex-row items-start py-3.5 border-b border-gray-100">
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
                          <Text className="text-base text-gray-900 flex-1 leading-[26px]">{step}</Text>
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
          /* ══════════════════════════════════════
             NORMAL POST
             Order: Caption → Media only
             ══════════════════════════════════════ */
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
    <SafeAreaView className="flex-1 bg-white">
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
