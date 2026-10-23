import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { feedApi, OfficialRecipe } from "../../api/feedApi";
import { SkeletonList } from "../../components/Skeleton";

const BRAND      = "#1B4332";
const BRAND_LIGHT = "#e8f5f0";
const ACCENT     = "#D97706";

type Nav   = NativeStackNavigationProp<FeedStackParamList>;
type Route = RouteProp<FeedStackParamList, "SearchAllHain">;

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

const SearchAllHainScreen = () => {
  const navigation = useNavigation<Nav>();
  const { params } = useRoute<Route>();
  const query = params.query;

  const [recipes, setRecipes]   = useState<OfficialRecipe[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [activeCuisine, setCuisine] = useState<string>("all");

  useEffect(() => {
    feedApi.search(query)
      .then((data) => setRecipes(data.officialRecipes))
      .catch(() => setRecipes([]))
      .finally(() => setLoading(false));
  }, [query]);

  // Derive unique cuisine types from results
  const cuisineTabs = useMemo(() => {
    const seen = new Set<string>();
    const types: string[] = [];
    for (const r of recipes) {
      const c = r.cuisine?.trim();
      if (c && !seen.has(c)) {
        seen.add(c);
        types.push(c);
      }
    }
    return types;
  }, [recipes]);

  const filtered = useMemo(() => {
    if (activeCuisine === "all") return recipes;
    return recipes.filter((r) => r.cuisine?.trim() === activeCuisine);
  }, [recipes, activeCuisine]);

  const renderItem = useCallback(({ item: r }: { item: OfficialRecipe }) => (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.75}
      onPress={() => navigation.navigate("OfficialRecipeDetail", { recipeId: r.id, title: r.title })}
    >
      <View style={[styles.thumb, { backgroundColor: BRAND_LIGHT }]}>
        {r.image ? (
          <Image source={{ uri: r.image }} style={styles.thumbImg} resizeMode="cover" />
        ) : (
          <View style={[styles.thumbImg, { alignItems: "center", justifyContent: "center" }]}>
            <Ionicons name="leaf-outline" size={26} color={BRAND} />
          </View>
        )}
      </View>
      <View style={styles.info}>
        <HighlightText text={r.title} highlight={query} style={styles.recipeTitle} numberOfLines={1} />
        {(r.cuisine || r.region) ? (
          <Text style={styles.sub} numberOfLines={1}>
            {[r.cuisine, r.region].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        {r.cookingTime ? (
          <View style={styles.metaRow}>
            <Ionicons name="time-outline" size={12} color="#9ca3af" />
            <Text style={styles.metaText}>{r.cookingTime}</Text>
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color="#d1d5db" />
    </TouchableOpacity>
  ), [query, navigation]);

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="arrow-back" size={24} color="#374151" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
          HAIN Library · <Text style={styles.headerQuery}>"{query}"</Text>
        </Text>
      </View>

      {/* Cuisine filter tabs */}
      {!isLoading && cuisineTabs.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabScroll}
          contentContainerStyle={styles.tabRow}
        >
          <TouchableOpacity
            style={[styles.tab, activeCuisine === "all" && styles.tabActive]}
            onPress={() => setCuisine("all")}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabText, activeCuisine === "all" && styles.tabTextActive]}>All</Text>
          </TouchableOpacity>
          {cuisineTabs.map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.tab, activeCuisine === c && styles.tabActive]}
              onPress={() => setCuisine(c)}
              activeOpacity={0.7}
            >
              <Text style={[styles.tabText, activeCuisine === c && styles.tabTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      <View style={styles.tabBorder} />

      {isLoading ? (
        <SkeletonList count={8} avatar={56} square padding={16} />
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

  tabScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  tabRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  tabBorder: { height: 1, backgroundColor: "#f1f5f9" },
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
  thumb:     { width: 56, height: 56, borderRadius: 10, overflow: "hidden" },
  thumbImg:  { width: 56, height: 56 },
  info:      { flex: 1 },
  recipeTitle: { fontSize: 15, fontWeight: "600", color: "#1f2937" },
  sub:       { fontSize: 13, color: "#9ca3af", marginTop: 2 },
  metaRow:   { flexDirection: "row", alignItems: "center", marginTop: 3, gap: 3 },
  metaText:  { fontSize: 12, color: "#9ca3af" },
});

export default SearchAllHainScreen;
