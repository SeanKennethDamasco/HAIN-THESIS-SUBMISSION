import React, { useCallback, useRef, useState } from "react";
import {
  View,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Animated,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi } from "../../api/feedApi";
import { ProfileStackParamList } from "../../navigation/types";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { useAuthStore } from "../../store/authStore";

type Follower = {
  id: string; name: string; username: string; avatar?: string;
  isVerified: boolean; subscription_tier: string; isFollowingBack: boolean; isOnline: boolean;
};
type Following = {
  id: string; name: string; username: string; avatar?: string;
  isVerified: boolean; subscription_tier: string; isMuted: boolean;
};
// Read-only user row (for viewing another user's connections)
type ReadOnlyUser = {
  id: string; name: string; username: string; avatar?: string;
  isVerified: boolean; subscription_tier: string;
};

export default function FollowersFollowingScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<ProfileStackParamList, "FollowersFollowing">>();
  const { initialTab, userId: targetUserId, userName: targetUserName } = route.params;
  // If targetUserId is provided, we're viewing another user's connections (read-only)
  const isReadOnly = !!targetUserId;

  const [activeTab, setActiveTab] = useState<"followers" | "following">(initialTab);
  const [followers, setFollowers] = useState<Follower[]>([]);
  const [following, setFollowing] = useState<Following[]>([]);
  const [readOnlyList, setReadOnlyList] = useState<ReadOnlyUser[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  // Follower tab state (own profile only)
  const [followingBackIds, setFollowingBackIds] = useState<Set<string>>(new Set());
  const [loadingFollowBack, setLoadingFollowBack] = useState<Set<string>>(new Set());
  const [removingFollower, setRemovingFollower] = useState<Set<string>>(new Set());

  // Following tab — 3-dot menu (own profile only)
  const [menuTarget, setMenuTarget] = useState<Following | null>(null);
  const [togglingMute, setTogglingMute] = useState<string | null>(null);
  const [unfollowingId, setUnfollowingId] = useState<string | null>(null);
  const menuAnim = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (isReadOnly && targetUserId) {
        // Fetch the target user's connections (read-only)
        const [fl, fw] = await Promise.all([
          feedApi.getUserFollowers(targetUserId),
          feedApi.getUserFollowingList(targetUserId),
        ]);
        // Store both so switching tabs works
        setFollowers(fl.map((u) => ({ ...u, isFollowingBack: false, isOnline: false })) as Follower[]);
        setFollowing(fw.map((u) => ({ ...u, isMuted: false })) as Following[]);
      } else {
        const [fl, fw] = await Promise.all([
          feedApi.getFollowers(),
          feedApi.getFollowingList(),
        ]);
        setFollowers(fl as Follower[]);
        setFollowing(fw as Following[]);
        setFollowingBackIds(new Set(fl.filter((u: Follower) => u.isFollowingBack).map((u: Follower) => u.id)));
      }
    } catch {}
    finally { setLoading(false); }
  }, [isReadOnly, targetUserId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Show/hide 3-dot bottom sheet
  const openMenu = (item: Following) => {
    setMenuTarget(item);
    menuAnim.setValue(0);
    Animated.spring(menuAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 10 }).start();
  };
  const closeMenu = () => {
    Animated.timing(menuAnim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setMenuTarget(null));
  };

  // ── Follower actions ─────────────────────────────────────────────────────────
  const handleFollowBack = async (userId: string) => {
    if (loadingFollowBack.has(userId)) return;
    setLoadingFollowBack((p) => new Set([...p, userId]));
    // Optimistic
    setFollowingBackIds((p) => new Set([...p, userId]));
    try {
      await feedApi.followUser(userId);
    } catch {
      setFollowingBackIds((p) => { const n = new Set(p); n.delete(userId); return n; });
    } finally {
      setLoadingFollowBack((p) => { const n = new Set(p); n.delete(userId); return n; });
    }
  };

  const handleRemoveFollower = async (userId: string) => {
    setRemovingFollower((p) => new Set([...p, userId]));
    // Optimistic
    setFollowers((prev) => prev.filter((u) => u.id !== userId));
    try {
      await feedApi.removeFollower(userId);
    } catch {
      // silently revert is complex; just let the list stay removed
    } finally {
      setRemovingFollower((p) => { const n = new Set(p); n.delete(userId); return n; });
    }
  };

  // ── Following actions ─────────────────────────────────────────────────────────
  const handleToggleMute = async () => {
    if (!menuTarget || togglingMute) return;
    const target = menuTarget;
    const wasMuted = target.isMuted;
    setTogglingMute(target.id);
    // Optimistic
    setFollowing((prev) => prev.map((u) => u.id === target.id ? { ...u, isMuted: !wasMuted } : u));
    closeMenu();
    try {
      if (wasMuted) await feedApi.unmuteUser(target.id);
      else await feedApi.muteUser(target.id);
    } catch {
      setFollowing((prev) => prev.map((u) => u.id === target.id ? { ...u, isMuted: wasMuted } : u));
    } finally {
      setTogglingMute(null);
    }
  };

  const handleUnfollow = async () => {
    if (!menuTarget || unfollowingId) return;
    const target = menuTarget;
    setUnfollowingId(target.id);
    closeMenu();
    // Optimistic
    setFollowing((prev) => prev.filter((u) => u.id !== target.id));
    try {
      await feedApi.unfollowUser(target.id);
    } catch {
      // revert
      setFollowing((prev) => [target, ...prev]);
    } finally {
      setUnfollowingId(null);
    }
  };

  // ── Search filter (name OR username) ─────────────────────────────────────────
  const q = search.toLowerCase();
  const filtered = activeTab === "followers"
    ? followers.filter((u) =>
        u.name.toLowerCase().includes(q) ||
        (u.username ?? "").toLowerCase().includes(q)
      )
    : following.filter((u) =>
        u.name.toLowerCase().includes(q) ||
        (u.username ?? "").toLowerCase().includes(q)
      );

  // ── Render helpers ────────────────────────────────────────────────────────────
  const Avatar = ({ uri, size = 50 }: { uri?: string; size?: number }) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: "#e5e7eb" }}>
      {uri
        ? <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
        : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Ionicons name="person" size={size * 0.44} color="#9ca3af" /></View>
      }
    </View>
  );

  const renderFollowerItem = ({ item }: { item: Follower }) => {
    const isFollowingBack = followingBackIds.has(item.id);
    const loadingFB = loadingFollowBack.has(item.id);
    return (
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
        <TouchableOpacity onPress={() => navigateToProfile(navigation, item.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
          <Avatar uri={item.avatar} />
        </TouchableOpacity>
        <TouchableOpacity style={{ flex: 1, marginLeft: 12 }} onPress={() => navigateToProfile(navigation, item.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }} numberOfLines={1}>{item.name}</Text>
          {item.username ? (
            <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }} numberOfLines={1}>@{item.username}</Text>
          ) : null}
        </TouchableOpacity>

        {!isReadOnly && !isFollowingBack && (
          <TouchableOpacity
            onPress={() => handleFollowBack(item.id)}
            disabled={loadingFB}
            style={{ backgroundColor: "#194132", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, marginRight: 10, minWidth: 90, alignItems: "center" }}
          >
            {loadingFB
              ? <ActivityIndicator size="small" color="#fff" />
              : <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>Follow back</Text>
            }
          </TouchableOpacity>
        )}

        {!isReadOnly && (
        <TouchableOpacity
          onPress={() => handleRemoveFollower(item.id)}
          disabled={removingFollower.has(item.id)}
          style={{ padding: 6 }}
        >
          {removingFollower.has(item.id)
            ? <ActivityIndicator size="small" color="#9ca3af" />
            : <Ionicons name="close" size={20} color="#9ca3af" />
          }
        </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderFollowingItem = ({ item }: { item: Following }) => (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
      <TouchableOpacity onPress={() => navigateToProfile(navigation, item.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
        <Avatar uri={item.avatar} />
      </TouchableOpacity>
      <TouchableOpacity style={{ flex: 1, marginLeft: 12 }} onPress={() => navigateToProfile(navigation, item.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }} numberOfLines={1}>{item.name}</Text>
          {!isReadOnly && item.isMuted && (
            <View style={{ marginLeft: 6, backgroundColor: "#f3f4f6", borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
              <Text style={{ fontSize: 10, color: "#9ca3af", fontWeight: "600" }}>Muted</Text>
            </View>
          )}
        </View>
        {item.username ? (
          <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }} numberOfLines={1}>@{item.username}</Text>
        ) : null}
      </TouchableOpacity>
      {!isReadOnly && (
        <TouchableOpacity onPress={() => openMenu(item)} style={{ padding: 6 }}>
          {unfollowingId === item.id || togglingMute === item.id
            ? <ActivityIndicator size="small" color="#9ca3af" />
            : <Ionicons name="ellipsis-vertical" size={20} color="#9ca3af" />
          }
        </TouchableOpacity>
      )}
    </View>
  );

  const menuSlide = menuAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [300, 0],
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }} edges={["top"]}>
      {/* Back button — topmost */}
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12 }}
        activeOpacity={0.7}
      >
        <Ionicons name="arrow-back" size={22} color="#111827" />
        <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827", marginLeft: 8 }} numberOfLines={1}>
          {isReadOnly && targetUserName
            ? `${targetUserName}'s ${activeTab === "followers" ? "Followers" : "Following"}`
            : activeTab === "followers" ? "Followers" : "Following"}
        </Text>
      </TouchableOpacity>

      {/* Tabs */}
      <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}>
        {(["followers", "following"] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={{ flex: 1, alignItems: "center", paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: activeTab === tab ? "#194132" : "transparent" }}
            onPress={() => { setActiveTab(tab); setSearch(""); }}
          >
            <Text style={{ fontSize: 14, fontWeight: activeTab === tab ? "700" : "500", color: activeTab === tab ? "#194132" : "#9ca3af" }}>
              {tab === "followers"
                ? `${followers.length} Followers`
                : `${following.length} Following`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Search */}
      <View style={{ marginHorizontal: 16, marginTop: 12, marginBottom: 4, flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}>
        <Ionicons name="search" size={18} color="#9ca3af" />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={`Search by name or username`}
          placeholderTextColor="#9ca3af"
          style={{ flex: 1, marginLeft: 8, fontSize: 14, color: "#111827" }}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={18} color="#9ca3af" />
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="large" color="#194132" />
        </View>
      ) : (
        <FlatList
          data={filtered as any[]}
          keyExtractor={(item) => item.id}
          renderItem={activeTab === "followers" ? renderFollowerItem as any : renderFollowingItem as any}
          contentContainerStyle={{ paddingBottom: 40 }}
          ListEmptyComponent={
            <View style={{ alignItems: "center", paddingTop: 60 }}>
              <Ionicons name="people-outline" size={48} color="#d1d5db" />
              <Text style={{ fontSize: 15, color: "#9ca3af", marginTop: 12 }}>
                {search ? "No results found" : activeTab === "followers" ? "No followers yet" : "Not following anyone yet"}
              </Text>
            </View>
          }
        />
      )}

      {/* ── 3-dot bottom sheet for Following tab ── */}
      <Modal
        visible={!!menuTarget}
        transparent
        animationType="none"
        onRequestClose={closeMenu}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={closeMenu}
        >
          <Animated.View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              backgroundColor: "#fff",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingBottom: 32,
              transform: [{ translateY: menuSlide }],
            }}
          >
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 12, marginBottom: 8 }} />

            {menuTarget && (
              <View style={{ paddingHorizontal: 20, paddingBottom: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: "#111827" }} numberOfLines={1}>{menuTarget.name}</Text>
                {menuTarget.username ? (
                  <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>@{menuTarget.username}</Text>
                ) : null}
              </View>
            )}

            <View style={{ height: 1, backgroundColor: "#f3f4f6", marginVertical: 8 }} />

            {/* Mute / Unmute */}
            <TouchableOpacity
              onPress={handleToggleMute}
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
              activeOpacity={0.7}
            >
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons
                  name={menuTarget?.isMuted ? "volume-high-outline" : "volume-mute-outline"}
                  size={20}
                  color="#374151"
                />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>
                  {menuTarget?.isMuted ? "Unmute" : "Mute"}
                </Text>
                <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
                  {menuTarget?.isMuted
                    ? "Their posts will appear in your feed again"
                    : "Their posts won't appear in your feed"}
                </Text>
              </View>
            </TouchableOpacity>

            {/* Unfollow */}
            <TouchableOpacity
              onPress={handleUnfollow}
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16 }}
              activeOpacity={0.7}
            >
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                <Ionicons name="person-remove-outline" size={20} color="#ef4444" />
              </View>
              <View>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#ef4444" }}>Unfollow</Text>
                <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>Stop following {menuTarget?.name}</Text>
              </View>
            </TouchableOpacity>

            {/* Cancel */}
            <TouchableOpacity
              onPress={closeMenu}
              style={{ marginHorizontal: 20, marginTop: 4, paddingVertical: 14, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center" }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: "#6b7280" }}>Cancel</Text>
            </TouchableOpacity>
          </Animated.View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}
