import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { feedApi, SearchPost } from "../../api/feedApi";

const BRAND  = "#1B4332";
const ACCENT = "#D97706";

type Nav   = NativeStackNavigationProp<FeedStackParamList>;
type Route = RouteProp<FeedStackParamList, "SearchAllPosts">;

type FilterTab = "all" | "standard" | "recipe";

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

const TABS: { key: FilterTab; label: string }[] = [
  { key: "all",      label: "All"          },
  { key: "standard", label: "Posts"        },
  { key: "recipe",   label: "Recipe Posts" },
];

const SearchAllPostsScreen = () => {
  const navigation = useNavigation<Nav>();
  const { params } = useRoute<Route>();
  const query = params.query;

  const [posts, setPosts]       = useState<SearchPost[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [activeTab, setTab]     = useState<FilterTab>("all");

  useEffect(() => {
    feedApi.search(query)
      .then((data) => setPosts(data.posts))
      .catch(() => setPosts([]))
      .finally(() => setLoading(false));
  }, [query]);

  const filtered = useMemo(() => {
    if (activeTab === "all")      return posts;
    if (activeTab === "standard") return posts.filter((p) => !p.isRecipePost);
    return posts.filter((p) => p.isRecipePost);
  }, [posts, activeTab]);

  const renderItem = useCallback(({ item: p }: { item: SearchPost }) => {
    const isStandard = !p.isRecipePost;

    if (isStandard) {
      return (
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.75}
          onPress={() => navigation.navigate("RecipeDetail", { postId: p.id })}
        >
          <View style={styles.avatarThumb}>
            {p.user.avatar ? (
              <Image source={{ uri: p.user.avatar }} style={styles.avatarImg} resizeMode="cover" />
            ) : (
              <Ionicons name="person" size={24} color="#d1d5db" />
            )}
          </View>
          <View style={styles.info}>
            <HighlightText text={p.user.name} highlight={query} style={styles.posterName} numberOfLines={1} />
            {!!p.description && (
              <HighlightText text={p.description} highlight={query} style={styles.caption} numberOfLines={1} />
            )}
          </View>
          <Ionicons name="chevron-forward" size={16} color="#d1d5db" />
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.75}
        onPress={() => navigation.navigate("RecipeDetail", { postId: p.id })}
      >
        <View style={styles.thumb}>
          {p.image ? (
            <Image source={{ uri: p.image }} style={styles.thumbImg} resizeMode="cover" />
          ) : (
            <View style={[styles.thumbImg, styles.thumbFallback]}>
              <Ionicons name="restaurant-outline" size={26} color="#9ca3af" />
            </View>
          )}
        </View>
        <View style={styles.info}>
          <HighlightText text={p.title ?? ""} highlight={query} style={styles.recipeTitle} numberOfLines={1} />
        </View>
        <Ionicons name="chevron-forward" size={16} color="#d1d5db" />
      </TouchableOpacity>
    );
  }, [query, navigation]);

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="arrow-back" size={24} color="#374151" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
          Results for <Text style={styles.headerQuery}>"{query}"</Text>
        </Text>
      </View>

      {/* Filter tabs */}
      <View style={styles.tabRow}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, activeTab === tab.key && styles.tabActive]}
            onPress={() => setTab(tab.key)}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BRAND} />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="search-outline" size={40} color="#d1d5db" />
          <Text style={styles.emptyText}>No results found</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  headerTitle: { flex: 1, fontSize: 15, color: "#6b7280" },
  headerQuery: { fontWeight: "700", color: "#1f2937" },

  tabRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: "#f1f5f9",
  },
  tabActive:     { backgroundColor: BRAND },
  tabText:       { fontSize: 13, fontWeight: "600", color: "#6b7280" },
  tabTextActive: { color: "#fff" },

  list:      { paddingBottom: 40 },
  separator: { height: 1, backgroundColor: "#f9fafb", marginHorizontal: 16 },
  center:    { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  emptyText: { fontSize: 15, color: "#9ca3af" },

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
    backgroundColor: "#f1f5f9",
  },
  thumbImg:     { width: 56, height: 56 },
  thumbFallback: { alignItems: "center", justifyContent: "center" },
  info:         { flex: 1 },
  posterName:   { fontSize: 14, fontWeight: "700", color: "#1f2937" },
  caption:      { fontSize: 13, color: "#4b5563", marginTop: 2 },
  recipeTitle:  { fontSize: 15, fontWeight: "600", color: "#1f2937" },
});

export default SearchAllPostsScreen;
