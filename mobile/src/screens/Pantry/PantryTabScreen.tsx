import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  Image,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Animated,
  PanResponder,
  StyleSheet,
  LayoutAnimation,
  UIManager,
  ActivityIndicator,
  RefreshControl,
  Keyboard,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import { useFabStore } from "../../store/fabStore";
import { usePantryStore } from "../../store/pantryStore";
import type { PantryItem, MealSuggestion } from "../../api/pantryApi";
import { feedApi, OfficialRecipe } from "../../api/feedApi";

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

// ─── Grocery Folder Types ───
type MCIcon = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

type GroceryCategory = {
  label: string;
  icon: MCIcon;
  iconBg: string;
  iconColor: string;
};

const FOLDER_ICON_BG = "rgba(194, 98, 42, 0.12)";
const FOLDER_ICON_COLOR = "#c2622a";

const GROCERY_CATEGORIES: GroceryCategory[] = [
  { label: "Meat & Poultry",      icon: "food-steak",            iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Vegetables",          icon: "tomato",                iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Seafood",             icon: "fish",                  iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Bakery & Grains",     icon: "baguette",              iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Dairy",               icon: "cheese",                iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Meals & Recipes",     icon: "silverware-fork-knife", iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Condiments & Sauces", icon: "bottle-tonic",          iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "Shop",                icon: "store",                 iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
  { label: "No Category",         icon: "silverware-fork-knife", iconBg: FOLDER_ICON_BG, iconColor: FOLDER_ICON_COLOR },
];

type GroceryFolder = {
  id: string;
  name: string;
  itemCount: number;
  category: string;
  icon: MCIcon;
  iconBg: string;
  iconColor: string;
};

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

// ─── Swipeable Folder Card ───────────────────────────────────────────────────

const DELETE_THRESHOLD = 0.5; // 50% swipe triggers auto-delete

const SwipeableFolderCard: React.FC<{
  item: GroceryFolder;
  onPress: () => void;
  onDelete: () => void;
}> = ({ item, onPress, onDelete }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const cardWidth = useRef(0);

  const snapBack = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 8,
      tension: 80,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, gs) =>
        Math.abs(gs.dx) > 8 && Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderMove: (_e, gs) => {
        if (gs.dx < 0) {
          translateX.setValue(Math.max(gs.dx, -cardWidth.current));
        }
      },
      onPanResponderRelease: (_e, gs) => {
        if (gs.dx < -(cardWidth.current * DELETE_THRESHOLD)) {
          Animated.timing(translateX, {
            toValue: -cardWidth.current,
            duration: 180,
            useNativeDriver: true,
          }).start(onDelete);
        } else {
          snapBack();
        }
      },
      onPanResponderTerminate: () => snapBack(),
    }),
  ).current;

  return (
    <View style={{ marginBottom: 12 }}>
      {/* Clipping wrapper — red only shows when card slides left */}
      <View
        style={{ borderRadius: 16, overflow: "hidden" }}
        onLayout={(e) => { cardWidth.current = e.nativeEvent.layout.width; }}
      >
        {/* Delete background — revealed when card slides left */}
        <View
          style={{
            ...StyleSheet.absoluteFillObject,
            backgroundColor: "#ef4444",
            alignItems: "flex-end",
            justifyContent: "center",
            paddingRight: 24,
          }}
        >
          <Ionicons name="trash-outline" size={26} color="#ffffff" />
        </View>

        {/* Swipeable card */}
        <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
        <TouchableOpacity
          onPress={onPress}
          activeOpacity={0.85}
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#ffffff",
            borderRadius: 16,
            paddingHorizontal: 16,
            paddingVertical: 16,
            borderWidth: 1,
            borderColor: "#f3f4f6",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.07,
            shadowRadius: 4,
            elevation: 2,
          }}
        >
          {/* Icon with subtle warm bg */}
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: item.iconBg,
              alignItems: "center",
              justifyContent: "center",
              marginRight: 14,
            }}
          >
            <MaterialCommunityIcons name={item.icon} size={30} color={item.iconColor} />
          </View>

          {/* Text */}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#1f2937" }}>
              {item.name}
            </Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
              {item.category} · {item.itemCount} {item.itemCount === 1 ? "item" : "items"}
            </Text>
          </View>

          {/* Chevron */}
          <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
        </TouchableOpacity>
        </Animated.View>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────────────────────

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

  // Load pantry items on mount
  useEffect(() => {
    loadItems();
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
    if (tab === "shoplist") {
      navigation.getParent()?.navigate("GroceryList" as never);
      return;
    }
    LayoutAnimation.configureNext(
      LayoutAnimation.create(250, "easeInEaseOut", "opacity"),
    );
    setActiveTab(tab);
  };

  // Grocery list stays local
  const [shopListItems, setShopListItems] = useState<ShopListItem[]>([]);

  // Grocery folders
  const [groceryFolders, setGroceryFolders] = useState<GroceryFolder[]>([]);
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderNameError, setFolderNameError] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<GroceryCategory>(GROCERY_CATEGORIES[0]);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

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
      if (activeTab === "shoplist") {
        setNewFolderName("");
        setFolderNameError("");
        setShowCreateFolderModal(true);
      } else {
        setShowAddModal(true);
      }
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab, activeTab]);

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

  const handleFolderPress = (id: string) => {
    console.log("folder pressed:", id);
  };

  const handleDeleteFolder = (id: string) => {
    setGroceryFolders((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCloseCreateFolder = () => {
    Keyboard.dismiss();
    setShowCreateFolderModal(false);
    setNewFolderName("");
    setFolderNameError("");
    setSelectedCategory(GROCERY_CATEGORIES[0]);
    setShowCategoryPicker(false);
  };

  const handleConfirmCreateFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setFolderNameError("Please enter a folder name");
      return;
    }
    const newFolder: GroceryFolder = {
      id: Date.now().toString(),
      name: trimmed,
      itemCount: 0,
      category: selectedCategory.label,
      icon: selectedCategory.icon,
      iconBg: selectedCategory.iconBg,
      iconColor: selectedCategory.iconColor,
    };
    setGroceryFolders((prev) => [...prev, newFolder]);
    console.log("create folder:", trimmed, "category:", selectedCategory.label);
    handleCloseCreateFolder();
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
    if (pantryItems.length === 0) {
      Alert.alert(
        "Empty Pantry",
        "Add some ingredients to your pantry first to get meal suggestions.",
      );
      return;
    }
    await fetchMealSuggestions();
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
        <Text className="text-sm text-gray-500 mb-4">
          Based on your pantry ingredients
        </Text>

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

  // ─── Tab: Grocery (Folder List) ───
  const filteredFolders = searchQuery.trim()
    ? groceryFolders.filter((f) =>
        f.name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : groceryFolders;

  const renderShopList = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
    >
      <View className="px-5 mt-4">
        <Text className="text-base font-bold text-gray-800">
          Grocery List
        </Text>
        <Text className="text-sm text-gray-500 mb-4">
          Manage your grocery folders
        </Text>

        {filteredFolders.length === 0 ? (
          <View className="items-center justify-center py-16">
            <MaterialCommunityIcons name="cart-outline" size={80} color="#c8c8c8" style={{ marginBottom: 16 }} />
            <Text className="text-base text-gray-400 text-center px-8">
              Your grocery list is empty
            </Text>
          </View>
        ) : (
          filteredFolders.map((item) => (
            <SwipeableFolderCard
              key={item.id}
              item={item}
              onPress={() => handleFolderPress(item.id)}
              onDelete={() => handleDeleteFolder(item.id)}
            />
          ))
        )}
      </View>
    </ScrollView>
  );

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* ─── Header ─── */}
      <View className="px-5 pt-2 pb-3">
        {/* Top Row: Logo + Icons */}
        <View className="flex-row items-center justify-between mb-3">
          <Image
            source={require("../../../assets/images/hain_logo.png")}
            className=" w-24 h-24"
            resizeMode="contain"
          />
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
        className="mx-5 rounded-2xl overflow-hidden mb-4"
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

      {/* ─── Create Folder Modal ─── */}
      <Modal
        visible={showCreateFolderModal}
        transparent
        animationType="slide"
        onRequestClose={handleCloseCreateFolder}
        statusBarTranslucent
      >
        {/* Backdrop */}
        <TouchableOpacity
          className="flex-1"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={handleCloseCreateFolder}
        />

        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={{ backgroundColor: "#ffffff", borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 36 }}
            >
              {/* Drag handle */}
              <View className="items-center mb-5">
                <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#d1d5db" }} />
              </View>

              {/* Title */}
              <Text
                className="text-center text-lg font-bold mb-6"
                style={{ color: "#111827" }}
              >
                Create Folder
              </Text>

              {/* Folder Name label */}
              <Text className="text-sm font-bold mb-1" style={{ color: "#1f2937" }}>
                Folder Name
              </Text>
              <TextInput
                style={{
                  backgroundColor: "#f3f4f6",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  height: 48,
                  fontSize: 14,
                  color: "#111827",
                  borderWidth: folderNameError ? 1 : 0,
                  borderColor: folderNameError ? "#ef4444" : "transparent",
                }}
                placeholder="e.g. Adobo Ingredients"
                placeholderTextColor="#9ca3af"
                value={newFolderName}
                onChangeText={(v) => {
                  setNewFolderName(v);
                  if (folderNameError) setFolderNameError("");
                }}
                returnKeyType="next"
                autoFocus
              />
              {folderNameError ? (
                <Text style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>
                  {folderNameError}
                </Text>
              ) : null}

              {/* Category label */}
              <Text className="text-sm font-bold mt-5 mb-1" style={{ color: "#1f2937" }}>
                Category
              </Text>

              {/* Category selector */}
              <TouchableOpacity
                onPress={() => {
                  LayoutAnimation.configureNext(
                    LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
                  );
                  setShowCategoryPicker((v) => !v);
                }}
                activeOpacity={0.8}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: "#f3f4f6",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  height: 48,
                }}
              >
                <Text style={{ flex: 1, fontSize: 14, color: "#111827" }}>
                  {selectedCategory.label}
                </Text>
                <Ionicons
                  name={showCategoryPicker ? "chevron-up" : "chevron-down"}
                  size={16}
                  color="#9ca3af"
                />
              </TouchableOpacity>

              {/* Inline category list — text only */}
              {showCategoryPicker && (
                <View
                  style={{
                    marginTop: 4,
                    borderRadius: 12,
                    overflow: "hidden",
                    borderWidth: 1,
                    borderColor: "#f3f4f6",
                    backgroundColor: "#ffffff",
                  }}
                >
                  {GROCERY_CATEGORIES.map((cat) => {
                    const isSelected = cat.label === selectedCategory.label;
                    return (
                      <TouchableOpacity
                        key={cat.label}
                        onPress={() => {
                          LayoutAnimation.configureNext(
                            LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
                          );
                          setSelectedCategory(cat);
                          setShowCategoryPicker(false);
                        }}
                        activeOpacity={0.7}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          paddingHorizontal: 16,
                          paddingVertical: 13,
                          backgroundColor: isSelected ? "#f0faf5" : "#ffffff",
                        }}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 14,
                            color: isSelected ? "#194132" : "#374151",
                            fontWeight: isSelected ? "600" : "400",
                          }}
                        >
                          {cat.label}
                        </Text>
                        {isSelected && (
                          <Ionicons name="checkmark-circle" size={18} color="#194132" />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Create button — centered pill, matches design width/height */}
              <View style={{ alignItems: "center", marginTop: 28 }}>
                <TouchableOpacity
                  onPress={handleConfirmCreateFolder}
                  activeOpacity={0.88}
                  style={{
                    backgroundColor: "#c2622a",
                    borderRadius: 50,
                    height: 48,
                    width: 160,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: "#c2622a",
                    shadowOffset: { width: 0, height: 3 },
                    shadowOpacity: 0.3,
                    shadowRadius: 6,
                    elevation: 4,
                  }}
                >
                  <Text style={{ color: "#ffffff", fontWeight: "700", fontSize: 16 }}>
                    Create
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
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
            <View className="flex-row items-center justify-between px-5 pb-3 border-b border-gray-100">
              <TouchableOpacity
                onPress={() => setShowAddModal(false)}
                hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
              >
                <Ionicons name="close" size={26} color="#374151" />
              </TouchableOpacity>
              <Text className="text-lg font-bold text-gray-800">
                Add{" "}
                {activeTab === "shoplist"
                  ? "to Grocery"
                  : activeTab === "pantry"
                    ? "to Pantry"
                    : "Item"}
              </Text>
              <View style={{ width: 26 }} />
            </View>

            <ScrollView
              className="flex-1 px-5 pt-5"
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text className="text-sm text-gray-500 mb-5">
                {activeTab === "shoplist"
                  ? "Add an item to your grocery list."
                  : "Add an ingredient to your pantry."}
              </Text>

              {/* Item Name */}
              <View className="mb-4">
                <Text className="text-sm font-semibold text-gray-800 mb-1">
                  Name
                </Text>
                <TextInput
                  className="bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 text-base text-gray-800"
                  placeholder="e.g. Adobo, Pork, Carrots"
                  placeholderTextColor="#9ca3af"
                  value={newItemName}
                  onChangeText={setNewItemName}
                  autoFocus
                />
              </View>

              {activeTab !== "shoplist" && (
                <>
                  {/* Servings */}
                  <View className="mb-4">
                    <Text className="text-sm font-semibold text-gray-800 mb-1">
                      Servings
                    </Text>
                    <TextInput
                      className="bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 text-base text-gray-800"
                      placeholder="e.g. 2"
                      placeholderTextColor="#9ca3af"
                      value={newItemServings}
                      onChangeText={setNewItemServings}
                      keyboardType="numeric"
                    />
                  </View>

                  {/* Quantity + Unit */}
                  <View className="mb-4">
                    <Text className="text-sm font-semibold text-gray-800 mb-1">
                      Quantity
                    </Text>
                    <View className="flex-row gap-3">
                      {/* Quantity number input */}
                      <TextInput
                        className="flex-1 bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 text-base text-gray-800"
                        placeholder="e.g. 500"
                        placeholderTextColor="#9ca3af"
                        value={newItemQuantity}
                        onChangeText={setNewItemQuantity}
                        keyboardType="numeric"
                      />
                      {/* Unit dropdown */}
                      <TouchableOpacity
                        className="bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 flex-row items-center justify-between"
                        style={{ width: 100 }}
                        onPress={() => setShowUnitPicker(!showUnitPicker)}
                      >
                        <Text className="text-base text-gray-800">
                          {newItemUnit}
                        </Text>
                        <Ionicons
                          name={showUnitPicker ? "chevron-up" : "chevron-down"}
                          size={16}
                          color="#6b7280"
                        />
                      </TouchableOpacity>
                    </View>

                    {/* Unit picker dropdown */}
                    {showUnitPicker && (
                      <View className="bg-white rounded-xl border border-gray-200 mt-2 overflow-hidden">
                        {UNIT_OPTIONS.map((unit) => (
                          <TouchableOpacity
                            key={unit}
                            className={`px-4 py-3 border-b border-gray-100 ${
                              newItemUnit === unit ? "bg-primary-50" : ""
                            }`}
                            onPress={() => {
                              setNewItemUnit(unit);
                              setShowUnitPicker(false);
                            }}
                          >
                            <Text
                              className={`text-sm ${
                                newItemUnit === unit
                                  ? "text-primary-700 font-semibold"
                                  : "text-gray-700"
                              }`}
                            >
                              {unit}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* Best Before */}
                  <View className="mb-4">
                    <Text className="text-sm font-semibold text-gray-800 mb-1">
                      Best Before
                    </Text>
                    <TouchableOpacity
                      className="bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 flex-row items-center justify-between"
                      onPress={() => setShowBestBeforePicker(true)}
                    >
                      <Text
                        className={`text-base ${newItemBestBefore ? "text-gray-800" : "text-gray-400"}`}
                      >
                        {newItemBestBefore || "Select date"}
                      </Text>
                      <Ionicons
                        name="calendar-outline"
                        size={20}
                        color="#6b7280"
                      />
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

                  {/* Variant Dropdown */}
                  <View className="mb-4">
                    <Text className="text-sm font-semibold text-gray-800 mb-1">
                      Category
                    </Text>
                    <TouchableOpacity
                      className="bg-gray-50 rounded-xl border border-gray-200 px-4 h-12 flex-row items-center justify-between"
                      onPress={() => setShowVariantPicker(!showVariantPicker)}
                    >
                      <View className="flex-row items-center">
                        <Image
                          source={VARIANT_IMAGES[newItemVariant]}
                          style={{ width: 24, height: 24, marginRight: 10 }}
                          resizeMode="contain"
                        />
                        <Text className="text-base text-gray-800">
                          {VARIANT_LABELS[newItemVariant]}
                        </Text>
                      </View>
                      <Ionicons
                        name={showVariantPicker ? "chevron-up" : "chevron-down"}
                        size={16}
                        color="#6b7280"
                      />
                    </TouchableOpacity>

                    {showVariantPicker && (
                      <View className="bg-white rounded-xl border border-gray-200 mt-2 overflow-hidden">
                        {VARIANT_OPTIONS.map((v) => (
                          <TouchableOpacity
                            key={v}
                            className={`px-4 py-3 border-b border-gray-100 flex-row items-center ${
                              newItemVariant === v ? "bg-primary-50" : ""
                            }`}
                            onPress={() => {
                              setNewItemVariant(v);
                              setShowVariantPicker(false);
                            }}
                          >
                            <Image
                              source={VARIANT_IMAGES[v]}
                              style={{
                                width: 24,
                                height: 24,
                                marginRight: 10,
                              }}
                              resizeMode="contain"
                            />
                            <Text
                              className={`text-sm ${
                                newItemVariant === v
                                  ? "text-primary-700 font-semibold"
                                  : "text-gray-700"
                              }`}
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

              {/* Extra space so content isn't hidden behind button */}
              <View style={{ height: 100 }} />
            </ScrollView>

            {/* Fixed Bottom Button */}
            <View className="px-5 pb-6 pt-3 border-t border-gray-100">
              <TouchableOpacity
                className="bg-amber-500 rounded-xl py-4 items-center"
                onPress={handleAddItem}
                disabled={isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="text-white text-base font-semibold">
                    Add Item
                  </Text>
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
