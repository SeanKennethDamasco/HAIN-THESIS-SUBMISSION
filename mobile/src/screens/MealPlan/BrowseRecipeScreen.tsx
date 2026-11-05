import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  Animated,
  Easing,
  ActivityIndicator,
  InteractionManager,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addDays, eachDayOfInterval, format, parseISO } from "date-fns";
import SheetModal, { SheetSlide } from "../../components/SheetModal";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { hainAlert } from "../../components/hainAlert";
import { handlePlanLimitError } from "../../utils/planUpsell";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import ApiClient from "../../api/client";
import { Recipe } from "../../api/recipesApi";
import { MealPlanStackParamList } from "../../navigation/types";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import { useAuthStore } from "../../store/authStore";
import MealPlanBrowseMealsScreen from "./MealPlanBrowseMealsScreen";
import MealPlanDishDetailScreen from "./MealPlanDishDetailScreen";
import MealPlanSelectedDishesScreen from "./MealPlanSelectedDishesScreen";

import { showDishAdded } from "../../components/DishAddedPopup";
import { matchesFoodSearch } from "../../utils/foodSearch";
import WarningRibbon, { hasDishWarning } from "../../components/WarningRibbon";
import { browseShowParams, useSuggestionPrefsStore } from "../../store/suggestionPrefsStore";
// ─── Helpers ─────────────────────────────────────────────────────────────────

const MEAL_SELECTION_CARD_THEMES = [
  { background: "#E1F5EE", accent: "#1D9E75", title: "#0F6E56" },
  { background: "#FAEEDA", accent: "#854F0B", title: "#633806" },
  { background: "#EEEDFE", accent: "#534AB7", title: "#4338CA" },
];

