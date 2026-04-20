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
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost } from "../../api/feedApi";
import { FeedStackParamList } from "../../navigation/types";

type UserProfileRouteProp = RouteProp<FeedStackParamList, "UserProfile">;

const UserProfileScreen = () => {
  const navigation = useNavigation();
  const route = useRoute<UserProfileRouteProp>();
  const { userId } = route.params;

  // ── State ─────────────────────────────────────────────────────────────────
  const [guestProfile, setGuestProfile] = useState<{
    id: string;
    name: string;
    bio?: string;
    avatar?: string;
  } | null>(null);

  const [stats, setStats] = useState({
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
  });

  const [followStatus, setFollowStatus] = useState<"none" | "pending" | "accepted">("none");
  const [isFollowLoading, setIsFollowLoading] = useState(false);

  const [posts, setPosts] = useState<FeedPost[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(new Set());
  const [expandedIngredients, setExpandedIngredients] = useState<Set<string>>(new Set());
  const [expandedInstructions, setExpandedInstructions] = useState<Set<string>>(new Set());

  // ── Data fetching ─────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    try {
      const [profile, userStats, userPosts] = await Promise.all([
        feedApi.getUserProfile(userId),
        feedApi.getUserStats(userId),
        feedApi.getUserPosts(userId),
      ]);
      setGuestProfile(profile);
      setStats({
        followersCount: userStats.followersCount,
        followingCount: userStats.followingCount,
        postsCount: userStats.postsCount,
      });
      setFollowStatus(userStats.followStatus);
      setPosts(userPosts);
    } catch (err) {
      console.error("UserProfileScreen fetch error:", err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchData();
  }, [fetchData]);

  // ── Follow / Unfollow ─────────────────────────────────────────────────────
  const handleFollowToggle = async () => {
    if (isFollowLoading) return;
    setIsFollowLoading(true);

    const prev = followStatus;

    if (prev === "accepted" || prev === "pending") {
      // Optimistic unfollow
      setFollowStatus("none");
      if (prev === "accepted") {
        setStats((s) => ({ ...s, followersCount: Math.max(0, s.followersCount - 1) }));
      }
      try {
        await feedApi.unfollowUser(userId);
      } catch {
        setFollowStatus(prev);
        if (prev === "accepted") {
          setStats((s) => ({ ...s, followersCount: s.followersCount + 1 }));
        }
      }
    } else {
      // Optimistic follow (pending)
      setFollowStatus("pending");
      try {
        const result = await feedApi.followUser(userId);
        const newStatus = result.status as "pending" | "accepted";
        setFollowStatus(newStatus);
        if (newStatus === "accepted") {
          setStats((s) => ({ ...s, followersCount: s.followersCount + 1 }));
        }
      } catch {
        setFollowStatus("none");
      }
    }

    setIsFollowLoading(false);
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  const formatCount = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
    return n.toString();
  };

  const formatTimeAgo = (dateString: string) => {
    const diff = Math.floor((Date.now() - new Date(dateString).getTime()) / 60000);
    if (diff < 1) return "Just now";
    if (diff < 60) return `${diff}m ago`;
    if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
    return `${Math.floor(diff / 1440)}d ago`;
  };

  const toggle = (set: Set<string>, id: string): Set<string> => {
    const next = new Set(set);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  };

  // ── Follow button label + colour ──────────────────────────────────────────
  const followLabel =
    followStatus === "accepted" ? "Following" :
    followStatus === "pending"  ? "Requested" : "Follow";
  const followBg =
    followStatus === "accepted" ? "bg-gray-100" :
    followStatus === "pending"  ? "bg-gray-100" : "bg-primary-700";
  const followTextColor =
    followStatus === "accepted" ? "text-gray-700" :
    followStatus === "pending"  ? "text-gray-500" : "text-white";

  // display info (always guest/other user)
  const displayName = guestProfile?.name ?? "";
  const displayBio = guestProfile?.bio;
  const displayAvatar = guestProfile?.avatar;

  // ── Post card ─────────────────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isRecipeExpanded      = expandedPosts.has(item.id);
    const isCaptionExpanded     = expandedCaptions.has(item.id);
    const isIngredientsExpanded = expandedIngredients.has(item.id);
    const isInstructionsExpanded = expandedInstructions.has(item.id);
    const hasIngredients        = !!(item.ingredients && item.ingredients.length > 0);
    const hasInstructions       = !!(item.instructions && item.instructions.length > 0);
    const isRecipePost          = hasIngredients || hasInstructions;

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
          <Text className="text-base font-semibold text-primary-800">{item.user.name}</Text>
          <Text className="text-sm text-gray-400">{formatTimeAgo(item.createdAt)}</Text>
        </View>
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
    ) : item.video ? (
      <View className="px-5 mt-4">
        <View style={{ height: 340, borderRadius: 20, overflow: "hidden" }} className="bg-gray-100 items-center justify-center">
          <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
            <Ionicons name="play" size={30} color="white" />
          </View>
          <Text className="text-sm text-gray-400 mt-2">Video post</Text>
        </View>
      </View>
    ) : null;

    const EngagementBar = (
      <View className="flex-row items-center px-5 pt-4 pb-6">
        <View className="flex-row items-center mr-7">
          <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={24} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
          <Text className={`text-base ml-2 ${item.isLiked ? "text-red-400" : "text-gray-400"}`}>{formatCount(item.likesCount)}</Text>
        </View>
        <View className="flex-row items-center mr-7">
          <Ionicons name="chatbubble-outline" size={24} color="#9ca3af" />
          <Text className="text-base text-gray-400 ml-2">{formatCount(item.commentsCount)}</Text>
        </View>
        <View className="flex-1" />
        <Ionicons name={item.isBookmarked ? "bookmark" : "bookmark-outline"} size={24} color={item.isBookmarked ? "#194132" : "#9ca3af"} />
      </View>
    );

    return (
      <View className="bg-white">
        {UserHeader}

        {isRecipePost ? (
          <>
            {!!item.title && (
              <View className="px-5 mt-2 mb-2">
                <Text className="text-2xl font-bold text-gray-900" numberOfLines={2}>{item.title}</Text>
              </View>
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
            {Media}
            {!isRecipeExpanded && (
              <TouchableOpacity onPress={() => setExpandedPosts(toggle(expandedPosts, item.id))} activeOpacity={0.6} className="flex-row items-center px-5 pt-4 pb-2">
                <Ionicons name="restaurant-outline" size={15} color="#194132" />
                <Text className="text-sm font-semibold text-primary-700 ml-1.5">View recipe</Text>
                <Ionicons name="chevron-down" size={14} color="#194132" style={{ marginLeft: 3 }} />
              </TouchableOpacity>
            )}
            {isRecipeExpanded && (
              <View className="px-5 pt-5">
                {hasIngredients && (
                  <View>
                    <TouchableOpacity className="flex-row items-center justify-between py-4 border-b border-gray-100" onPress={() => setExpandedIngredients(toggle(expandedIngredients, item.id))} activeOpacity={0.6}>
                      <Text className="text-base font-semibold text-gray-800">Ingredients <Text className="font-normal text-gray-400">({item.ingredients!.length})</Text></Text>
                      <Ionicons name={isIngredientsExpanded ? "chevron-up" : "chevron-down"} size={16} color="#9ca3af" />
                    </TouchableOpacity>
                    {isIngredientsExpanded && item.ingredients!.map((ing, i) => {
                      const name   = typeof ing === "string" ? ing : ing.name;
                      const amount = typeof ing === "string" ? "" : ing.amount;
                      return (
                        <View key={i} className="flex-row items-center py-3.5 border-b border-gray-100">
                          <View className="w-2 h-2 rounded-full bg-gray-300 mr-4 shrink-0" />
                          <Text className="text-base text-gray-900 flex-1">{name}{amount ? <Text className="text-gray-600"> — {amount}</Text> : null}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
                {hasInstructions && (
                  <View className="mt-1">
                    <TouchableOpacity className="flex-row items-center justify-between py-4 border-b border-gray-100" onPress={() => setExpandedInstructions(toggle(expandedInstructions, item.id))} activeOpacity={0.6}>
                      <Text className="text-base font-semibold text-gray-800">Steps</Text>
                      <Ionicons name={isInstructionsExpanded ? "chevron-up" : "chevron-down"} size={16} color="#9ca3af" />
                    </TouchableOpacity>
                    {isInstructionsExpanded && item.instructions!.map((step, i) => (
                      <View key={i} className="flex-row items-start py-3.5 border-b border-gray-100">
                        <Text style={{ fontSize: 15, fontWeight: "700", color: "#194132", minWidth: 32, marginRight: 12, marginTop: 2 }}>{String(i + 1).padStart(2, "0")}</Text>
                        <Text className="text-base text-gray-900 flex-1 leading-[26px]">{step}</Text>
                      </View>
                    ))}
                  </View>
                )}
                <TouchableOpacity onPress={() => setExpandedPosts(toggle(expandedPosts, item.id))} activeOpacity={0.6} className="flex-row items-center py-4">
                  <Ionicons name="chevron-up" size={15} color="#9ca3af" />
                  <Text className="text-sm text-gray-400 ml-1.5">Hide recipe</Text>
                </TouchableOpacity>
              </View>
            )}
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

  // ── Header component ──────────────────────────────────────────────────────
  const ProfileHeader = () => (
    <View>
      {/* Top bar */}
      <View className="flex-row items-center px-6 mt-2 mb-2">
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.7} className="p-1 mr-3">
          <Ionicons name="chevron-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-base font-semibold text-gray-900 flex-1" numberOfLines={1}>
          {displayName}
        </Text>

        <TouchableOpacity
          onPress={handleFollowToggle}
          disabled={isFollowLoading}
          activeOpacity={0.8}
          className={`rounded-xl px-5 py-2.5 ${followBg}`}
        >
          {isFollowLoading ? (
            <ActivityIndicator size="small" color="#194132" />
          ) : (
            <Text className={`text-sm font-semibold ${followTextColor}`}>{followLabel}</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Avatar + Bio */}
      <View className="items-center mt-4">
        <View className="w-24 h-24 rounded-full bg-primary-500 justify-center items-center mb-4 shadow-lg overflow-hidden">
          {displayAvatar ? (
            <Image source={{ uri: displayAvatar }} className="w-full h-full" />
          ) : (
            <Text className="text-4xl font-bold text-white">
              {displayName.charAt(0).toUpperCase() || "U"}
            </Text>
          )}
        </View>
        <Text className="font-semibold text-xl text-gray-900">{displayName}</Text>
        {displayBio ? (
          <Text className="text-gray-500 mt-1 text-sm text-center px-8">{displayBio}</Text>
        ) : null}
      </View>

      {/* Stats */}
      <View className="flex-row justify-center items-center mt-6 mb-4 gap-10">
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.followersCount)}</Text>
          <Text className="text-sm text-gray-400">Followers</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.followingCount)}</Text>
          <Text className="text-sm text-gray-400">Following</Text>
        </View>
        <View className="items-center">
          <Text className="text-xl font-bold">{formatCount(stats.postsCount)}</Text>
          <Text className="text-sm text-gray-400">Posts</Text>
        </View>
      </View>

      {/* Posts tab */}
      <View className="flex-row border-b border-gray-200">
        <View className="flex-1 items-center py-3 border-b-2 border-[#E8763A]">
          <Text className="text-base font-medium text-[#E8763A]">Posts</Text>
        </View>
      </View>
    </View>
  );

  // ── Loading ────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-white justify-center items-center">
        <ActivityIndicator size="large" color="#194132" />
      </SafeAreaView>
    );
  }


  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView className="flex-1 bg-white">
      <FlatList
        data={posts}
        renderItem={renderPostCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 100 }}
        ListHeaderComponent={<ProfileHeader />}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={["#194132"]} />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16 px-8">
            <Ionicons name="document-text-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4 text-center">No posts yet</Text>
            <Text className="text-sm text-gray-300 mt-2 text-center">This user hasn&apos;t posted anything yet.</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

export default UserProfileScreen;
