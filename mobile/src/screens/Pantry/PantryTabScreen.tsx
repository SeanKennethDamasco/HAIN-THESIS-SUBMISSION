import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Animated,
  LayoutAnimation,
  UIManager,
  ActivityIndicator,
  RefreshControl,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import { useFabStore } from "../../store/fabStore";
import { usePantryStore } from "../../store/pantryStore";
import type { PantryItem, MealSuggestion } from "../../api/pantryApi";
import { feedApi, OfficialRecipe } from "../../api/feedApi";
import authApi from "../../api/authApi";

// Enable LayoutAnimation on Android
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ─── Types ───
const UNIT_OPTIONS = [
  "kg",
  "g",
  "ml",
  "L",
  "pcs",
  "cups",
  "tbsp",
  "tsp",
  "oz",
  "lbs",
] as const;
type UnitType = (typeof UNIT_OPTIONS)[number];

const VARIANT_OPTIONS = ["meat", "vegetable", "seafood", "condiments"] as const;
type VariantType = (typeof VARIANT_OPTIONS)[number];

const VARIANT_IMAGES: Record<VariantType, any> = {
  meat: require("../../../assets/images/meat.png"),
  vegetable: require("../../../assets/images/vegetable.png"),
  seafood: require("../../../assets/images/seafood.png"),
  condiments: require("../../../assets/images/condiments.png"),
};

const VARIANT_LABELS: Record<VariantType, string> = {
  meat: "Meat",
  vegetable: "Vegetable",
  seafood: "Seafood",
  condiments: "Condiments",
};

interface ShopListItem {
  id: string;
  name: string;
}

type TabType = "pantry" | "meals" | "shoplist";

const TABS = [
  { key: "pantry" as TabType, label: "My Pantry" },
  { key: "meals" as TabType, label: "Meals" },
  { key: "shoplist" as TabType, label: "Grocery" },
];

// Helper: get variant image from category string
const getVariantImage = (category: string | null) => {
  if (!category) return null;
  const key = category.toLowerCase() as VariantType;
  return VARIANT_IMAGES[key] || null;
};

