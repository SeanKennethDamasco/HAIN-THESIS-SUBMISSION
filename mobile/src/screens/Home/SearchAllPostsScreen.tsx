import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { feedApi, OfficialRecipe, SearchPost, SearchUser } from "../../api/feedApi";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../hooks/useTheme";
import UserBadge from "../../components/UserBadge";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { addRecentSearch } from "../../utils/recentSearches";
import { FilterChip } from "../../components/filters/FilterControls";
import { planLimits } from "../../constants/planLimits";
import { openPlans } from "../../utils/planUpsell";
import { SkeletonList } from "../../components/Skeleton";

const BRAND  = "#1B4332";
const BRAND_LIGHT = "#e8f5f0";
const ACCENT = "#D97706";

type Nav   = NativeStackNavigationProp<FeedStackParamList>;
type Route = RouteProp<FeedStackParamList, "SearchAllPosts">;

type FilterTab = "all" | "people" | "posts" | "recipes";

type Row =
  | { kind: "header"; key: string; title: string }
  | { kind: "user"; key: string; data: SearchUser }
  | { kind: "post"; key: string; data: SearchPost }
  | { kind: "official"; key: string; data: OfficialRecipe };

function HighlightText({
  text,
  highlight,
  style,
  numberOfLines,
}: {
  text: string;
  highlight: string;
  style?: object | object[];
  numberOfLines?: number;
}) {
  const safe = text ?? "";
  if (!highlight.trim()) return <Text style={style} numberOfLines={numberOfLines}>{safe}</Text>;
  const idx = safe.toLowerCase().indexOf(highlight.trim().toLowerCase());
  if (idx === -1) return <Text style={style} numberOfLines={numberOfLines}>{safe}</Text>;
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {safe.slice(0, idx)}
      <Text style={{ color: ACCENT, fontWeight: "700" }}>{safe.slice(idx, idx + highlight.trim().length)}</Text>
      {safe.slice(idx + highlight.trim().length)}
    </Text>
  );
}

/**
 * "View All" search results: every result type, with tabs for People,
 * Posts, and Recipes (recipe posts + HAIN Library).
 */
