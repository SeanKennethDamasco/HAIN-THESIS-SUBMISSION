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
  Modal,
  Alert,
  TextInput,
  Share,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, ReportReason } from "../../api/feedApi";
import { FeedStackParamList } from "../../navigation/types";

type UserProfileRouteProp = RouteProp<FeedStackParamList, "UserProfile">;

const REPORT_REASONS: { key: ReportReason; label: string; sublabel?: string }[] = [
  { key: "harassment_bullying", label: "Harassment & Bullying" },
  { key: "inappropriate_language", label: "Inappropriate Language" },
  { key: "offensive_content", label: "Offensive Content", sublabel: "e.g., Racism, Religious disrespect" },
  { key: "false_information", label: "False Information", sublabel: "e.g., Fake ingredients, dangerous cooking advice" },
  { key: "trolling", label: "Trolling", sublabel: "e.g., Chronic arguing" },
  { key: "other", label: "Others" },
];

const UserProfileScreen = () => {
  const navigation = useNavigation();
  const route = useRoute<UserProfileRouteProp>();
  const { userId } = route.params;

  // ── Profile state ─────────────────────────────────────────────────────────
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

  // ── Options / Report / Block state ───────────────────────────────────────
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);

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

  useEffect(() => { fetchData(); }, [fetchData]);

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
      setFollowStatus("none");
      if (prev === "accepted") setStats((s) => ({ ...s, followersCount: Math.max(0, s.followersCount - 1) }));
      try {
        await feedApi.unfollowUser(userId);
      } catch {
        setFollowStatus(prev);
        if (prev === "accepted") setStats((s) => ({ ...s, followersCount: s.followersCount + 1 }));
      }
    } else {
      setFollowStatus("pending");
      try {
        const result = await feedApi.followUser(userId);
        const newStatus = result.status as "pending" | "accepted";
        setFollowStatus(newStatus);
        if (newStatus === "accepted") setStats((s) => ({ ...s, followersCount: s.followersCount + 1 }));
      } catch {
        setFollowStatus("none");
      }
    }
    setIsFollowLoading(false);
  };

  // ── Report user ───────────────────────────────────────────────────────────
  const handleSubmitReport = async () => {
    if (!reportReason || submittingReport) return;
    if (reportReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      await feedApi.reportUser(
        userId,
        reportReason as ReportReason,
        reportReason === "other" ? otherReasonText.trim() : undefined,
      );
      setShowReportModal(false);
      setReportReason("");
      setOtherReasonText("");
      Alert.alert("Report Submitted", "Thank you for your report. We will review it shortly.");
    } catch (err: any) {
      const msg = err?.response?.data?.error || "Failed to submit report. Please try again.";
      Alert.alert("Error", msg);
    } finally {
      setSubmittingReport(false);
    }
  };

  // ── Block user ────────────────────────────────────────────────────────────
  const handleBlockUser = async () => {
    if (blockingUser) return;
    setBlockingUser(true);
    try {
      await feedApi.blockUser(userId);
      setShowBlockConfirm(false);
      Alert.alert("User Blocked", `${guestProfile?.name} has been blocked.`);
      navigation.goBack();
    } catch {
      Alert.alert("Error", "Failed to block user. Please try again.");
    } finally {
      setBlockingUser(false);
    }
  };

  // ── Share profile ─────────────────────────────────────────────────────────
  const handleShareProfile = async () => {
    setShowOptionsMenu(false);
    try {
      await Share.share({
        message: `Check out ${guestProfile?.name}'s profile on Hain!`,
      });
    } catch {}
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

  const displayName   = guestProfile?.name ?? "";
  const displayBio    = guestProfile?.bio;
  const displayAvatar = guestProfile?.avatar;

  // ── Follow button config ──────────────────────────────────────────────────
  const followLabel =
    followStatus === "accepted" ? "Following" :
    followStatus === "pending"  ? "Requested" : "Follow";

  // ── Post card ─────────────────────────────────────────────────────────────
  const renderPostCard = ({ item }: { item: FeedPost }) => {
    const isRecipeExpanded       = expandedPosts.has(item.id);
    const isCaptionExpanded      = expandedCaptions.has(item.id);
    const isIngredientsExpanded  = expandedIngredients.has(item.id);
    const isInstructionsExpanded = expandedInstructions.has(item.id);
    const hasIngredients         = !!(item.ingredients && item.ingredients.length > 0);
    const hasInstructions        = !!(item.instructions && item.instructions.length > 0);
    const isRecipePost           = hasIngredients || hasInstructions;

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
        <Text className="text-base text-gray-900 leading-[26px]" numberOfLines={isCaptionExpanded ? undefined : 3}>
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

  // ── Profile header ────────────────────────────────────────────────────────
  const ProfileHeader = () => (
    <View>
      {/* Top bar: back + name + share */}
      <View className="flex-row items-center px-6 mt-2 mb-2">
        <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.7} className="p-1 mr-3">
          <Ionicons name="chevron-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-base font-semibold text-gray-900 flex-1" numberOfLines={1}>
          {displayName}
        </Text>
        <TouchableOpacity onPress={handleShareProfile} activeOpacity={0.7} className="p-1 ml-3">
          <Image source={require("../../../assets/images/share-profile.png")} style={{ width: 24, height: 24 }} resizeMode="contain" />
        </TouchableOpacity>
      </View>

      {/* Avatar + name + bio */}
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
      <View className="flex-row justify-center items-center mt-5 mb-2 gap-10">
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

      {/* Follow + three dots row */}
      <View className="flex-row items-center px-6 mt-4 mb-4 gap-3">
        {/* Follow button */}
        <TouchableOpacity
          onPress={handleFollowToggle}
          disabled={isFollowLoading}
          activeOpacity={0.85}
          style={{
            flex: 1,
            paddingVertical: 12,
            borderRadius: 14,
            backgroundColor:
              followStatus === "none" ? "#194132" : "#e5e7eb",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {isFollowLoading ? (
            <ActivityIndicator size="small" color={followStatus === "none" ? "white" : "#194132"} />
          ) : (
            <Text style={{
              fontSize: 14,
              fontWeight: "600",
              color: followStatus === "none" ? "white" : "#374151",
            }}>
              {followLabel}
            </Text>
          )}
        </TouchableOpacity>

        {/* Three dots container */}
        <TouchableOpacity
          onPress={() => setShowOptionsMenu(true)}
          activeOpacity={0.8}
          style={{
            borderRadius: 50,
            backgroundColor: "#DEE1E2",
            padding: 12,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color="#374151" />
        </TouchableOpacity>
      </View>

      <View className="h-2 bg-gray-50" />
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

      {/* ── Options Menu Modal ── */}
      <Modal
        visible={showOptionsMenu}
        animationType="slide"
        transparent
        onRequestClose={() => setShowOptionsMenu(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }}
          activeOpacity={1}
          onPress={() => setShowOptionsMenu(false)}
        >
          <View style={{ backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 40 }}>
            <View style={{ width: 40, height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, alignSelf: "center", marginTop: 12, marginBottom: 16 }} />

            {/* Report User */}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
              onPress={() => {
                setShowOptionsMenu(false);
                setReportReason("");
                setOtherReasonText("");
                setShowReportModal(true);
              }}
            >
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons name="flag-outline" size={22} color="#ef4444" />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Report User</Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>Report {displayName} to our team</Text>
              </View>
            </TouchableOpacity>

            {/* Block User */}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
              onPress={() => {
                setShowOptionsMenu(false);
                setShowBlockConfirm(true);
              }}
            >
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons name="ban-outline" size={22} color="#f97316" />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>Block User</Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 2 }}>Block {displayName} from your feed</Text>
              </View>
            </TouchableOpacity>

          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Report Modal ── */}
      <Modal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, height: "95%" }}>
            <View style={{ width: 40, height: 4, backgroundColor: "#e5e7eb", borderRadius: 2, alignSelf: "center", marginTop: 12 }} />
            {/* Header */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="arrow-back" size={24} color="#374151" />
              </TouchableOpacity>
              <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}>Report User</Text>
              <View style={{ width: 24 }} />
            </View>
            <Text style={{ fontSize: 15, color: "#6b7280", paddingHorizontal: 24, paddingVertical: 16 }}>
              Why are you reporting {displayName}?
            </Text>
            {/* Reasons */}
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {REPORT_REASONS.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: "#f9fafb" }}
                  onPress={() => setReportReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text style={{ fontSize: 15, color: "#111827" }}>{reason.label}</Text>
                    {reason.sublabel && (
                      <Text style={{ fontSize: 13, color: "#9ca3af", marginTop: 3 }}>{reason.sublabel}</Text>
                    )}
                  </View>
                  <View style={{
                    width: 24, height: 24, borderRadius: 12, borderWidth: 2,
                    borderColor: reportReason === reason.key ? "#194132" : "#d1d5db",
                    backgroundColor: reportReason === reason.key ? "#194132" : "transparent",
                    alignItems: "center", justifyContent: "center",
                  }}>
                    {reportReason === reason.key && <Ionicons name="checkmark" size={14} color="white" />}
                  </View>
                </TouchableOpacity>
              ))}
              {reportReason === "other" && (
                <View style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8 }}>
                  <TextInput
                    value={otherReasonText}
                    onChangeText={setOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{ borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 14, fontSize: 15, color: "#111827", minHeight: 100, lineHeight: 22 }}
                  />
                  <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "right", marginTop: 6 }}>
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            {/* Submit */}
            <View style={{ paddingHorizontal: 24, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#f3f4f6" }}>
              <TouchableOpacity
                onPress={handleSubmitReport}
                disabled={!reportReason || submittingReport || (reportReason === "other" && !otherReasonText.trim())}
                style={{
                  paddingVertical: 16, borderRadius: 16, alignItems: "center",
                  backgroundColor: (reportReason && !(reportReason === "other" && !otherReasonText.trim())) ? "#ef4444" : "#f3f4f6",
                }}
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={{
                    fontSize: 16, fontWeight: "600",
                    color: (reportReason && !(reportReason === "other" && !otherReasonText.trim())) ? "white" : "#9ca3af",
                  }}>
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Block Confirm Modal ── */}
      <Modal
        visible={showBlockConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowBlockConfirm(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <View style={{ backgroundColor: "white", borderRadius: 24, padding: 28, width: "100%", alignItems: "center" }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
              <Ionicons name="ban-outline" size={28} color="#f97316" />
            </View>
            <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827", marginBottom: 8 }}>
              Block {displayName}?
            </Text>
            <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center", marginBottom: 24 }}>
              Their posts will no longer appear in your feed. You can unblock them later from settings.
            </Text>
            <View style={{ flexDirection: "row", gap: 12, width: "100%" }}>
              <TouchableOpacity
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center" }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleBlockUser}
                disabled={blockingUser}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f97316", alignItems: "center" }}
              >
                {blockingUser ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "600", color: "white" }}>Block</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default UserProfileScreen;
