import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { OfficialRecipe, feedApi } from "../../api/feedApi";
import { useMealPlanStore } from "../../store/mealPlanStore";

type RouteP = RouteProp<FeedStackParamList, "OfficialRecipeDetail">;
type Nav    = NativeStackNavigationProp<FeedStackParamList>;

type TabName = "Ingredients" | "Instructions" | "Nutrition";

const BRAND_GREEN = "#194132";
const BRAND_LIGHT = "#e8f5f0";

const OfficialRecipeDetailScreen = () => {
  const route      = useRoute<RouteP>();
  const navigation = useNavigation<Nav>();
  const { recipeId, title: routeTitle } = route.params;

  const [recipe, setRecipe]         = useState<OfficialRecipe | null>(null);
  const [isLoading, setIsLoading]   = useState(true);
  const [activeTab, setActiveTab]   = useState<TabName>("Ingredients");
  const [checkedItems, setCheckedItems] = useState<Set<number>>(new Set());
  const [addingToPlanner, setAddingToPlanner] = useState(false);

  const { saveMealPlan } = useMealPlanStore();

  const loadRecipe = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await feedApi.getOfficialRecipe(recipeId);
      setRecipe(data);
    } catch {
      Alert.alert("Error", "Could not load recipe details.");
    } finally {
      setIsLoading(false);
    }
  }, [recipeId]);

  useEffect(() => { loadRecipe(); }, [loadRecipe]);

  const toggleCheck = (idx: number) => {
    setCheckedItems((prev) => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });
  };

  const handleAddToPlanner = async () => {
    if (!recipe) return;
    setAddingToPlanner(true);
    try {
      const today = new Date().toISOString().split("T")[0];
      await saveMealPlan(
        [{ scheduled_date: today, meal_type: "lunch", recipe_id: recipe.id }],
        { title: recipe.title, startDate: today, endDate: today }
      );
      Alert.alert("Added!", `"${recipe.title}" has been added to your Meal Planner.`);
    } catch {
      Alert.alert("Error", "Could not add to Meal Planner. Please try again.");
    } finally {
      setAddingToPlanner(false);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center" edges={["top"]}>
        <ActivityIndicator size="large" color={BRAND_GREEN} />
      </SafeAreaView>
    );
  }

  if (!recipe) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center" edges={["top"]}>
        <Text className="text-gray-400">Recipe not found.</Text>
      </SafeAreaView>
    );
  }

  const TABS: TabName[] = ["Ingredients", "Instructions", "Nutrition"];

  const ingredientList = Array.isArray(recipe.ingredients)
    ? recipe.ingredients.map((ing: any) =>
        typeof ing === "string" ? { name: ing, amount: "" } : ing
      )
    : [];

  const instructionList = Array.isArray(recipe.instructions)
    ? recipe.instructions
    : [];

  // Very rough nutrition estimate for display (placeholder until real data is available)
  const nutritionEstimates = [
    { label: "Calories", value: recipe.servings ? `~${Math.round(recipe.servings * 180)} kcal` : "N/A" },
    { label: "Protein",  value: "—" },
    { label: "Carbs",    value: "—" },
    { label: "Fat",      value: "—" },
    { label: "Fiber",    value: "—" },
  ];

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Back button overlay */}
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={{
          position: "absolute",
          top: Platform.OS === "ios" ? 56 : 12,
          left: 16,
          zIndex: 20,
          width: 38,
          height: 38,
          borderRadius: 19,
          backgroundColor: "rgba(255,255,255,0.9)",
          alignItems: "center",
          justifyContent: "center",
          shadowColor: "#000",
          shadowOpacity: 0.1,
          shadowRadius: 4,
          elevation: 4,
        }}
      >
        <Ionicons name="arrow-back" size={20} color={BRAND_GREEN} />
      </TouchableOpacity>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140 }}>
        {/* ── Hero Image ── */}
        <View style={{ height: 280, backgroundColor: BRAND_LIGHT }}>
          {recipe.image ? (
            <Image source={{ uri: recipe.image }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          ) : (
            <View className="flex-1 items-center justify-center">
              <Ionicons name="restaurant-outline" size={72} color={BRAND_GREEN} />
            </View>
          )}
          {/* Gradient overlay at bottom */}
          <View
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 80,
              background: "linear-gradient(transparent, rgba(0,0,0,0.4))",
              backgroundColor: "rgba(0,0,0,0.1)",
            }}
          />
        </View>

        {/* ── Title + Official badge ── */}
        <View className="px-5 pt-5 pb-3">
          <View className="flex-row items-center mb-1">
            <View
              className="px-2 py-0.5 rounded-full mr-2"
              style={{ backgroundColor: BRAND_GREEN }}
            >
              <Text style={{ color: "white", fontSize: 10, fontWeight: "700" }}>OFFICIAL RECIPE</Text>
            </View>
            <Text className="text-xs text-gray-400">HAIN Library</Text>
          </View>
          <Text className="text-2xl font-bold text-gray-900 leading-tight">{recipe.title}</Text>
          {recipe.cuisine || recipe.region ? (
            <Text className="text-sm text-gray-400 mt-1">
              {[recipe.cuisine, recipe.region].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
        </View>

        {/* ── Quick Info Row ── */}
        <View className="flex-row px-5 pb-4 gap-3">
          {recipe.cookingTime ? (
            <View
              className="flex-1 rounded-2xl p-3 items-center"
              style={{ backgroundColor: BRAND_LIGHT }}
            >
              <Ionicons name="time-outline" size={22} color={BRAND_GREEN} />
              <Text className="text-xs text-gray-500 mt-1">Time</Text>
              <Text className="text-sm font-semibold text-gray-800 text-center">{recipe.cookingTime}</Text>
            </View>
          ) : null}
          {recipe.servings ? (
            <View
              className="flex-1 rounded-2xl p-3 items-center"
              style={{ backgroundColor: BRAND_LIGHT }}
            >
              <Ionicons name="people-outline" size={22} color={BRAND_GREEN} />
              <Text className="text-xs text-gray-500 mt-1">Servings</Text>
              <Text className="text-sm font-semibold text-gray-800">{recipe.servings}</Text>
            </View>
          ) : null}
          {recipe.tags && recipe.tags.length > 0 ? (
            <View
              className="flex-1 rounded-2xl p-3 items-center"
              style={{ backgroundColor: BRAND_LIGHT }}
            >
              <Ionicons name="leaf-outline" size={22} color={BRAND_GREEN} />
              <Text className="text-xs text-gray-500 mt-1">Diet</Text>
              <Text className="text-sm font-semibold text-gray-800 text-center" numberOfLines={1}>
                {recipe.tags[0]}
              </Text>
            </View>
          ) : null}
        </View>

        {/* ── Tags ── */}
        {recipe.tags && recipe.tags.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}
          >
            {recipe.tags.map((tag, i) => (
              <View key={i} className="bg-primary-50 px-4 py-1.5 rounded-full mr-2">
                <Text className="text-sm font-medium text-primary-700">{tag}</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {/* ── Divider ── */}
        <View className="h-px bg-gray-100 mx-5 mb-4" />

        {/* ── Tabs ── */}
        <View className="flex-row mx-5 mb-4 bg-gray-100 rounded-xl p-1">
          {TABS.map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              activeOpacity={0.7}
              className="flex-1 py-2 rounded-xl items-center"
              style={activeTab === tab ? { backgroundColor: BRAND_GREEN } : {}}
            >
              <Text
                className="text-sm font-semibold"
                style={{ color: activeTab === tab ? "white" : "#6b7280" }}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Ingredients Tab ── */}
        {activeTab === "Ingredients" && (
          <View className="px-5">
            <Text className="text-xs text-gray-400 mb-3 uppercase font-semibold tracking-wider">
              {ingredientList.length} ingredients · tap to check off
            </Text>
            {ingredientList.length === 0 ? (
              <Text className="text-sm text-gray-400 py-4 text-center">No ingredients listed.</Text>
            ) : (
              ingredientList.map((ing: { name: string; amount: string }, i: number) => (
                <TouchableOpacity
                  key={i}
                  onPress={() => toggleCheck(i)}
                  activeOpacity={0.6}
                  className="flex-row items-center py-3.5 border-b border-gray-100"
                >
                  <View
                    className="w-6 h-6 rounded-full border-2 mr-4 items-center justify-center shrink-0"
                    style={{
                      borderColor: checkedItems.has(i) ? BRAND_GREEN : "#d1d5db",
                      backgroundColor: checkedItems.has(i) ? BRAND_GREEN : "transparent",
                    }}
                  >
                    {checkedItems.has(i) && (
                      <Ionicons name="checkmark" size={13} color="white" />
                    )}
                  </View>
                  <Text
                    className="text-base flex-1"
                    style={{
                      color: checkedItems.has(i) ? "#9ca3af" : "#111827",
                      textDecorationLine: checkedItems.has(i) ? "line-through" : "none",
                    }}
                  >
                    {ing.name}
                    {ing.amount ? (
                      <Text style={{ color: checkedItems.has(i) ? "#d1d5db" : "#6b7280" }}>
                        {" "}— {ing.amount}
                      </Text>
                    ) : null}
                  </Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* ── Instructions Tab ── */}
        {activeTab === "Instructions" && (
          <View className="px-5">
            {instructionList.length === 0 ? (
              <Text className="text-sm text-gray-400 py-4 text-center">No instructions listed.</Text>
            ) : (
              instructionList.map((step: string, i: number) => (
                <View
                  key={i}
                  className="flex-row items-start py-4 border-b border-gray-100"
                >
                  <View
                    className="w-8 h-8 rounded-full items-center justify-center mr-4 shrink-0 mt-0.5"
                    style={{ backgroundColor: BRAND_GREEN }}
                  >
                    <Text style={{ color: "white", fontWeight: "700", fontSize: 13 }}>
                      {i + 1}
                    </Text>
                  </View>
                  <Text className="text-base text-gray-900 flex-1 leading-[26px] pt-0.5">{step}</Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* ── Nutrition Tab ── */}
        {activeTab === "Nutrition" && (
          <View className="px-5">
            <Text className="text-xs text-gray-400 mb-3 uppercase font-semibold tracking-wider">
              Estimated per serving
            </Text>
            <View
              className="rounded-2xl overflow-hidden border border-gray-100"
            >
              {nutritionEstimates.map((item, i) => (
                <View
                  key={i}
                  className="flex-row items-center justify-between px-4 py-3.5"
                  style={{ backgroundColor: i % 2 === 0 ? "#fafafa" : "white" }}
                >
                  <Text className="text-base text-gray-700">{item.label}</Text>
                  <Text className="text-base font-semibold text-gray-900">{item.value}</Text>
                </View>
              ))}
            </View>
            <Text className="text-xs text-gray-300 mt-3 text-center">
              Nutrition data is approximate. Consult a nutritionist for precise info.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* ── FAB: Add to Meal Planner ── */}
      <View
        style={{
          position: "absolute",
          bottom: 24,
          left: 20,
          right: 20,
        }}
      >
        <TouchableOpacity
          onPress={handleAddToPlanner}
          disabled={addingToPlanner}
          activeOpacity={0.8}
          style={{
            backgroundColor: BRAND_GREEN,
            borderRadius: 20,
            paddingVertical: 16,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            shadowColor: BRAND_GREEN,
            shadowOpacity: 0.35,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 6 },
            elevation: 8,
          }}
        >
          {addingToPlanner ? (
            <ActivityIndicator size="small" color="white" />
          ) : (
            <>
              <Ionicons name="calendar-outline" size={20} color="white" style={{ marginRight: 8 }} />
              <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>
                Add to Meal Planner
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default OfficialRecipeDetailScreen;