const shuffle = <T,>(arr: T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Mixes the list, but dishes that fit the user's Interests (the server
// marks them `forYou`) stay in front, and dishes shown despite an allergen
// or disliked food (Settings) stay last.
const shuffleArray = <T,>(arr: T[]): T[] => {
  const flagged = (item: T) => {
    const r = item as { allergenWarning?: string[]; dislikedWarning?: string[] };
    return hasDishWarning(r?.allergenWarning, r?.dislikedWarning);
  };
  const isForYou = (item: T) => Boolean((item as { forYou?: boolean })?.forYou) && !flagged(item);
  return [
    ...shuffle(arr.filter(isForYou)),
    ...shuffle(arr.filter((item) => !isForYou(item) && !flagged(item))),
    ...shuffle(arr.filter(flagged)),
  ];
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

/**
 * `embedded`: shown inline under the Meal Plan search bar (no own header);
 * `query` comes from that search bar and `onClose` returns to the tabs.
 */
const BrowseRecipeScreen = ({
  embedded = false,
  query,
  onClose,
  onAdded,
}: {
  embedded?: boolean;
  query?: string;
  onClose?: () => void;
  /** Dishes were added to a plan on this day (YYYY-MM-DD). */
  onAdded?: (dateKey: string) => void;
} = {}) => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const selectionTarget = useMealPlanDraftStore((s) => s.selectionTarget);
  const setSelectionTarget = useMealPlanDraftStore((s) => s.setSelectionTarget);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [recipesRefreshing, setRecipesRefreshing] = useState(false);
  const [ownSearchQuery, setSearchQuery] = useState("");
  const searchQuery = embedded ? query ?? "" : ownSearchQuery;
  const leave = () => (embedded && onClose ? onClose() : navigation.goBack());
  const Wrapper: any = embedded ? View : SafeAreaView;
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
  // Freemium's "Limited" browse: the server sent only the top recipes.
  const [recipesLimited, setRecipesLimited] = useState(false);
  // "For you": only dishes that match the user's Interests (on by default
  // when they picked some); "All" mixes every cuisine.
  const hasInterests = (useAuthStore((s) => s.user?.interests) ?? []).length > 0;
  const [forYou, setForYou] = useState(hasInterests);
  const [forYouAvailable, setForYouAvailable] = useState(hasInterests);
  // Assigning to a Breakfast/Lunch/Dinner/Snack slot: only dishes for that meal.
  const slotMealType = useMealPlanDraftStore((s) =>
    s.selectionTarget
      ? s.mealAssignments[s.selectionTarget.dateKey]?.[s.selectionTarget.slotIndex]?.label
      : undefined,
  );
  const fetchBrowseRecipes = async (options: { newMix?: boolean } = {}) => {
    setRecipesLoading(true);
    try {
      const params: Record<string, string> = {
        limit: "600",
        // Only dishes that fit the user's diet, allergens and dislikes
        // (unless Settings → Meal Suggestions shows allergen/disliked ones).
        personalize: "1",
        ...browseShowParams(),
      };
      if (forYou && hasInterests) params.for_you = "1";
      if (slotMealType) params.meal_type = slotMealType;
      // Pull to refresh: a different mix of dishes.
      if (options.newMix) params.seed = String(Date.now());
      const response = await ApiClient.get("/meals/browse", { params });
      setRecipes(shuffleArray(response.data || []));
      setRecipesLimited(response.headers?.["x-results-limited"] === "true");
      // No dish matches the interests: hide "For you" and show everything.
      if (params.for_you && response.headers?.["x-for-you"] === "false") {
        setForYouAvailable(false);
        setForYou(false);
      }
    } catch {
      setRecipes([]);
    } finally {
      setRecipesLoading(false);
    }
  };

  // Settings → Meal Suggestions changes what the list may include.
  const hideAllergenDishes = useSuggestionPrefsStore((st) => st.hideAllergenDishes);
  const hideDislikedDishes = useSuggestionPrefsStore((st) => st.hideDislikedDishes);
  useEffect(() => {
    fetchBrowseRecipes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forYou, slotMealType, hideAllergenDishes, hideDislikedDishes]);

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
        // Big 5-second popup with the dish photo (replaces the small banner).
        showDishAdded({ title: recipe?.title ?? "Dish", image: recipe?.food_image ?? null });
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
      leave();
      return;
    }

    setSelectedRecipes([]);
    setShowSelectedRecipes(false);
    if (embedded && onClose) onClose();
    else navigation.navigate("MealPlanHome");
  };

  const handleBack = () => {
    setSelectedRecipes([]);
    setShowSelectedRecipes(false);
    setDetailRecipe(null);
    if (selectionTarget) {
      setSelectionTarget(null);
    }
    leave();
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
      result = result.filter((r) => matchesFoodSearch(r.title, search));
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
          <TouchableOpacity activeOpacity={0.9} onPress={() => openSuggestionDetail(recipe)}>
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
              {/* Shown despite an allergen / disliked food (Settings) */}
              <WarningRibbon allergens={recipe.allergenWarning} dislikes={recipe.dislikedWarning} />
              {/* In your picks: small meal-plan mark */}
              {isSelected && (
                <View
                  accessibilityLabel="In your picks"
                  style={{
                    position: "absolute",
                    top: 10,
                    right: 10,
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: "rgba(17,17,17,0.85)",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <MaterialIcons name="event-available" size={18} color="#fff" />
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
              onPress={() => openSuggestionDetail(recipe)}
              activeOpacity={0.85}
            >
              <Ionicons name="eye-outline" size={15} color="#1D9E75" />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">View full dish</Text>
            </TouchableOpacity>

            {/* Added → the button clearly says "Remove" */}
            <TouchableOpacity
              className="flex-1 flex-row items-center justify-center py-3.5 bg-white"
              onPress={() => toggleRecipeSelection(recipe.id)}
              activeOpacity={0.85}
              accessibilityLabel={isSelected ? `Remove ${recipe.title} from your picks` : `Add ${recipe.title} to plan`}
            >
              <Ionicons name={isSelected ? "close" : "add"} size={16} color={isSelected ? "#dc2626" : "#194132"} />
              <Text className="ml-2 text-sm font-semibold" style={{ color: isSelected ? "#dc2626" : "#194132" }}>
                {isSelected ? "Remove" : "Add to plan"}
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
        <View className={`rounded-2xl overflow-hidden border-2 ${isSelected ? "border-[#2F6B52]" : "border-gray-100"}`}>
          <View className="h-40 bg-gray-200">
            {recipe.food_image ? (
              <Image source={{ uri: recipe.food_image }} className="w-full h-full" resizeMode="cover" />
            ) : (
              <View className="w-full h-full items-center justify-center bg-gray-100">
                <Ionicons name="restaurant-outline" size={36} color="#d1d5db" />
              </View>
            )}
            {/* Shown despite an allergen / disliked food (Settings) */}
            <WarningRibbon allergens={recipe.allergenWarning} dislikes={recipe.dislikedWarning} />
            <View className="absolute top-2 right-2">
              {isSelected ? (
                <View className="w-7 h-7 rounded-full bg-[#2F6B52] items-center justify-center">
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

  // "View full dish" opens the same dish screen as meal suggestions.
  const openSuggestionDetail = (recipe: Recipe) => {
    (navigation as any).navigate("SuggestionDetail", {
      recipeId: (recipe as any).recipe_id ?? recipe.id ?? undefined,
      name: recipe.title,
      description: recipe.description ?? "",
      food_image: recipe.food_image,
      cooking_time: String(
        (recipe as any).cooking_time ?? ((recipe.prepTime || 0) + (recipe.cookTime || 0) || 45),
      ),
      servings: recipe.servings ?? 2,
      region: (recipe as any).region ?? "",
      matched_ingredients: [],
      missing_ingredients: [],
      ingredients: (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map((i: any) =>
        typeof i === "object" && i !== null
          ? { name: i.name || String(i), amount: i.quantity ?? i.amount ?? 1, unit: i.unit || "pc" }
          : { name: String(i), amount: 1, unit: "pc" },
      ),
      instructions: recipe.instructions ?? [],
    });
  };

  // ─── Selection tray + "Where should these go?" ─────────────────────────────
  const insets = useSafeAreaInsets();
  const currentMealPlan = useMealPlanStore((s) => s.currentMealPlan);
  const addMealsToPlan = useMealPlanStore((s) => s.addMealsToPlan);
  const saveMealPlan = useMealPlanStore((s) => s.saveMealPlan);
  const [listOpen, setListOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [placeDate, setPlaceDate] = useState<string>(format(new Date(), "yyyy-MM-dd"));
  const [placeMeal, setPlaceMeal] = useState<string>("Lunch");
  const [placing, setPlacing] = useState(false);
  const trayAnim = useRef(new Animated.Value(0)).current;
  const hasSelection = selectedRecipes.length > 0;
  useEffect(() => {
    Animated.timing(trayAnim, {
      toValue: hasSelection ? 1 : 0,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [hasSelection, trayAnim]);

  const todayKey = format(new Date(), "yyyy-MM-dd");
  // Days you can pick: the active plan's days, or the next 7 days for a new plan.
  const placeDays = useMemo(() => {
    if (currentMealPlan?.startDate && currentMealPlan?.endDate) {
      return eachDayOfInterval({
        start: parseISO(currentMealPlan.startDate),
        end: parseISO(currentMealPlan.endDate),
      }).map((d) => format(d, "yyyy-MM-dd"));
    }
    return Array.from({ length: 7 }, (_, i) => format(addDays(new Date(), i), "yyyy-MM-dd"));
  }, [currentMealPlan?.startDate, currentMealPlan?.endDate]);
  const placeMeals = useMemo(() => {
    const custom = (currentMealPlan?.days ?? [])
      .flatMap((d) => (d.customMeals ?? []).map((c) => c.label))
      .filter(Boolean);
    return Array.from(new Set(["Breakfast", "Lunch", "Dinner", ...custom, "Snack"]));
  }, [currentMealPlan?.days]);

  const openPlaceSheet = () => {
    setListOpen(false);
    // Default day: today if it's in range, else the first day.
    setPlaceDate(placeDays.includes(todayKey) ? todayKey : placeDays[0]);
    // Default meal: from the dishes' tags (e.g. Tamagoyaki → Breakfast).
    const tags = selectedRecipeObjects.flatMap((r) => getMealSelectionTags(r).map((t) => String(t).toLowerCase()));
    const fromTags = placeMeals.find((m) => tags.includes(m.toLowerCase()));
    setPlaceMeal(fromTags ?? "Lunch");
    setTimeout(() => setPlaceOpen(true), listOpen ? 320 : 0);
  };

  const confirmPlacement = async () => {
    if (!hasSelection || placing) return;
    const entries = selectedRecipes.map((id) => ({
      scheduled_date: placeDate,
      meal_type: placeMeal,
      recipe_id: id,
      servings: 1,
    }));
    setPlacing(true);
    try {
      if (currentMealPlan?.id) {
        await addMealsToPlan(currentMealPlan.id, entries);
      } else {
        await saveMealPlan(entries, {
          title: `Week of ${format(parseISO(placeDays[0]), "MMM d")}`,
          startDate: placeDays[0],
          endDate: placeDays[placeDays.length - 1],
        });
      }
      setPlaceOpen(false);
      setSelectedRecipes([]);
      if (embedded && onAdded) onAdded(placeDate);
      else navigation.navigate("MealPlanHome");
    } catch (err: any) {
      if (handlePlanLimitError(err)) return;
      hainAlert(
        "Couldn't Add Dishes",
        err?.response?.data?.error || "Please check your connection and try again.",
      );
    } finally {
      setPlacing(false);
    }
  };

  const trayLabel = isAssignmentMode && selectionTarget
    ? `Add to ${format(parseISO(selectionTarget.dateKey), "EEE")} · ${selectionTarget.mealTypeLabel}`
    : currentMealPlan?.id
      ? "Add to current plan"
      : "Create a plan & add";
  const onTrayPrimary = () => (isAssignmentMode ? handleConfirmSelection() : openPlaceSheet());
  // The tab bar is hidden while browsing, so the tray sits at the bottom edge.
  const trayBottom = insets.bottom + 16;

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <Wrapper className="flex-1 bg-white" {...(embedded ? {} : { edges: ["top"] })}>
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
          resultsLimited={recipesLimited}
          recipesRefreshing={recipesRefreshing}
          refreshRecipes={async () => {
            setRecipesRefreshing(true);
            await fetchBrowseRecipes({ newMix: true });
            setRecipesRefreshing(false);
          }}
          forYouAvailable={forYouAvailable}
          forYou={forYou}
          setForYou={setForYou}
          renderRecipeCard={renderRecipeCard}
          onConfirmSelection={handleConfirmSelection}
          embedded={embedded}
          hideSelectedButton
          extraBottomPadding={hasSelection ? 90 : 0}
          headerTitle={isAssignmentMode ? "Browse meal for assignment" : "Browse meal"}
          confirmButtonLabel={isAssignmentMode ? "Assign selected dishes" : "Add to meal plan"}
          selectedButtonLabel={
            isAssignmentMode
              ? `${selectedRecipes.length} dish${selectedRecipes.length === 1 ? "" : "es"} selected`
              : undefined
          }
        />
      )}

      {/* ── Selection tray: always shows the next step ── */}
      {!detailRecipe && (
        <Animated.View
          pointerEvents={hasSelection ? "auto" : "none"}
          style={{
            position: "absolute",
            left: 14,
            right: 14,
            bottom: trayBottom,
            opacity: trayAnim,
            transform: [{ translateY: trayAnim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
          }}
        >
          <View style={trayStyles.tray}>
            <TouchableOpacity
              onPress={() => setListOpen(true)}
              activeOpacity={0.8}
              accessibilityLabel="Review selected dishes"
              style={{ flexDirection: "row", alignItems: "center", flex: 1 }}
            >
              <View style={{ flexDirection: "row", marginRight: 10 }}>
                {selectedRecipeObjects.slice(0, 3).map((r, i) => (
                  <View key={r.id} style={[trayStyles.thumb, { marginLeft: i === 0 ? 0 : -12, zIndex: 3 - i }]}>
                    {r.food_image ? (
                      <Image source={{ uri: r.food_image }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                    ) : (
                      <Ionicons name="restaurant-outline" size={16} color="#9ca3af" />
                    )}
                  </View>
                ))}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: "#fff", fontSize: 14, fontWeight: "700" }}>
                  {selectedRecipes.length} dish{selectedRecipes.length === 1 ? "" : "es"}
                </Text>
                <Text style={{ color: "rgba(255,255,255,0.65)", fontSize: 11.5 }}>Tap to review</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity onPress={onTrayPrimary} activeOpacity={0.85} style={trayStyles.trayBtn}>
              <Text style={{ color: "#111", fontSize: 13.5, fontWeight: "800" }} numberOfLines={1}>{trayLabel}</Text>
              <Ionicons name="arrow-forward" size={16} color="#111" />
            </TouchableOpacity>
          </View>
        </Animated.View>
      )}

      {/* ── Review picks ── */}
      <SheetModal visible={listOpen} onRequestClose={() => setListOpen(false)} statusBarTranslucent>
        <TouchableOpacity activeOpacity={1} onPress={() => setListOpen(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" }}>
          <SheetSlide style={[trayStyles.sheet, { paddingBottom: insets.bottom + 18 }]} onStartShouldSetResponder={() => true}>
            <View style={trayStyles.handle} />
            <Text style={trayStyles.sheetTitle}>Your picks</Text>
            <Text style={trayStyles.sheetSub}>{selectedRecipes.length} dish{selectedRecipes.length === 1 ? "" : "es"} selected</Text>
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {selectedRecipeObjects.map((r) => (
                <View key={r.id} style={trayStyles.pickRow}>
                  <View style={trayStyles.pickThumb}>
                    {r.food_image ? (
                      <Image source={{ uri: r.food_image }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                    ) : (
                      <Ionicons name="restaurant-outline" size={18} color="#9ca3af" />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }} numberOfLines={1}>{r.title}</Text>
                    <Text style={{ fontSize: 12.5, color: "#6b7280", marginTop: 2 }}>{getRecipeTotalTime(r)} mins</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      toggleRecipeSelection(r.id);
                      if (selectedRecipes.length <= 1) setListOpen(false);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel={`Remove ${r.title}`}
                  >
                    <Ionicons name="close-circle" size={22} color="#9ca3af" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity onPress={onTrayPrimary} activeOpacity={0.85} style={trayStyles.primary}>
              <Text style={{ color: "#fff", fontSize: 15, fontWeight: "800" }}>{trayLabel}</Text>
              <Ionicons name="arrow-forward" size={17} color="#fff" />
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Where should these go? ── */}
      <SheetModal visible={placeOpen} onRequestClose={() => !placing && setPlaceOpen(false)} statusBarTranslucent>
        <TouchableOpacity activeOpacity={1} onPress={() => !placing && setPlaceOpen(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" }}>
          <SheetSlide style={[trayStyles.sheet, { paddingBottom: insets.bottom + 18 }]} onStartShouldSetResponder={() => true}>
            <View style={trayStyles.handle} />
            <Text style={trayStyles.sheetTitle}>Where should these go?</Text>
            <Text style={trayStyles.sheetSub}>
              {currentMealPlan?.title ? `Adding to ${currentMealPlan.title}` : "We'll start a plan for this week"}
            </Text>

            <Text style={trayStyles.label}>Day</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
              {placeDays.map((d) => {
                const on = d === placeDate;
                const date = parseISO(d);
                return (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setPlaceDate(d)}
                    activeOpacity={0.85}
                    style={[trayStyles.dayCard, on && trayStyles.dayCardOn]}
                  >
                    <Text style={[trayStyles.dayNum, on && { color: "#fff" }]}>{format(date, "d")}</Text>
                    <Text style={[trayStyles.dayName, on && { color: "rgba(255,255,255,0.8)" }]}>
                      {d === todayKey ? "Today" : format(date, "EEE")}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={trayStyles.label}>Meal</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {placeMeals.map((m) => {
                const on = m === placeMeal;
                return (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setPlaceMeal(m)}
                    activeOpacity={0.85}
                    style={[trayStyles.mealChip, on && trayStyles.mealChipOn]}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: on ? "#fff" : "#374151" }}>{m}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity onPress={confirmPlacement} disabled={placing} activeOpacity={0.85} style={[trayStyles.primary, placing && { opacity: 0.7 }]}>
              {placing ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={{ color: "#fff", fontSize: 15, fontWeight: "800" }} numberOfLines={1}>
                  Add {selectedRecipes.length} dish{selectedRecipes.length === 1 ? "" : "es"} to {format(parseISO(placeDate), "EEE")} · {placeMeal}
                </Text>
              )}
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>
    </Wrapper>
  );
};

const trayStyles = {
  tray: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    backgroundColor: "#2F6B52",
    borderRadius: 20,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 8,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  thumb: {
    width: 36,
    height: 36,
    borderRadius: 10,
    overflow: "hidden" as const,
    backgroundColor: "#f3f4f6",
    borderWidth: 2,
    borderColor: "#2F6B52",
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  trayBtn: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    backgroundColor: "#fff",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    maxWidth: "58%" as const,
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center" as const, marginBottom: 14 },
  sheetTitle: { fontSize: 20, fontWeight: "800" as const, color: "#111827" },
  sheetSub: { fontSize: 13.5, color: "#6b7280", marginTop: 3, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: "700" as const, color: "#6b7280", letterSpacing: 0.6, marginTop: 6, marginBottom: 8, textTransform: "uppercase" as const },
  dayCard: { width: 56, height: 62, borderRadius: 14, backgroundColor: "#ECEFF1", alignItems: "center" as const, justifyContent: "center" as const },
  dayCardOn: { backgroundColor: "#2F6B52" },
  dayNum: { fontSize: 19, color: "#1f2328" },
  dayName: { fontSize: 11.5, color: "#5b6168", marginTop: 1 },
  mealChip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: "#ECEFF1" },
  mealChipOn: { backgroundColor: "#2F6B52" },
  primary: {
    marginTop: 20,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#2F6B52",
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 8,
  },
  pickRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  pickThumb: { width: 48, height: 48, borderRadius: 12, overflow: "hidden" as const, backgroundColor: "#f3f4f6", alignItems: "center" as const, justifyContent: "center" as const },
};

export default BrowseRecipeScreen;