// Helper: format date string for display
const formatDate = (dateStr: string | null) => {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

const PantryTabScreen = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const [activeTab, setActiveTab] = useState<TabType>("pantry");
  const [searchQuery, setSearchQuery] = useState("");
  const [recipeSearchResults, setRecipeSearchResults] = useState<OfficialRecipe[]>([]);
  const [isSearchingRecipes, setIsSearchingRecipes] = useState(false);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pantry store
  const {
    items: pantryItems,
    mealSuggestions,
    isLoading,
    isLoadingSuggestions,
    loadItems,
    addItem,
    removeItem,
    fetchMealSuggestions,
  } = usePantryStore();

  // Subscription limits state
  const [userTier, setUserTier] = useState<string>("free");
  const [limitsData, setLimitsData] = useState<{
    limits: Record<string, number | null>;
    usage: Record<string, number>;
  } | null>(null);

  // Derived: pantry limit indicator
  const pantryLimit = limitsData?.limits.pantry_items ?? (userTier === "free" ? 30 : null);
  const pantryUsed = pantryItems.length;
  const pantryPct = pantryLimit ? Math.min(pantryUsed / pantryLimit, 1) : 0;
  const pantryNearLimit = pantryPct >= 0.8;
  const pantryAtLimit = pantryLimit !== null && pantryUsed >= pantryLimit;

  // Derived: AI suggestion limit indicator
  const aiLimit = limitsData?.limits.ai_suggestions_per_week ?? (userTier === "free" ? 10 : null);
  const aiUsed = limitsData?.usage.ai_suggestions_this_week ?? 0;
  const aiPct = aiLimit ? Math.min(aiUsed / aiLimit, 1) : 0;
  const aiRemaining = aiLimit !== null ? Math.max(aiLimit - aiUsed, 0) : null;
  const aiNearLimit = aiPct >= 0.8;
  const aiAtLimit = aiLimit !== null && aiUsed >= aiLimit;

  // Load pantry items on mount
  useEffect(() => {
    loadItems();
    // Fetch subscription limits
    authApi.getLimits().then((data) => {
      setUserTier(data.tier);
      setLimitsData({ limits: data.limits, usage: data.usage });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Animated pill position
  const tabIndex = TABS.findIndex((t) => t.key === activeTab);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const tabWidth = tabBarWidth / TABS.length;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: tabIndex * tabWidth,
      useNativeDriver: true,
      friction: 8,
      tension: 70,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabIndex, tabWidth]);

  // Search effect — debounced API search for official recipes on Meals tab
  useEffect(() => {
    if (searchDebounce.current) clearTimeout(searchDebounce.current);

    if (activeTab !== "meals" || searchQuery.trim().length < 2) {
      setRecipeSearchResults([]);
      return;
    }

    searchDebounce.current = setTimeout(async () => {
      setIsSearchingRecipes(true);
      try {
        const res = await feedApi.search(searchQuery.trim());
        setRecipeSearchResults(res.officialRecipes || []);
      } catch {
        setRecipeSearchResults([]);
      } finally {
        setIsSearchingRecipes(false);
      }
    }, 400);

    return () => { if (searchDebounce.current) clearTimeout(searchDebounce.current); };
  }, [searchQuery, activeTab]);

  const switchTab = (tab: TabType) => {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(250, "easeInEaseOut", "opacity"),
    );
    setActiveTab(tab);
  };

  // Grocery list stays local
  const [shopListItems, setShopListItems] = useState<ShopListItem[]>([]);

  // Detail modal
  const [selectedItem, setSelectedItem] = useState<PantryItem | null>(null);
  const [showDetail, setShowDetail] = useState(false);

  // Add item modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemServings, setNewItemServings] = useState("");
  const [newItemQuantity, setNewItemQuantity] = useState("");
  const [newItemUnit, setNewItemUnit] = useState<UnitType>("kg");
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  const [newItemVariant, setNewItemVariant] = useState<VariantType>("meat");
  const [showVariantPicker, setShowVariantPicker] = useState(false);
  const [newItemBestBefore, setNewItemBestBefore] = useState("");
  const [bestBeforeDate, setBestBeforeDate] = useState(new Date());
  const [showBestBeforePicker, setShowBestBeforePicker] = useState(false);

  // Listen for center FAB press - only respond if RecipesTab is active
  const fabTrigger = useFabStore((s) => s.trigger);
  const fabActiveTab = useFabStore((s) => s.activeTab);
  useEffect(() => {
    if (fabTrigger > 0 && fabActiveTab === "RecipesTab") {
      setShowAddModal(true);
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab]);

  // Parse notes JSON
  const parseNotes = (item: PantryItem) => {
    try {
      if (item.notes) return JSON.parse(item.notes);
    } catch {}
    return {};
  };

  const handleRemoveItem = async (pantryId: string) => {
    try {
      await removeItem(pantryId);
      setShowDetail(false);
      setSelectedItem(null);
    } catch {
      Alert.alert("Error", "Failed to remove item");
    }
  };

  const handleRemoveShopItem = (id: string) => {
    setShopListItems((prev) => prev.filter((i) => i.id !== id));
  };

  const handleAddItem = async () => {
    if (!newItemName.trim()) {
      Alert.alert("Error", "Please enter an item name");
      return;
    }

    if (activeTab === "shoplist") {
      // Grocery list stays local
      setShopListItems((prev) => [
        ...prev,
        { id: Date.now().toString(), name: newItemName.trim() },
      ]);
    } else {
      // Add to pantry via API
      try {
        const notesObj: Record<string, string> = {};
        if (newItemServings) notesObj.servings = newItemServings;

        await addItem({
          name: newItemName.trim(),
          category: newItemVariant,
          quantity: newItemQuantity || undefined,
          unit: newItemQuantity ? newItemUnit : undefined,
          expiryDate: newItemBestBefore
            ? bestBeforeDate.toISOString().split("T")[0]
            : undefined,
          notes:
            Object.keys(notesObj).length > 0
              ? JSON.stringify(notesObj)
              : undefined,
        });
      } catch {
        Alert.alert("Error", "Failed to add item");
      }
    }

    setNewItemName("");
    setNewItemServings("");
    setNewItemQuantity("");
    setNewItemUnit("kg");
    setNewItemVariant("meat");
    setShowVariantPicker(false);
    setNewItemBestBefore("");
    setBestBeforeDate(new Date());
    setShowBestBeforePicker(false);
    setShowAddModal(false);
  };

  const openDetail = (item: PantryItem) => {
    setSelectedItem(item);
    setShowDetail(true);
  };

  // Helper to format display text for servings + quantity
  const formatItemInfo = (item: PantryItem) => {
    const parts: string[] = [];
    const meta = parseNotes(item);
    if (meta.servings)
      parts.push(`${meta.servings} serving${meta.servings === "1" ? "" : "s"}`);
    if (item.quantity && item.unit) parts.push(`${item.quantity} ${item.unit}`);
    else if (item.quantity) parts.push(String(item.quantity));
    return parts.join(" | ");
  };

  // ─── Filtered data ───
  const filteredPantryItems = searchQuery.trim()
    ? pantryItems.filter((item) =>
        item.ingredient_name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : pantryItems;

  const filteredMealSuggestions = searchQuery.trim()
    ? mealSuggestions.filter((m) =>
        m.name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : mealSuggestions;

  // ─── Render: Ingredient Grid Card (vertical 2-column) ───
  const renderIngredientGridCard = (item: PantryItem) => {
    const info = formatItemInfo(item);
    const variantImg = getVariantImage(item.category);
    return (
      <TouchableOpacity
        key={item.pantry_id}
        className="bg-white rounded-2xl border border-gray-200 p-3 mb-3"
        style={{ width: "48%" }}
        onPress={() => openDetail(item)}
      >
        <View className="w-full h-24 bg-gray-100 rounded-xl mb-2 justify-center items-center overflow-hidden">
          {variantImg ? (
            <Image
              source={variantImg}
              style={{ width: 64, height: 64 }}
              resizeMode="contain"
            />
          ) : (
            <Ionicons name="fast-food-outline" size={40} color="#194132" />
          )}
        </View>
        <Text className="text-sm font-bold text-gray-800">
          {item.ingredient_name}
        </Text>
        {info ? <Text className="text-xs text-gray-500">{info}</Text> : null}
        <View className="flex-row items-center mt-1">
          <Ionicons name="calendar-outline" size={10} color="#6b7280" />
          <Text className="text-xs text-gray-500 ml-1">
            Added: {formatDate(item.created_at) || "N/A"}
          </Text>
        </View>
        {item.expiry_date && (
          <View className="flex-row items-center mt-0.5">
            <Ionicons name="warning-outline" size={10} color="#f59e0b" />
            <Text className="text-xs text-amber-600 ml-1">
              Best before: {formatDate(item.expiry_date)}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  // ─── Tab: My Pantry ───
  const renderMyPantry = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
    >
      {isLoading && pantryItems.length === 0 ? (
        <View className="items-center  justify-center py-16">
          <ActivityIndicator size="large" color="#194132" />
          <Text className="text-sm text-gray-400 mt-3">Loading pantry...</Text>
        </View>
      ) : (
        <>
          {/* Ingredients Section */}
          <View className="px-5 mt-4">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-gray-800">
                Ingredients
              </Text>
              <Text className="text-sm text-gray-500">
                {pantryItems.length} items
              </Text>
            </View>

            {/* Pantry limit indicator */}
            {pantryLimit !== null && (
              <View style={{ marginBottom: 14 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 5 }}>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: pantryAtLimit ? "#ef4444" : pantryNearLimit ? "#d97706" : "#6b7280" }}>
                    {pantryAtLimit
                      ? "Pantry full — upgrade to add more"
                      : `${pantryUsed} / ${pantryLimit} pantry slots used`}
                  </Text>
                  {userTier === "free" && (
                    <View style={{ backgroundColor: "#fef3c7", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
                      <Text style={{ fontSize: 10, color: "#92400e", fontWeight: "700", letterSpacing: 0.5 }}>FREE PLAN</Text>
                    </View>
                  )}
                </View>
                <View style={{ height: 5, backgroundColor: "#e5e7eb", borderRadius: 99, overflow: "hidden" }}>
                  <View
                    style={{
                      height: 5,
                      width: `${pantryPct * 100}%` as any,
                      backgroundColor: pantryAtLimit ? "#ef4444" : pantryNearLimit ? "#f59e0b" : "#194132",
                      borderRadius: 99,
                    }}
                  />
                </View>
              </View>
            )}
            {filteredPantryItems.length > 0 ? (
              <View
                className="flex-row flex-wrap"
                style={{ justifyContent: "space-between" }}
              >
                {filteredPantryItems.map(renderIngredientGridCard)}
              </View>
            ) : (
              <View className="bg-gray-50 rounded-xl p-6 items-center">
                <Text className="text-sm text-gray-400">
                  {searchQuery.trim() ? `No ingredients matching "${searchQuery}"` : "No ingredients added yet"}
                </Text>
              </View>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );

  // ─── Tab: Meals ───
  const onRefreshMeals = async () => {
    await fetchMealSuggestions();
    // Refresh usage counts after a suggestion call
    authApi.getLimits().then((data) => {
      setUserTier(data.tier);
      setLimitsData({ limits: data.limits, usage: data.usage });
    }).catch(() => {});
  };

  const renderMeals = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
      refreshControl={
        <RefreshControl
          refreshing={isLoadingSuggestions}
          onRefresh={onRefreshMeals}
          tintColor="#194132"
          colors={["#194132"]}
        />
      }
    >
      <View className="px-5 mt-4">
        <Text className="text-base font-bold text-gray-800">
          Suggested Meals
        </Text>
        <Text className="text-sm text-gray-500 mb-3">
          {pantryItems.length > 0
            ? "Based on your pantry ingredients"
            : "Discover popular Filipino recipes"}
        </Text>

        {/* AI suggestions usage card - always visible */}
        {aiLimit === null ? (
          <View
            style={{
              backgroundColor: "#f0fdf4",
              borderRadius: 12,
              padding: 12,
              marginBottom: 14,
              borderWidth: 1,
              borderColor: "#bbf7d0",
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Ionicons name="flash" size={14} color="#194132" />
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#111827" }}>
              Unlimited AI suggestions
            </Text>
            <View style={{ marginLeft: "auto" as any, backgroundColor: "#194132", borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ fontSize: 10, fontWeight: "700", color: "#fff" }}>PRO</Text>
            </View>
          </View>
        ) : (
          <View
            style={{
              backgroundColor: aiAtLimit ? "#fef2f2" : aiNearLimit ? "#fffbeb" : "#f0fdf4",
              borderRadius: 12,
              padding: 12,
              marginBottom: 14,
              borderWidth: 1,
              borderColor: aiAtLimit ? "#fecaca" : aiNearLimit ? "#fde68a" : "#bbf7d0",
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons
                  name="flash"
                  size={14}
                  color={aiAtLimit ? "#ef4444" : aiNearLimit ? "#f59e0b" : "#194132"}
                />
                <Text style={{ fontSize: 13, fontWeight: "600", color: aiAtLimit ? "#ef4444" : "#111827" }}>
                  {aiAtLimit
                    ? "Weekly limit reached"
                    : `${aiRemaining} AI suggestion${aiRemaining !== 1 ? "s" : ""} left`}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: "#6b7280" }}>
                {aiUsed}/{aiLimit} this week
              </Text>
            </View>
            <View style={{ height: 5, backgroundColor: "#e5e7eb", borderRadius: 99, overflow: "hidden" }}>
              <View
                style={{
                  height: 5,
                  width: `${aiPct * 100}%` as any,
                  backgroundColor: aiAtLimit ? "#ef4444" : aiNearLimit ? "#f59e0b" : "#194132",
                  borderRadius: 99,
                }}
              />
            </View>
            {aiAtLimit && (
              <Text style={{ fontSize: 11, color: "#ef4444", marginTop: 6 }}>
                Upgrade to Pro for unlimited AI suggestions
              </Text>
            )}
          </View>
        )}

        {filteredMealSuggestions.length > 0 ? (
          filteredMealSuggestions.map((meal, index) => (
            <TouchableOpacity
              key={`${meal.name}-${index}`}
              activeOpacity={0.9}
              className="mb-4"
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.18,
                shadowRadius: 1,
                elevation: 8,
                borderRadius: 24,
              }}
              onPress={() =>
                navigation.navigate("SuggestionDetail", {
                  name: meal.name,
                  description: meal.description,
                  food_image: meal.food_image,
                  cooking_time: meal.cooking_time,
                  servings: meal.servings || 4,
                  region: meal.region,
                  matched_ingredients: meal.matched_ingredients,
                  missing_ingredients: meal.missing_ingredients,
                  similarity_score: meal.similarity_score,
                  ingredients: meal.ingredients || [],
                  instructions: meal.instructions || [],
                })
              }
            >
              <View
                key={`${meal.name}-${index}`}
                className="bg-white  rounded-2xl border border-gray-200 mb-4 overflow-hidden "
                style={{
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: 0.25,
                  shadowRadius: 4.65,
                  elevation: 6,
                }}
              >
                {meal.food_image ? (
                  <Image
                    source={{ uri: meal.food_image }}
                    className="w-full h-40"
                    resizeMode="cover"
                  />
                ) : (
                  <View className="w-full h-32 bg-gray-100 justify-center items-center">
                    <Ionicons
                      name="restaurant-outline"
                      size={48}
                      color="#194132"
                    />
                  </View>
                )}
                <View className="p-4">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-base font-bold text-gray-800 flex-1">
                      {meal.name}
                    </Text>
                    {meal.similarity_score != null && (
                      <View className="bg-blue-50 rounded-full px-2 py-0.5 ml-2">
                        <Text className="text-xs text-blue-700 font-medium">
                          {meal.similarity_score}%
                        </Text>
                      </View>
                    )}

                    <View className="bg-blue-50 rounded-full px-2 py-0.5 ml-2">
                      <Text className="text-xs text-blue-700 font-medium">
                        {meal.region}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-sm text-gray-600 mt-1">
                    {meal.description}
                  </Text>

                  {/* Difficulty & Cooking Time badges */}
                  <View className="flex-row mt-2">
                    {meal.difficulty ? (
                      <View className="bg-purple-50 rounded-full px-3 py-1 mr-2">
                        <Text className="text-xs text-purple-700 font-medium">
                          {meal.difficulty}
                        </Text>
                      </View>
                    ) : null}
                    {meal.cooking_time ? (
                      <View className="bg-blue-50 rounded-full px-3 py-1">
                        <Text className="text-xs text-blue-700 font-medium">
                          {meal.cooking_time}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Matched ingredients (green) */}
                  {meal.matched_ingredients &&
                    meal.matched_ingredients.length > 0 && (
                      <View className="mt-2">
                        <Text className="text-xs text-gray-500 mb-1">
                          You have:
                        </Text>
                        <View className="flex-row flex-wrap">
                          {meal.matched_ingredients.map((ing, i) => (
                            <View
                              key={`matched-${ing}-${i}`}
                              className="bg-green-50 rounded-full px-3 py-1 mr-2 mb-1"
                            >
                              <Text className="text-xs text-green-800 font-medium">
                                {ing}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}

                  {/* Missing ingredients (amber) */}
                  {meal.missing_ingredients &&
                    meal.missing_ingredients.length > 0 && (
                      <View className="mt-2">
                        <Text className="text-xs text-gray-500 mb-1">
                          You need:
                        </Text>
                        <View className="flex-row flex-wrap">
                          {meal.missing_ingredients.map((ing, i) => (
                            <View
                              key={`missing-${ing}-${i}`}
                              className="bg-amber-50 rounded-full px-3 py-1 mr-2 mb-1"
                            >
                              <Text className="text-xs text-amber-700 font-medium">
                                {ing}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}
                </View>
              </View>
            </TouchableOpacity>
          ))
        ) : !isLoadingSuggestions && !searchQuery.trim() ? (
          <View className="items-center justify-center py-16">
            <Ionicons name="sparkles-outline" size={64} color="#d1d5db" />
            <Text className="text-base text-gray-400 mt-4 text-center px-8">
              Pull down to get AI-powered meal suggestions based on your pantry
            </Text>
          </View>
        ) : null}

        {/* ── Official recipe search results ── */}
        {searchQuery.trim().length >= 2 && (
          <View className="mt-4">
            <View className="flex-row items-center mb-3">
              <Ionicons name="search-outline" size={14} color="#6b7280" style={{ marginRight: 6 }} />
              <Text className="text-sm font-bold text-gray-700">
                Recipe Search Results
              </Text>
              {isSearchingRecipes && (
                <ActivityIndicator size="small" color="#194132" style={{ marginLeft: 8 }} />
              )}
            </View>

            {!isSearchingRecipes && recipeSearchResults.length === 0 && (
              <View className="bg-gray-50 rounded-xl p-6 items-center">
                <Text className="text-sm text-gray-400 text-center">
                  No recipes found for &quot;{searchQuery}&quot;
                </Text>
              </View>
            )}

            {recipeSearchResults.map((recipe) => (
              <TouchableOpacity
                key={recipe.id}
                activeOpacity={0.9}
                className="bg-white rounded-2xl border border-gray-200 mb-4 overflow-hidden"
                style={{ shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 }}
                onPress={() =>
                  navigation.navigate("Main" as any, {
                    screen: "FeedTab",
                    params: { screen: "OfficialRecipeDetail", params: { recipeId: recipe.id, title: recipe.title } },
                  })
                }
              >
                {recipe.image ? (
                  <Image source={{ uri: recipe.image }} className="w-full h-40" resizeMode="cover" />
                ) : (
                  <View className="w-full h-32 bg-gray-100 justify-center items-center">
                    <Ionicons name="restaurant-outline" size={48} color="#194132" />
                  </View>
                )}
                <View className="p-4">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-base font-bold text-gray-800 flex-1">{recipe.title}</Text>
                    <View className="bg-green-50 rounded-full px-2 py-0.5 ml-2">
                      <Text className="text-xs text-green-700 font-medium">Official</Text>
                    </View>
                  </View>
                  {recipe.region ? (
                    <Text className="text-xs text-gray-400 mt-0.5">{recipe.cuisine} · {recipe.region}</Text>
                  ) : null}
                  <View className="flex-row mt-2 gap-2">
                    {recipe.cookingTime ? (
                      <View className="bg-blue-50 rounded-full px-3 py-1">
                        <Text className="text-xs text-blue-700 font-medium">{recipe.cookingTime}</Text>
                      </View>
                    ) : null}
                    {recipe.servings ? (
                      <View className="bg-gray-100 rounded-full px-3 py-1">
                        <Text className="text-xs text-gray-600 font-medium">{recipe.servings} servings</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );

  // ─── Tab: Grocery ───
  const renderShopList = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
    >
      <View className="px-5 mt-4">
        <Text className="text-base font-bold text-gray-800 mb-3">
          Grocery List
        </Text>
        {shopListItems.length > 0 ? (
          shopListItems.map((item) => (
            <View
              key={item.id}
              className="flex-row items-center bg-white rounded-xl border border-gray-200 p-4 mb-3"
            >
              <TouchableOpacity
                className="w-6 h-6 rounded border-2 border-gray-300 mr-3 justify-center items-center"
                onPress={() => handleRemoveShopItem(item.id)}
              >
                <Ionicons name="checkmark" size={14} color="transparent" />
              </TouchableOpacity>
              <Text className="flex-1 text-base text-gray-800">
                {item.name}
              </Text>
              <TouchableOpacity onPress={() => handleRemoveShopItem(item.id)}>
                <Ionicons name="trash-outline" size={18} color="#ef4444" />
              </TouchableOpacity>
            </View>
          ))
        ) : (
          <View className="items-center justify-center py-16">
            <Ionicons name="cart-outline" size={64} color="#d1d5db" />
            <Text className="text-base text-gray-400 mt-4 text-center">
              Your grocery list is empty
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* ─── Header ─── */}
      <View className="px-6 pt-2 pb-1">
        {/* Top Row: Title + Icons */}
        <View className="flex-row items-center justify-between mb-3">
          <Text className="text-3xl font-bold text-[#194132]">Pantry</Text>
          <View className="flex-row items-center gap-4">
            <TouchableOpacity>
              <Ionicons
                name="notifications-outline"
                size={24}
                color="#374151"
              />
            </TouchableOpacity>
            <TouchableOpacity>
              <Ionicons name="mail-outline" size={24} color="#374151" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Search Row */}
        <View className="flex-row items-center gap-3">
          <View className="flex-1 flex-row items-center bg-gray-100 rounded-xl px-3 h-11">
            <Ionicons name="search-outline" size={18} color="#9ca3af" />
            <TextInput
              className="flex-1 ml-2 text-sm text-gray-800"
              placeholder="Search items"
              placeholderTextColor="#9ca3af"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          <TouchableOpacity className="bg-primary-800 w-11 h-11 rounded-xl justify-center items-center">
            <Ionicons name="options-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      {/* ─── Tab Switcher ─── */}
      <View
        className="mx-5 rounded-2xl overflow-hidden mb-4 mt-3"
        style={{ backgroundColor: "#9CB5A5" }}
        onLayout={(e) => setTabBarWidth(e.nativeEvent.layout.width)}
      >
        {/* Animated sliding pill */}
        {tabBarWidth > 0 && (
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              width: tabWidth,
              borderRadius: 15,
              backgroundColor: "#2D5A45",
              transform: [{ translateX: slideAnim }],
            }}
          />
        )}
        <View className="flex-row">
          {TABS.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              className="flex-1 py-3 items-center"
              activeOpacity={0.7}
              onPress={() => switchTab(tab.key)}
            >
              <Text className="text-sm font-semibold text-white">
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* ─── Tab Content ─── */}
      {activeTab === "pantry" && renderMyPantry()}
      {activeTab === "meals" && renderMeals()}
      {activeTab === "shoplist" && renderShopList()}

      {/* ─── Item Detail Modal ─── */}
      <Modal visible={showDetail} transparent animationType="fade">
        <TouchableOpacity
          className="flex-1 bg-black/40 justify-center items-center"
          activeOpacity={1}
          onPress={() => setShowDetail(false)}
        >
          <View
            className="bg-white rounded-2xl w-80 p-5"
            onStartShouldSetResponder={() => true}
          >
            {selectedItem && (
              <>
                {/* Close Button */}
                <TouchableOpacity
                  className="absolute top-3 right-3 z-10"
                  onPress={() => setShowDetail(false)}
                >
                  <Ionicons name="close" size={24} color="#374151" />
                </TouchableOpacity>

                {/* Item Image */}
                <View className="w-full h-32 bg-gray-100 rounded-xl mb-4 justify-center items-center overflow-hidden">
                  {getVariantImage(selectedItem.category) ? (
                    <Image
                      source={getVariantImage(selectedItem.category)!}
                      style={{ width: 80, height: 80 }}
                      resizeMode="contain"
                    />
                  ) : (
                    <Ionicons
                      name="fast-food-outline"
                      size={48}
                      color="#194132"
                    />
                  )}
                </View>

                {/* Item Info */}
                <Text className="text-xl font-bold text-gray-800 mb-1">
                  {selectedItem.ingredient_name}
                </Text>

                {parseNotes(selectedItem).servings && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons name="flame-outline" size={14} color="#6b7280" />
                    <Text className="text-sm text-gray-600 ml-1">
                      {parseNotes(selectedItem).servings} serving
                      {parseNotes(selectedItem).servings === "1" ? "" : "s"}
                    </Text>
                  </View>
                )}

                {selectedItem.quantity && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons name="scale-outline" size={14} color="#6b7280" />
                    <Text className="text-sm text-gray-600 ml-1">
                      {selectedItem.quantity} {selectedItem.unit || ""}
                    </Text>
                  </View>
                )}

                {selectedItem.expiry_date && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons name="warning" size={14} color="#f59e0b" />
                    <Text className="text-sm text-gray-600 ml-1">
                      Best before: {formatDate(selectedItem.expiry_date)}
                    </Text>
                  </View>
                )}

                <View className="flex-row items-center mb-4">
                  <Ionicons name="calendar-outline" size={14} color="#6b7280" />
                  <Text className="text-sm text-gray-600 ml-1">
                    Added {formatDate(selectedItem.created_at) || "N/A"}
                  </Text>
                </View>

                {/* Remove Button */}
                <TouchableOpacity
                  className="bg-amber-500 rounded-xl py-3 items-center"
                  onPress={() => handleRemoveItem(selectedItem.pantry_id)}
                >
                  <Text className="text-white text-base font-semibold">
                    Remove
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ─── Add Item Modal (Full Screen) ─── */}
      <Modal visible={showAddModal} animationType="slide">
        <View
          className="flex-1 bg-white"
          style={{ paddingTop: Platform.OS === "ios" ? 60 : 40 }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            className="flex-1"
          >
            {/* Modal Header */}
            <View className="px-6 pb-5 border-b border-gray-100">
              <TouchableOpacity
                onPress={() => setShowAddModal(false)}
                hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                style={{ alignSelf: "flex-start", marginBottom: 16 }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: "#f3f4f6",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Ionicons name="close" size={20} color="#374151" />
                </View>
              </TouchableOpacity>
              <Text style={{ fontSize: 26, fontWeight: "700", color: "#111827" }}>
                {activeTab === "shoplist" ? "Add to Grocery" : "Add to Pantry"}
              </Text>
              <Text style={{ fontSize: 15, color: "#6b7280", marginTop: 4 }}>
                {activeTab === "shoplist"
                  ? "Add an item to your grocery list."
                  : "Add an ingredient to your pantry."}
              </Text>
            </View>

            <ScrollView
              className="flex-1 px-6 pt-6"
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Item Name */}
              <View className="mb-6">
                <View className="flex-row items-center mb-2">
                  <Ionicons name="restaurant-outline" size={18} color="#194132" style={{ marginRight: 7 }} />
                  <Text style={{ fontSize: 16, fontWeight: "600", color: "#111827" }}>
                    Ingredient Name
                  </Text>
                </View>
                <TextInput
                  style={{
                    backgroundColor: "#f9fafb",
                    borderRadius: 14,
                    borderWidth: 1.5,
                    borderColor: "#e5e7eb",
                    paddingHorizontal: 16,
                    height: 56,
                    fontSize: 16,
                    color: "#111827",
                  }}
                  placeholder="e.g. Chicken, Carrots, Rice"
                  placeholderTextColor="#9ca3af"
                  value={newItemName}
                  onChangeText={setNewItemName}
                  autoFocus
                />
              </View>

              {activeTab !== "shoplist" && (
                <>
                  {/* Quantity + Unit */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons name="scale-outline" size={18} color="#194132" style={{ marginRight: 7 }} />
                      <Text style={{ fontSize: 16, fontWeight: "600", color: "#111827" }}>
                        Quantity
                      </Text>
                    </View>
                    <View className="flex-row gap-3">
                      <TextInput
                        style={{
                          flex: 1,
                          backgroundColor: "#f9fafb",
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: "#e5e7eb",
                          paddingHorizontal: 16,
                          height: 56,
                          fontSize: 16,
                          color: "#111827",
                        }}
                        placeholder="e.g. 500"
                        placeholderTextColor="#9ca3af"
                        value={newItemQuantity}
                        onChangeText={setNewItemQuantity}
                        keyboardType="numeric"
                      />
                      <TouchableOpacity
                        style={{
                          width: 110,
                          backgroundColor: "#f9fafb",
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: "#e5e7eb",
                          paddingHorizontal: 14,
                          height: 56,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                        onPress={() => setShowUnitPicker(!showUnitPicker)}
                      >
                        <Text style={{ fontSize: 16, color: "#111827" }}>{newItemUnit}</Text>
                        <Ionicons
                          name={showUnitPicker ? "chevron-up" : "chevron-down"}
                          size={18}
                          color="#6b7280"
                        />
                      </TouchableOpacity>
                    </View>

                    {showUnitPicker && (
                      <View
                        style={{
                          backgroundColor: "#fff",
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: "#e5e7eb",
                          marginTop: 8,
                          overflow: "hidden",
                        }}
                      >
                        {UNIT_OPTIONS.map((unit) => (
                          <TouchableOpacity
                            key={unit}
                            style={{
                              paddingHorizontal: 16,
                              paddingVertical: 14,
                              borderBottomWidth: 1,
                              borderBottomColor: "#f3f4f6",
                              backgroundColor: newItemUnit === unit ? "#f0fdf4" : "#fff",
                            }}
                            onPress={() => {
                              setNewItemUnit(unit);
                              setShowUnitPicker(false);
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 16,
                                color: newItemUnit === unit ? "#194132" : "#374151",
                                fontWeight: newItemUnit === unit ? "600" : "400",
                              }}
                            >
                              {unit}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* Best Before */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons name="calendar-outline" size={18} color="#194132" style={{ marginRight: 7 }} />
                      <Text style={{ fontSize: 16, fontWeight: "600", color: "#111827" }}>
                        Best Before
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={{
                        backgroundColor: "#f9fafb",
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: "#e5e7eb",
                        paddingHorizontal: 16,
                        height: 56,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                      onPress={() => setShowBestBeforePicker(true)}
                    >
                      <Text style={{ fontSize: 16, color: newItemBestBefore ? "#111827" : "#9ca3af" }}>
                        {newItemBestBefore || "Select date"}
                      </Text>
                      <Ionicons name="calendar-outline" size={22} color="#6b7280" />
                    </TouchableOpacity>
                  </View>

                  {/* Best Before Date Picker Modal (iOS) / inline (Android) */}
                  {showBestBeforePicker && Platform.OS === "android" && (
                    <DateTimePicker
                      value={bestBeforeDate}
                      mode="date"
                      minimumDate={new Date()}
                      onChange={(_e, date) => {
                        setShowBestBeforePicker(false);
                        if (date) {
                          setBestBeforeDate(date);
                          setNewItemBestBefore(
                            date.toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            }),
                          );
                        }
                      }}
                    />
                  )}

                  {/* Category Dropdown */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons name="grid-outline" size={18} color="#194132" style={{ marginRight: 7 }} />
                      <Text style={{ fontSize: 16, fontWeight: "600", color: "#111827" }}>
                        Category
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={{
                        backgroundColor: "#f9fafb",
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: "#e5e7eb",
                        paddingHorizontal: 16,
                        height: 56,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                      onPress={() => setShowVariantPicker(!showVariantPicker)}
                    >
                      <View className="flex-row items-center">
                        <Image
                          source={VARIANT_IMAGES[newItemVariant]}
                          style={{ width: 26, height: 26, marginRight: 12 }}
                          resizeMode="contain"
                        />
                        <Text style={{ fontSize: 16, color: "#111827" }}>
                          {VARIANT_LABELS[newItemVariant]}
                        </Text>
                      </View>
                      <Ionicons
                        name={showVariantPicker ? "chevron-up" : "chevron-down"}
                        size={18}
                        color="#6b7280"
                      />
                    </TouchableOpacity>

                    {showVariantPicker && (
                      <View
                        style={{
                          backgroundColor: "#fff",
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: "#e5e7eb",
                          marginTop: 8,
                          overflow: "hidden",
                        }}
                      >
                        {VARIANT_OPTIONS.map((v) => (
                          <TouchableOpacity
                            key={v}
                            style={{
                              paddingHorizontal: 16,
                              paddingVertical: 14,
                              borderBottomWidth: 1,
                              borderBottomColor: "#f3f4f6",
                              flexDirection: "row",
                              alignItems: "center",
                              backgroundColor: newItemVariant === v ? "#f0fdf4" : "#fff",
                            }}
                            onPress={() => {
                              setNewItemVariant(v);
                              setShowVariantPicker(false);
                            }}
                          >
                            <Image
                              source={VARIANT_IMAGES[v]}
                              style={{ width: 26, height: 26, marginRight: 12 }}
                              resizeMode="contain"
                            />
                            <Text
                              style={{
                                fontSize: 16,
                                color: newItemVariant === v ? "#194132" : "#374151",
                                fontWeight: newItemVariant === v ? "600" : "400",
                              }}
                            >
                              {VARIANT_LABELS[v]}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                </>
              )}

              <View style={{ height: 120 }} />
            </ScrollView>

            {/* Fixed Bottom Button */}
            <View
              style={{
                paddingHorizontal: 24,
                paddingBottom: Platform.OS === "ios" ? 36 : 24,
                paddingTop: 16,
                borderTopWidth: 1,
                borderTopColor: "#f3f4f6",
              }}
            >
              <TouchableOpacity
                style={{
                  backgroundColor: "#194132",
                  borderRadius: 16,
                  paddingVertical: 18,
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 8,
                }}
                onPress={handleAddItem}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="add-circle-outline" size={22} color="#fff" />
                    <Text style={{ color: "#fff", fontSize: 17, fontWeight: "700" }}>
                      Add Item
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>

          {/* iOS Best Before Date Picker - nested Modal */}
          {Platform.OS === "ios" && (
            <Modal
              visible={showBestBeforePicker}
              transparent
              animationType="slide"
            >
              <View
                style={{
                  flex: 1,
                  justifyContent: "flex-end",
                  backgroundColor: "rgba(0,0,0,0.3)",
                }}
              >
                <TouchableOpacity
                  style={{ flex: 1 }}
                  activeOpacity={1}
                  onPress={() => setShowBestBeforePicker(false)}
                />
                <View
                  style={{
                    backgroundColor: "#fff",
                    borderTopLeftRadius: 16,
                    borderTopRightRadius: 16,
                    paddingBottom: 30,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingHorizontal: 20,
                      paddingVertical: 12,
                      borderBottomWidth: 1,
                      borderBottomColor: "#e5e7eb",
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => setShowBestBeforePicker(false)}
                    >
                      <Text style={{ fontSize: 16, color: "#6b7280" }}>
                        Cancel
                      </Text>
                    </TouchableOpacity>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: "600",
                        color: "#1f2937",
                      }}
                    >
                      Best Before
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setNewItemBestBefore(
                          bestBeforeDate.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          }),
                        );
                        setShowBestBeforePicker(false);
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: "#194132",
                        }}
                      >
                        Done
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <DateTimePicker
                    value={bestBeforeDate}
                    mode="date"
                    display="spinner"
                    minimumDate={new Date()}
                    textColor="#000000"
                    themeVariant="light"
                    onChange={(_e, date) => {
                      if (date) setBestBeforeDate(date);
                    }}
                    style={{ alignSelf: "center" }}
                  />
                </View>
              </View>
            </Modal>
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default PantryTabScreen;
