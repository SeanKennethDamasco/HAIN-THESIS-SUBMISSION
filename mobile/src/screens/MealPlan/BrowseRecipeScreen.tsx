import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  Animated,
  InteractionManager,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import ApiClient from "../../api/client";
import { Recipe } from "../../api/recipesApi";
import { MealPlanStackParamList } from "../../navigation/types";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import MealPlanBrowseMealsScreen from "./MealPlanBrowseMealsScreen";
import MealPlanDishDetailScreen from "./MealPlanDishDetailScreen";
import MealPlanSelectedDishesScreen from "./MealPlanSelectedDishesScreen";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const MEAL_SELECTION_CARD_THEMES = [
  { background: "#E1F5EE", accent: "#1D9E75", title: "#0F6E56" },
  { background: "#FAEEDA", accent: "#854F0B", title: "#633806" },
  { background: "#EEEDFE", accent: "#534AB7", title: "#4338CA" },
];

const shuffleArray = <T,>(arr: T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const getRecipeTotalTime = (recipe: Recipe): number => {
  if (typeof recipe.cooking_time === "number") return recipe.cooking_time;
  if (typeof recipe.cooking_time === "string") {
    const match = recipe.cooking_time.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  return (recipe.prepTime || 0) + (recipe.cookTime || 0) || 30;
};

const getMealSelectionTags = (recipe: Recipe): string[] =>
  [
    ...(recipe.meal_type ?? recipe.mealType ?? []),
    ...(recipe.course_type ?? []),
    ...(recipe.food_category ?? []),
    ...(recipe.cuisine ? [recipe.cuisine] : []),
  ].filter(Boolean);

const getRecipePreview = (recipe: Recipe): string => {
  const text = recipe.description?.trim() || "No description available yet.";
  if (text.length <= 170) return text;
  return `${text.slice(0, 167).trimEnd()}...`;
};

// ─── Screen ──────────────────────────────────────────────────────────────────

const BrowseRecipeScreen = () => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const selectionTarget = useMealPlanDraftStore((s) => s.selectionTarget);
  const setSelectionTarget = useMealPlanDraftStore((s) => s.setSelectionTarget);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [recipesRefreshing, setRecipesRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRecipes, setSelectedRecipes] = useState<string[]>([]);
  const [activeCuisineFilter, setActiveCuisineFilter] = useState<string | null>(null);
  const [detailRecipe, setDetailRecipe] = useState<Recipe | null>(null);
  const [showSelectedRecipes, setShowSelectedRecipes] = useState(false);
  const [selectionToastMessage, setSelectionToastMessage] = useState("");
  const selectionToastAnim = useRef(new Animated.Value(0)).current;
  const selectionToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAssignmentMode = Boolean(selectionTarget);

  // ─── API ───────────────────────────────────────────────────────────────────

  // Fetches the full recipe list once — search and cuisine filtering both
  // happen client-side against this cached list (see `displayedRecipes`
  // below) instead of round-tripping to the server on every keystroke.
  const fetchBrowseRecipes = async () => {
    setRecipesLoading(true);
    try {
      const response = await ApiClient.get("/meals/browse", { params: { limit: "600" } });
      setRecipes(shuffleArray(response.data || []));
    } catch {
      setRecipes([]);
    } finally {
      setRecipesLoading(false);
    }
  };

  useEffect(() => {
    fetchBrowseRecipes();
  }, []);

  useEffect(() => {
    return () => {
      if (selectionToastTimer.current) {
        clearTimeout(selectionToastTimer.current);
      }
      if (selectionTarget) {
        setSelectionTarget(null);
      }
    };
  }, [selectionTarget, setSelectionTarget]);

  // ─── Selection ─────────────────────────────────────────────────────────────

  const toggleRecipeSelection = (recipeId: string) => {
    const recipe = recipes.find((r) => r.id === recipeId);
    setSelectedRecipes((prev) => {
      const exists = prev.includes(recipeId);
      const next = exists ? prev.filter((id) => id !== recipeId) : [...prev, recipeId];

      if (!exists) {
        if (selectionToastTimer.current) clearTimeout(selectionToastTimer.current);
        setSelectionToastMessage(
          recipe?.title
            ? `${recipe.title} added to selected dishes`
            : "Dish added to selected dishes"
        );
        selectionToastAnim.setValue(0);
        Animated.sequence([
          Animated.timing(selectionToastAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
          Animated.delay(950),
          Animated.timing(selectionToastAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
        ]).start();
        selectionToastTimer.current = setTimeout(() => {
          setSelectionToastMessage("");
          selectionToastTimer.current = null;
        }, 1400);
      }

      return next;
    });
  };

  const handleCookNow = (payload: {
    name: string;
    instructions: string[];
    food_image?: string | null;
    matched_ingredients: string[];
    missing_ingredients: string[];
    ingredients: Recipe["ingredients"];
    servings?: number;
  }) => {
    // Open the same Cook Now screen used everywhere else (servings,
    // add-to-pantry/grocery, Add All to Grocery, Cook) instead of jumping
    // straight into the cooking assistant.
    const recipe = detailRecipe;
    setDetailRecipe(null);
    setShowSelectedRecipes(false);
    InteractionManager.runAfterInteractions(() => {
      navigation.navigate("SuggestionDetail" as any, {
        recipeId: recipe?.id || recipe?.recipe_id || undefined,
        name: payload.name,
        description: recipe?.description ?? "",
        food_image: payload.food_image ?? undefined,
        cooking_time: String(
          recipe?.cooking_time ??
            ((recipe?.prepTime || 0) + (recipe?.cookTime || 0) || 45),
        ),
        servings: payload.servings ?? recipe?.servings ?? 2,
        region: recipe?.region ?? "",
        matched_ingredients: payload.matched_ingredients,
        missing_ingredients: payload.missing_ingredients,
        ingredients: (payload.ingredients ?? []).map((i) => ({
          name: i.name,
          amount: i.amount,
          unit: i.unit,
        })),
        instructions: payload.instructions,
      } as any);
    });
  };

  const handleConfirmSelection = () => {
    if (selectedRecipes.length === 0) return;

    if (selectionTarget) {
      const selected = selectedRecipes
        .map((id) => recipes.find((recipe) => recipe.id === id))
        .filter(Boolean) as Recipe[];

      if (selected.length === 0) return;

      setMealAssignments((prev) => {
        const updated = { ...prev };
        const daySlots = [...(updated[selectionTarget.dateKey] || [])];
        const buildAssignedSlot = (recipe: Recipe, label: string, isDefault = false) => ({
          label,
          isDefault,
          recipe: recipe.title,
          recipeId: recipe.id,
          recipeImage: recipe.food_image || null,
          recipeTime: getRecipeTotalTime(recipe),
        });

        if (selectionTarget.replaceSlotIdx !== null && daySlots[selectionTarget.replaceSlotIdx]) {
          daySlots[selectionTarget.replaceSlotIdx] = {
            ...daySlots[selectionTarget.replaceSlotIdx],
            ...buildAssignedSlot(selected[0], selectionTarget.mealTypeLabel),
          };
        } else {
          const emptyIndex = daySlots.findIndex(
            (slot) =>
              slot.label === selectionTarget.mealTypeLabel &&
              !slot.recipe,
          );

          if (emptyIndex >= 0) {
            daySlots[emptyIndex] = {
              ...daySlots[emptyIndex],
              ...buildAssignedSlot(selected[0], selectionTarget.mealTypeLabel),
            };
          } else {
            daySlots.push(buildAssignedSlot(selected[0], selectionTarget.mealTypeLabel));
          }
        }

        for (let i = 1; i < selected.length; i += 1) {
          daySlots.push(
            buildAssignedSlot(selected[i], selectionTarget.mealTypeLabel),
          );
        }

        updated[selectionTarget.dateKey] = daySlots;
        return updated;
      });

      setSelectedRecipes([]);
      setShowSelectedRecipes(false);
      setDetailRecipe(null);
      setSelectionTarget(null);
      navigation.goBack();
      return;
    }

    setSelectedRecipes([]);
    setShowSelectedRecipes(false);
    navigation.navigate("MealPlanHome");
  };

  const handleBack = () => {
    setSelectedRecipes([]);
    setShowSelectedRecipes(false);
    setDetailRecipe(null);
    if (selectionTarget) {
      setSelectionTarget(null);
    }
    navigation.goBack();
  };

  // ─── Derived ───────────────────────────────────────────────────────────────

  const allFilterTags = useMemo(() => {
    const cuisineSeen = new Set<string>();
    const otherSeen = new Set<string>();
    const cuisineTags: string[] = [];
    const otherTags: string[] = [];

    recipes.forEach((r) => {
      const cuisine = r.cuisine?.trim();
      if (cuisine) {
        const key = cuisine.toLowerCase();
        if (!cuisineSeen.has(key)) { cuisineSeen.add(key); cuisineTags.push(cuisine); }
      }
      [
        ...(r.meal_type ?? r.mealType ?? []),
        ...(r.food_category ?? []),
        ...(r.course_type ?? []),
      ]
        .filter(Boolean)
        .forEach((t) => {
          const key = t.toLowerCase();
          if (!cuisineSeen.has(key) && !otherSeen.has(key)) {
            otherSeen.add(key);
            otherTags.push(t);
          }
        });
    });

    return [
      ...cuisineTags.sort((a, b) => a.localeCompare(b)),
      ...otherTags.sort((a, b) => a.localeCompare(b)),
    ];
  }, [recipes]);

  const displayedRecipes = useMemo(() => {
    let result = recipes;

    const search = searchQuery.trim().toLowerCase();
    if (search) {
      result = result.filter((r) => r.title?.toLowerCase().includes(search));
    }

    if (activeCuisineFilter) {
      const q = activeCuisineFilter.toLowerCase();
      result = result.filter(
        (r) =>
          r.cuisine?.toLowerCase() === q ||
          (r.meal_type ?? r.mealType ?? []).some((t) => t.toLowerCase() === q) ||
          (r.food_category ?? []).some((t) => t.toLowerCase() === q) ||
          (r.course_type ?? []).some((t) => t.toLowerCase() === q)
      );
    }

    return result;
  }, [recipes, searchQuery, activeCuisineFilter]);

  const selectedRecipeObjects = useMemo(
    () => recipes.filter((r) => selectedRecipes.includes(r.id)),
    [recipes, selectedRecipes]
  );

  // ─── renderRecipeCard ──────────────────────────────────────────────────────

  const renderRecipeCard = (recipe: Recipe, isVertical?: boolean) => {
    const isSelected = selectedRecipes.includes(recipe.id);
    const totalTime = getRecipeTotalTime(recipe);
    const mealTypes = recipe.meal_type ?? recipe.mealType ?? [];
    const courseTypes = recipe.course_type ?? [];
    const foodCategories = recipe.food_category ?? [];

    if (isVertical) {
      const tags = getMealSelectionTags(recipe).slice(0, 4);
      const theme =
        MEAL_SELECTION_CARD_THEMES[
          Math.abs(
            recipe.title.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0)
          ) % MEAL_SELECTION_CARD_THEMES.length
        ];

      return (
        <View
          key={recipe.id}
          className="mx-4 mb-4 overflow-hidden rounded-3xl border bg-white"
          style={{
            borderColor: "#dfe6e3",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.06,
            shadowRadius: 12,
            elevation: 3,
          }}
        >
          <TouchableOpacity activeOpacity={0.9} onPress={() => setDetailRecipe(recipe)}>
            <View
              className="relative h-40 items-center justify-center"
              style={{ backgroundColor: theme.background }}
            >
              {recipe.food_image ? (
                <Image source={{ uri: recipe.food_image }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <View className="items-center px-6">
                  <View
                    className="w-14 h-14 rounded-full items-center justify-center"
                    style={{ backgroundColor: "rgba(255,255,255,0.72)" }}
                  >
                    <Ionicons name="restaurant-outline" size={28} color={theme.accent} />
                  </View>
                  <Text className="mt-3 text-xs font-medium text-center" style={{ color: theme.title }}>
                    {recipe.title}
                  </Text>
                </View>
              )}
              {isSelected && (
                <View className="absolute top-3 right-3 rounded-xl px-2.5 py-1 bg-[#1D9E75]">
                  <View className="flex-row items-center">
                    <Ionicons name="checkmark" size={12} color="#fff" />
                    <Text className="ml-1 text-[10px] font-bold text-white">Added</Text>
                  </View>
                </View>
              )}
            </View>
          </TouchableOpacity>

          <View className="px-4 pt-4">
            <View className="flex-row items-start justify-between mb-2">
              <Text className="flex-1 text-[17px] font-semibold text-[#1f2937] pr-3" numberOfLines={2}>
                {recipe.title}
              </Text>
              <View className="flex-row items-center pt-0.5">
                <Ionicons name="time-outline" size={13} color="#6b7280" />
                <Text className="ml-1 text-xs text-gray-500">{totalTime} mins</Text>
              </View>
            </View>

            <View className="flex-row flex-wrap mb-3" style={{ gap: 6 }}>
              {tags.map((tag, index) => {
                const variants = [
                  { backgroundColor: "#FAEEDA", color: "#633806" },
                  { backgroundColor: "#E6F1FB", color: "#0C447C" },
                  { backgroundColor: "#EAF3DE", color: "#27500A" },
                  { backgroundColor: "#E1F5EE", color: "#085041" },
                ];
                const variant = variants[index % variants.length];
                return (
                  <View key={`${recipe.id}-tag-${index}`} className="rounded-xl px-2.5 py-1" style={{ backgroundColor: variant.backgroundColor }}>
                    <Text className="text-[10px] font-semibold" style={{ color: variant.color }}>{tag}</Text>
                  </View>
                );
              })}
            </View>

            <Text className="text-sm leading-6 text-gray-500 mb-3">{getRecipePreview(recipe)}</Text>
          </View>

          <View className="flex-row border-t" style={{ borderTopColor: "#e5e7eb" }}>
            <TouchableOpacity
              className="flex-1 flex-row items-center justify-center py-3.5"
              style={{ borderRightWidth: 1, borderRightColor: "#e5e7eb" }}
              onPress={() => setDetailRecipe(recipe)}
              activeOpacity={0.85}
            >
              <Ionicons name="eye-outline" size={15} color="#1D9E75" />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">View full dish</Text>
            </TouchableOpacity>

            <TouchableOpacity
              className={`flex-1 flex-row items-center justify-center py-3.5 ${isSelected ? "bg-[#F0FAF5]" : "bg-white"}`}
              onPress={() => toggleRecipeSelection(recipe.id)}
              activeOpacity={0.85}
            >
              <Ionicons name={isSelected ? "checkmark" : "add"} size={15} color="#1D9E75" />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">
                {isSelected ? "Added" : "Add to plan"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <TouchableOpacity
        key={recipe.id}
        className="mr-4"
        style={{ width: 185 }}
        onPress={() => toggleRecipeSelection(recipe.id)}
        activeOpacity={0.8}
      >
        <View className={`rounded-2xl overflow-hidden border-2 ${isSelected ? "border-amber-500" : "border-gray-100"}`}>
          <View className="h-40 bg-gray-200">
            {recipe.food_image ? (
              <Image source={{ uri: recipe.food_image }} className="w-full h-full" resizeMode="cover" />
            ) : (
              <View className="w-full h-full items-center justify-center bg-gray-100">
                <Ionicons name="restaurant-outline" size={36} color="#d1d5db" />
              </View>
            )}
            <View className="absolute top-2 right-2">
              {isSelected ? (
                <View className="w-7 h-7 rounded-full bg-amber-500 items-center justify-center">
                  <Ionicons name="checkmark" size={18} color="#fff" />
                </View>
              ) : (
                <View className="w-7 h-7 rounded-full bg-white/80 border border-gray-300 items-center justify-center">
                  <Ionicons name="add" size={16} color="#9ca3af" />
                </View>
              )}
            </View>
          </View>

          <View className="px-3 pt-2.5 pb-2">
            <Text className="text-sm font-semibold text-gray-800" numberOfLines={1}>{recipe.title}</Text>
            <View className="flex-row items-center mt-1 mb-1.5">
              <Ionicons name="time-outline" size={13} color="#f59e0b" />
              <Text className="text-xs text-gray-400 ml-1">{totalTime} mins</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
              {mealTypes.slice(0, 1).map((t, i) => (
                <View key={`mt-${i}`} className="bg-amber-100 rounded-full px-2 py-0.5">
                  <Text className="text-[9px] font-semibold text-amber-700">{t}</Text>
                </View>
              ))}
              {courseTypes.slice(0, 1).map((t, i) => (
                <View key={`ct-${i}`} className="bg-blue-50 rounded-full px-2 py-0.5">
                  <Text className="text-[9px] font-semibold text-blue-600">{t}</Text>
                </View>
              ))}
              {foodCategories.slice(0, 1).map((t, i) => (
                <View key={`fc-${i}`} className="bg-emerald-50 rounded-full px-2 py-0.5">
                  <Text className="text-[9px] font-semibold text-emerald-700">{t}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {detailRecipe ? (
        <MealPlanDishDetailScreen
          recipe={detailRecipe}
          isSelected={selectedRecipes.includes(detailRecipe.id)}
          onBack={() => setDetailRecipe(null)}
          onToggleSelect={() => toggleRecipeSelection(detailRecipe.id)}
          selectButtonLabel={isAssignmentMode ? "Select this dish" : "Add to meal plan"}
          selectedButtonLabel={isAssignmentMode ? "Selected for assignment" : "Added to selection"}
          onCookNow={handleCookNow}
        />
      ) : showSelectedRecipes ? (
        <MealPlanSelectedDishesScreen
          recipes={selectedRecipeObjects}
          onBack={() => setShowSelectedRecipes(false)}
          onRemove={toggleRecipeSelection}
          onConfirm={handleConfirmSelection}
          confirmButtonLabel={isAssignmentMode ? "Assign selected dishes" : "Add to meal plan"}
        />
      ) : (
        <MealPlanBrowseMealsScreen
          selectionToastMessage={selectionToastMessage}
          selectionToastAnim={selectionToastAnim}
          onBack={handleBack}
          onOpenSelected={() => setShowSelectedRecipes(true)}
          selectedCount={selectedRecipes.length}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          allFilterTags={allFilterTags}
          activeCuisineFilter={activeCuisineFilter}
          setActiveCuisineFilter={setActiveCuisineFilter}
          recipesLoading={recipesLoading}
          usePantry={false}
          displayedRecipes={displayedRecipes}
          recipesRefreshing={recipesRefreshing}
          refreshRecipes={async () => {
            setRecipesRefreshing(true);
            await fetchBrowseRecipes();
            setRecipesRefreshing(false);
          }}
          renderRecipeCard={renderRecipeCard}
          onConfirmSelection={handleConfirmSelection}
          headerTitle={isAssignmentMode ? "Browse meal for assignment" : "Browse meal"}
          confirmButtonLabel={isAssignmentMode ? "Assign selected dishes" : "Add to meal plan"}
          selectedButtonLabel={
            isAssignmentMode
              ? `${selectedRecipes.length} dish${selectedRecipes.length === 1 ? "" : "es"} selected`
              : undefined
          }
        />
      )}
    </SafeAreaView>
  );
};

export default BrowseRecipeScreen;