const SearchAllPostsScreen = () => {
  const navigation = useNavigation<Nav>();
  const theme = useTheme();
  const { params } = useRoute<Route>();
  const query = params.query;

  const [users, setUsers]       = useState<SearchUser[]>([]);
  const [posts, setPosts]       = useState<SearchPost[]>([]);
  const [official, setOfficial] = useState<OfficialRecipe[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [resultsLimited, setResultsLimited] = useState(false);
  const [activeTab, setTab]     = useState<FilterTab>(params.tab ?? "all");

  useEffect(() => {
    feedApi.search(query)
      .then((data) => {
        setUsers(data.users ?? []);
        setPosts(data.posts ?? []);
        setOfficial(data.officialRecipes ?? []);
        setResultsLimited(!!data.resultsLimited);
      })
      .catch(() => {
        setUsers([]);
        setPosts([]);
        setOfficial([]);
      })
      .finally(() => setLoading(false));
  }, [query]);

  const standardPosts = useMemo(() => posts.filter((p) => !p.isRecipePost), [posts]);
  const recipePosts   = useMemo(() => posts.filter((p) => p.isRecipePost), [posts]);

  const tabs = useMemo(() => [
    { key: "all" as const,     label: "All",     count: users.length + posts.length + official.length },
    { key: "people" as const,  label: "People",  count: users.length },
    { key: "posts" as const,   label: "Posts",   count: standardPosts.length },
    { key: "recipes" as const, label: "Recipes", count: recipePosts.length + official.length },
  ], [users, posts, official, standardPosts, recipePosts]);

  const rows = useMemo((): Row[] => {
    const userRows = users.map((u): Row => ({ kind: "user", key: `u-${u.id}`, data: u }));
    const postRows = (list: SearchPost[]) => list.map((p): Row => ({ kind: "post", key: `p-${p.id}`, data: p }));
    const officialRows = official.map((r): Row => ({ kind: "official", key: `o-${r.id}`, data: r }));

    if (activeTab === "people") return userRows;
    if (activeTab === "posts") return postRows(standardPosts);
    if (activeTab === "recipes") return [...postRows(recipePosts), ...officialRows];

    const out: Row[] = [];
    if (userRows.length) out.push({ kind: "header", key: "h-people", title: "People" }, ...userRows);
    if (posts.length) out.push({ kind: "header", key: "h-posts", title: "Posts" }, ...postRows(posts));
    if (officialRows.length) out.push({ kind: "header", key: "h-official", title: "HAIN Library" }, ...officialRows);
    return out;
  }, [activeTab, users, posts, official, standardPosts, recipePosts]);

  const openUser = useCallback((u: SearchUser) => {
    addRecentSearch({ type: "user", id: u.id, name: u.name, avatar: u.avatar ?? null });
    navigateToProfile(navigation, u.id, useAuthStore.getState().user?.user_id);
  }, [navigation]);

  const openPost = useCallback((p: SearchPost) => {
    addRecentSearch({
      type: "post",
      id: p.id,
      title: (p.isRecipePost ? p.title : p.description || p.title) || `Post by ${p.user.name}`,
      image: p.isRecipePost ? p.image ?? null : p.user.avatar ?? null,
      isRecipePost: p.isRecipePost,
    });
    navigation.navigate("RecipeDetail", { postId: p.id });
  }, [navigation]);

  const openOfficial = useCallback((r: OfficialRecipe) => {
    addRecentSearch({ type: "official", id: r.id, title: r.title, image: r.image ?? null });
    navigation.navigate("OfficialRecipeDetail", { recipeId: r.id, title: r.title });
  }, [navigation]);

  const renderItem = useCallback(({ item }: { item: Row }) => {
    if (item.kind === "header") {
      return <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>{item.title}</Text>;
    }

    if (item.kind === "user") {
      const u = item.data;
      return (
        <TouchableOpacity style={styles.card} activeOpacity={0.75} onPress={() => openUser(u)}>
          <View style={[styles.avatarThumb, { backgroundColor: theme.bgInput }]}>
            {u.avatar ? (
              <Image source={{ uri: u.avatar }} style={styles.avatarImg} resizeMode="cover" />
            ) : (
              <Ionicons name="person" size={24} color={theme.textFaint} />
            )}
          </View>
          <View style={styles.info}>
            <View style={styles.nameRow}>
              <HighlightText text={u.name} highlight={query} style={[styles.posterName, { color: theme.text }]} numberOfLines={1} />
              <UserBadge subscriptionTier={u.subscription_tier} />
            </View>
            <Text style={[styles.caption, { color: theme.textFaint }]} numberOfLines={1}>
              {u.followStatus === "accepted" ? "Following" : u.latestPost?.title || "Profile"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
        </TouchableOpacity>
      );
    }

    if (item.kind === "official") {
      const r = item.data;
      return (
        <TouchableOpacity style={styles.card} activeOpacity={0.75} onPress={() => openOfficial(r)}>
          <View style={[styles.thumb, { backgroundColor: BRAND_LIGHT }]}>
            {r.image ? (
              <Image source={{ uri: r.image }} style={styles.thumbImg} resizeMode="cover" />
            ) : (
              <View style={[styles.thumbImg, styles.thumbFallback]}>
                <Ionicons name="leaf-outline" size={26} color={BRAND} />
              </View>
            )}
          </View>
          <View style={styles.info}>
            <HighlightText text={r.title} highlight={query} style={[styles.recipeTitle, { color: theme.text }]} numberOfLines={1} />
            <Text style={[styles.caption, { color: theme.textFaint }]} numberOfLines={1}>
              {["HAIN Recipe", r.cuisine].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
        </TouchableOpacity>
      );
    }

    const p = item.data;
    if (!p.isRecipePost) {
      return (
        <TouchableOpacity style={styles.card} activeOpacity={0.75} onPress={() => openPost(p)}>
          <View style={[styles.avatarThumb, { backgroundColor: theme.bgInput }]}>
            {p.user.avatar ? (
              <Image source={{ uri: p.user.avatar }} style={styles.avatarImg} resizeMode="cover" />
            ) : (
              <Ionicons name="person" size={24} color={theme.textFaint} />
            )}
          </View>
          <View style={styles.info}>
            <HighlightText text={p.user.name} highlight={query} style={[styles.posterName, { color: theme.text }]} numberOfLines={1} />
            {!!p.description && (
              <HighlightText text={p.description} highlight={query} style={[styles.caption, { color: theme.textSecondary }]} numberOfLines={1} />
            )}
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity style={styles.card} activeOpacity={0.75} onPress={() => openPost(p)}>
        <View style={[styles.thumb, { backgroundColor: theme.bgInput }]}>
          {p.image ? (
            <Image source={{ uri: p.image }} style={styles.thumbImg} resizeMode="cover" />
          ) : (
            <View style={[styles.thumbImg, styles.thumbFallback]}>
              <Ionicons name="restaurant-outline" size={26} color={theme.textFaint} />
            </View>
          )}
        </View>
        <View style={styles.info}>
          <HighlightText text={p.title ?? ""} highlight={query} style={[styles.recipeTitle, { color: theme.text }]} numberOfLines={1} />
          <Text style={[styles.caption, { color: theme.textFaint }]} numberOfLines={1}>
            Recipe post · {p.user.name}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
      </TouchableOpacity>
    );
  }, [query, theme, openUser, openPost, openOfficial]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={["top"]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="arrow-back" size={24} color={theme.textSecondary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.textMuted }]} numberOfLines={1} ellipsizeMode="tail">
          Results for <Text style={[styles.headerQuery, { color: theme.text }]}>"{query}"</Text>
        </Text>
      </View>

      {/* Filter tabs */}
      <View style={[styles.tabBar, { borderBottomColor: theme.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {tabs.map((tab) => (
            <FilterChip
              key={tab.key}
              compact
              label={isLoading ? tab.label : `${tab.label} ${tab.count}`}
              selected={activeTab === tab.key}
              onPress={() => setTab(tab.key)}
            />
          ))}
        </ScrollView>
      </View>

      {isLoading ? (
        <SkeletonList count={8} avatar={52} square padding={16} />
      ) : rows.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name={activeTab === "people" ? "people-outline" : "search-outline"} size={40} color={theme.textFaint} />
          <Text style={[styles.emptyText, { color: theme.textFaint }]}>
            {activeTab === "people" ? "No people found" : "No results found"}
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: theme.borderSubtle }]} />}
          ListFooterComponent={
            resultsLimited && activeTab !== "people" ? (
              <TouchableOpacity
                onPress={() => openPlans("basic")}
                activeOpacity={0.8}
                style={[styles.limitedNote, { borderColor: theme.borderSubtle }]}
              >
                <Ionicons name="lock-closed-outline" size={16} color="#194132" />
                <Text style={styles.limitedText}>
                  Freemium shows the top {planLimits("free").recipeSearchResults} recipe results.{" "}
                  <Text style={styles.limitedLink}>Upgrade to see all</Text>
                </Text>
              </TouchableOpacity>
            ) : null
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },

  limitedNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  limitedText: { flex: 1, fontSize: 13, color: "#6b7280", lineHeight: 18 },
  limitedLink: { color: "#194132", fontWeight: "700" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
  },
  headerTitle: { flex: 1, fontSize: 15 },
  headerQuery: { fontWeight: "700" },

  tabBar: { borderBottomWidth: 1 },
  tabRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },

  sectionLabel: {
    fontSize: 13,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 4,
  },

  list:      { paddingBottom: 40 },
  separator: { height: 1, marginHorizontal: 16 },
  center:    { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  emptyText: { fontSize: 15 },

  card: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  avatarThumb: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImg: { width: 56, height: 56, borderRadius: 28 },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: "hidden",
  },
  thumbImg:      { width: 56, height: 56 },
  thumbFallback: { alignItems: "center", justifyContent: "center" },
  info:          { flex: 1 },
  nameRow:       { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  posterName:    { fontSize: 14, fontWeight: "700", flexShrink: 1 },
  caption:       { fontSize: 13, marginTop: 2 },
  recipeTitle:   { fontSize: 15, fontWeight: "600" },
});

export default SearchAllPostsScreen;
