import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  TextInput,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect, NavigationProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import { RootStackParamList } from "../../navigation/types";
import { recipesApi, BookmarkedRecipe } from "../../api/recipesApi";
import { hainAlert } from "../../components/hainAlert";
import { matchesFoodSearch } from "../../utils/foodSearch";

const BRAND = "#1B4332";
const ORANGE = "#E8763A";

type TabKey = "official" | "ai";
const TABS: { key: TabKey; label: string }[] = [
  { key: "official", label: "HAIN" },
  { key: "ai", label: "AI Recipes" },
];

/**
 * History of the user's saved Hain library / AI-suggested recipes.
 * Reached from the Pantry tab (replaces the old notifications shortcut
 * there — Notifications is still reachable from the Feed tab).
 */
const SavedRecipesScreen = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const theme = useTheme();

  const [recipes, setRecipes] = useState<BookmarkedRecipe[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("official");
  const [query, setQuery] = useState("");
  const [unsavingId, setUnsavingId] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const data = await recipesApi.getBookmarkedRecipes();
      setRecipes(data);
    } catch {
      // Non-fatal — just show the empty state.
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Refetch every time the screen regains focus, so a save/unsave made
  // elsewhere (recipe detail screens) is always reflected here.
  useFocusEffect(
    useCallback(() => {
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const counts = useMemo(
    () => ({
      official: recipes.filter((r) => r.savedVia === "official").length,
      ai: recipes.filter((r) => r.savedVia === "ai").length,
    }),
    [recipes],
  );

  const visibleRecipes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes
      .filter((r) => r.savedVia === activeTab)
      .filter((r) => !q || matchesFoodSearch(r.title, q));
  }, [recipes, activeTab, query]);

  const handleUnsave = useCallback(async (recipe: BookmarkedRecipe) => {
    setUnsavingId(recipe.id);
    const previous = recipes;
    // Optimistic — the list updates immediately, no need to reopen the screen.
    setRecipes((prev) => prev.filter((r) => r.id !== recipe.id));
    try {
      await recipesApi.unbookmarkRecipe(recipe.id);
    } catch {
      setRecipes(previous);
      hainAlert("Error", "Could not remove this recipe. Try again.");
    } finally {
      setUnsavingId(null);
    }
  }, [recipes]);

  const openRecipe = (recipe: BookmarkedRecipe) => {
    navigation.navigate("Main", {
      screen: "FeedTab",
      params: { screen: "OfficialRecipeDetail", params: { recipeId: recipe.id, title: recipe.title } },
    } as any);
  };

  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-[#0f0f0f]" edges={["top"]}>
      {/* Header */}
      <View
        className="flex-row items-center px-4"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.border }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: theme.text }}>
          Saved Recipes
        </Text>
      </View>

      {/* Tabs */}
      <View className="flex-row px-4 pt-3 gap-2">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.8}
              className="px-4 py-2 rounded-full flex-row items-center"
              style={{ backgroundColor: isActive ? BRAND : theme.bgSubtle }}
            >
              <Text style={{ color: isActive ? "#fff" : theme.textSecondary, fontSize: 13, fontWeight: "700" }}>
                {tab.label}
              </Text>
              <View
                className="ml-1.5 rounded-full items-center justify-center"
                style={{ minWidth: 18, height: 18, paddingHorizontal: 4, backgroundColor: isActive ? "rgba(255,255,255,0.25)" : theme.bgMuted }}
              >
                <Text style={{ color: isActive ? "#fff" : theme.textMuted, fontSize: 11, fontWeight: "700" }}>
                  {counts[tab.key]}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Search */}
      <View className="px-4 pt-3 pb-1">
        <View
          className="flex-row items-center rounded-xl px-3"
          style={{ backgroundColor: theme.bgSubtle, height: 42 }}
        >
          <Ionicons name="search-outline" size={18} color={theme.textFaint} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search saved recipes"
            placeholderTextColor={theme.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, marginLeft: 8, color: theme.text, fontSize: 14 }}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")}>
              <Ionicons name="close-circle" size={18} color={theme.textFaint} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={BRAND} />
        </View>
      ) : visibleRecipes.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="bookmark-outline" size={44} color={theme.textFaint} />
          <Text style={{ color: theme.text, fontSize: 17, fontWeight: "700", marginTop: 14 }}>
            {query
              ? "No matching saved recipes"
              : activeTab === "ai"
                ? "No saved AI recipes yet"
                : "No saved Hain recipes yet"}
          </Text>
          <Text style={{ color: theme.textMuted, fontSize: 14, textAlign: "center", marginTop: 6, lineHeight: 20 }}>
            {query
              ? "Try a different search term."
              : "Tap the save icon on any recipe to keep it here."}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visibleRecipes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={() => load(true)} tintColor={BRAND} />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => openRecipe(item)}
              style={{
                backgroundColor: theme.bgCard,
                borderRadius: 16,
                padding: 10,
                borderWidth: 1,
                borderColor: theme.borderSubtle,
              }}
            >
              <View className="flex-row items-center">
                {item.image ? (
                  <Image source={{ uri: item.image }} style={{ width: 64, height: 64, borderRadius: 12 }} />
                ) : (
                  <View
                    style={{
                      width: 64, height: 64, borderRadius: 12,
                      backgroundColor: theme.bgSubtle, alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <Ionicons name="restaurant-outline" size={22} color={theme.textFaint} />
                  </View>
                )}
                <View className="flex-1 ml-3">
                  <Text numberOfLines={2} style={{ color: theme.text, fontSize: 15, fontWeight: "600" }}>
                    {item.title}
                  </Text>
                  <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 12, marginTop: 3 }}>
                    {[item.cuisine, item.region].filter(Boolean).join(" · ") || "Hain recipe"}
                  </Text>
                </View>
              </View>

              {/* Quick actions */}
              <View className="flex-row mt-3 gap-8">
                <TouchableOpacity
                  onPress={() => openRecipe(item)}
                  activeOpacity={0.8}
                  className="flex-1 flex-row items-center justify-center rounded-xl py-2.5"
                  style={{ backgroundColor: BRAND }}
                >
                  <Ionicons name="restaurant-outline" size={15} color="#fff" style={{ marginRight: 6 }} />
                  <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>Cook</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleUnsave(item)}
                  disabled={unsavingId === item.id}
                  activeOpacity={0.8}
                  className="flex-1 flex-row items-center justify-center rounded-xl py-2.5 border"
                  style={{ borderColor: ORANGE }}
                >
                  {unsavingId === item.id ? (
                    <ActivityIndicator size="small" color={ORANGE} />
                  ) : (
                    <>
                      <Ionicons name="bookmark" size={15} color={ORANGE} style={{ marginRight: 6 }} />
                      <Text style={{ color: ORANGE, fontSize: 13, fontWeight: "700" }}>Unsave</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
};

export default SavedRecipesScreen;
