import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  useNavigation,
  useRoute,
  RouteProp,
  NavigationProp,
} from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";
import { usePantryStore } from "../../store/pantryStore";
import { pantryHas } from "../../utils/ingredientMatch";
import { useGroceryStore } from "../../store/groceryStore";
import { groceryApi } from "../../api/groceryApi";
import recipesApi from "../../api/recipesApi";
import { pantryApi } from "../../api/pantryApi";
import { hainAlert } from "../../components/hainAlert";
import { showPantryChange } from "../../components/PantryChangePopup";
import { addIngredientToGrocery } from "../../utils/addToGrocery";
import { currentTier, ensureGroceryFolderRoom, showPlanLimit } from "../../utils/planUpsell";
import { planLimits } from "../../constants/planLimits";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import { useFormatAmount } from "../../utils/formatAmount";
import MeasurementToggle from "../../components/MeasurementToggle";
import { SkeletonList } from "../../components/Skeleton";
const SUBSTITUTIONS: Record<string, string[]> = {
  // vinegars
  "sukang tuba": ["white vinegar", "apple cider vinegar", "rice vinegar"],
  "suka": ["white vinegar", "apple cider vinegar", "lemon juice"],
  // soy sauce
  "toyo": ["coconut aminos", "tamari", "worcestershire sauce"],
  "soy sauce": ["coconut aminos", "tamari", "fish sauce"],
  // bay leaf
  "dahon ng laurel": ["dried thyme", "dried oregano", "Italian seasoning"],
  "bay leaf": ["dried thyme", "dried oregano", "Italian seasoning"],
  // black pepper
  "paminta": ["white pepper", "cayenne (less)", "lemon pepper"],
  "black pepper": ["white pepper", "cayenne (less)", "lemon pepper"],
  // garlic
  "bawang": ["garlic powder", "garlic paste", "shallots"],
  "garlic": ["garlic powder", "garlic paste", "shallots"],
  // onion
  "sibuyas": ["shallots", "leeks", "onion powder"],
  "onion": ["shallots", "leeks", "onion powder"],
  // cooking oil
  "mantika": ["vegetable oil", "coconut oil", "canola oil"],
  "cooking oil": ["vegetable oil", "coconut oil", "canola oil"],
  // water
  "tubig": ["broth", "coconut water", "stock"],
  "water": ["broth", "stock", "coconut water"],
  // pork
  "baboy": ["chicken", "beef", "tofu"],
  "pork": ["chicken", "beef", "tofu"],
  // chicken
  "manok": ["pork", "tofu", "fish fillet"],
  "chicken": ["pork", "tofu", "fish fillet"],
  // fish sauce
  "patis": ["soy sauce", "salt", "oyster sauce"],
  "fish sauce": ["soy sauce", "salt", "oyster sauce"],
  // coconut milk
  "gata": ["evaporated milk", "heavy cream", "almond milk"],
  "coconut milk": ["evaporated milk", "heavy cream", "almond milk"],
  // shrimp paste
  "bagoong": ["fish sauce + salt", "miso paste", "anchovy paste"],
  // tamarind
  "sampalok": ["lime juice", "lemon juice", "calamansi juice"],
  "tamarind": ["lime juice", "lemon juice", "calamansi juice"],
  // calamansi
  "calamansi": ["lime juice", "lemon juice", "orange juice"],
  // ginger
  "luya": ["ginger powder", "galangal", "turmeric (milder)"],
  "ginger": ["ginger powder", "galangal", "ground ginger"],
  // lemongrass
  "tanglad": ["lemon zest", "lemon verbena", "lemon juice"],
  "lemongrass": ["lemon zest", "lemon verbena", "lime zest"],
  // tomato
  "kamatis": ["tomato paste + water", "canned tomatoes", "tomato sauce"],
  "tomato": ["tomato paste + water", "canned tomatoes", "tomato sauce"],
  // eggplant
  "talong": ["zucchini", "mushrooms", "squash"],
  "eggplant": ["zucchini", "mushrooms", "squash"],
  // bitter melon
  "ampalaya": ["zucchini", "cucumber", "green beans"],
  "bitter melon": ["zucchini", "cucumber", "green beans"],
  // green onion
  "sibuyas dahon": ["chives", "leeks", "spring onion"],
  "green onion": ["chives", "leeks", "spring onion"],
  // annatto
  "atsuete": ["paprika", "turmeric", "tomato paste (for color)"],
  "annatto": ["paprika", "turmeric", "tomato paste (for color)"],
};

function getSubstitutions(ingName: string): string[] {
  const lower = ingName.toLowerCase().trim();
  for (const [key, subs] of Object.entries(SUBSTITUTIONS)) {
    if (lower.includes(key) || key.includes(lower)) return subs;
  }
  return [];
}

const REPORT_REASONS = [
  {
    key: "inaccurate_recipe",
    label: "Inaccurate Recipe",
    sublabel: "Wrong ingredients or steps",
  },
  {
    key: "harmful_content",
    label: "Harmful Content",
    sublabel: "Could cause injury or illness",
  },
  {
    key: "inappropriate_content",
    label: "Inappropriate Content",
    sublabel: "Offensive or unsuitable content",
  },
  {
    key: "false_information",
    label: "False Information",
    sublabel: "Misleading or fake details",
  },
  { key: "other", label: "Others", sublabel: "" },
];

type RouteProps = RouteProp<RootStackParamList, "SuggestionDetail">;

// Substitutions are a plan feature (3 per recipe on Freemium, 10 on Basic):
// remembers, per recipe, which ingredients' substitutes were already opened
// this session so reopening one doesn't use up another.
const viewedSubstitutions = new Map<string, Set<string>>();

const SuggestionDetailScreen = () => {
  const fmtAmount = useFormatAmount();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProps>();
  const {
    recipeId,
    suggestionId,
    name,
    food_image,
    cooking_time,
    servings: defaultServings,
    region,
    matched_ingredients,
    missing_ingredients,
    ingredients,
    instructions,
  } = params;

  // Record that the user opened this AI suggestion — best-effort feedback
  // signal, only fires when this screen was reached from an AI suggestion
  // (suggestionId is unset for browsed/DB recipes).
  useEffect(() => {
    if (suggestionId) {
      pantryApi.acceptSuggestion(suggestionId).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionId]);

  // `defaultServings` can arrive as a numeric string from route params —
  // always coerce with Number() so the +/- stepper below does real
  // arithmetic instead of string concatenation (e.g. "6" + 1 === "61").
  const numericDefaultServings = Number(defaultServings) || 4;
  const [servings, setServings] = useState(numericDefaultServings);
  const [addedIngredients, setAddedIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [loadingIngredients, setLoadingIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [resolvedIngredients, setResolvedIngredients] = useState(
    ingredients || [],
  );
  const [resolvedInstructions, setResolvedInstructions] = useState(
    instructions || [],
  );
  const [resolvedImage, setResolvedImage] = useState(food_image);
  const [resolvedRegion, setResolvedRegion] = useState(region);
  const [resolvedCookingTime, setResolvedCookingTime] = useState(cooking_time);
  const [isLoadingRecipe, setIsLoadingRecipe] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isBookmarking, setIsBookmarking] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedReason, setSelectedReason] = useState("");
  const [isReporting, setIsReporting] = useState(false);
  const [isAddingToGrocery, setIsAddingToGrocery] = useState(false);
  // Per-ingredient "Add to Pantry / Add to Grocery List" choice. Only a
  // pantry add turns the + into a check; grocery adds keep the +.
  const [ingredientChoice, setIngredientChoice] = useState<string | null>(null);
  const [groceryAddedIngredients, setGroceryAddedIngredients] = useState<Set<string>>(
    new Set(),
  );
  const [expandedSubs, setExpandedSubs] = useState<Set<number>>(new Set());
  const substitutionCap = planLimits(currentTier()).substitutionsPerRecipe;
  const toggleSubstitutes = (index: number, ingredientName: string) => {
    if (!expandedSubs.has(index)) {
      const key = String(recipeId ?? name);
      const viewed = viewedSubstitutions.get(key) ?? new Set<string>();
      const ingredientKey = ingredientName.trim().toLowerCase();
      if (!viewed.has(ingredientKey) && viewed.size >= substitutionCap) {
        showPlanLimit({
          message: `Your plan shows substitutes for ${substitutionCap} ingredients per recipe.`,
          icon: "swap-horizontal-outline",
        });
        return;
      }
      viewed.add(ingredientKey);
      viewedSubstitutions.set(key, viewed);
    }
    setExpandedSubs((prev) => {
      const next = new Set(prev);
      next.has(index) ? next.delete(index) : next.add(index);
      return next;
    });
  };

  const { addItem } = usePantryStore();
  const pantryItems = usePantryStore((st) => st.items);
  // Opened without a pantry match (Meal Plan, Browse recipes): check the
  // ingredients against the real pantry here instead of assuming you have all.
  const hasPassedMatch = matched_ingredients.length > 0 || missing_ingredients.length > 0;
  useEffect(() => {
    if (!hasPassedMatch && pantryItems.length === 0) usePantryStore.getState().loadItems().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pantryNames = useMemo(
    () => pantryItems.map((it: any) => String(it.ingredient_name || "")).filter(Boolean),
    [pantryItems],
  );
  const { createFolder, loadFolders } = useGroceryStore();

  const handleToggleBookmark = async () => {
    if (!recipeId || isBookmarking) return;
    setIsBookmarking(true);
    try {
      if (isBookmarked) {
        await recipesApi.unbookmarkRecipe(recipeId);
        setIsBookmarked(false);
      } else {
        // suggestionId is only set when this screen was reached from an
        // actual AI/Ino suggestion — other entry points (browsing, grocery,
        // meal plan) land here for a plain DB recipe.
        await recipesApi.bookmarkRecipe(recipeId, suggestionId ? "ai" : "official");
        setIsBookmarked(true);
      }
    } catch {
      hainAlert("Error", "Could not update bookmark. Try again.");
    } finally {
      setIsBookmarking(false);
    }
  };

  const handleReport = async () => {
    if (!selectedReason) {
      hainAlert(
        "Select a reason",
        "Please select a reason before submitting.",
      );
      return;
    }
    if (!recipeId) {
      hainAlert("Error", "Cannot report this recipe.");
      return;
    }
    setIsReporting(true);
    try {
      await recipesApi.reportRecipe(
        recipeId,
        selectedReason,
        undefined,
        "suggested_meal",
      );
      setShowReportModal(false);
      setSelectedReason("");
      hainAlert(
        "Report Submitted",
        "Thank you. Our team will review this recipe.",
      );
    } catch (err: any) {
      if (err?.response?.status === 409) {
        hainAlert(
          "Already Reported",
          "You have already reported this recipe.",
        );
      } else {
        hainAlert("Error", "Could not submit report. Try again.");
      }
    } finally {
      setIsReporting(false);
    }
  };

  const scale = Number(servings) / numericDefaultServings;
  const displayedIngredients = useMemo(
    () => (Array.isArray(resolvedIngredients) ? resolvedIngredients : []),
    [resolvedIngredients],
  );
  const displayedInstructions = useMemo(
    () => (Array.isArray(resolvedInstructions) ? resolvedInstructions : []),
    [resolvedInstructions],
  );

  useEffect(() => {
    let isMounted = true;

    // Normalize whatever ingredient format we received so .name is always present
    const normalizeIngs = (arr: any[]): typeof ingredients => {
      if (!Array.isArray(arr)) return [];
      return arr.map((i: any) => {
        if (typeof i === "object" && i !== null) {
          return {
            name: i.name || String(i),
            amount: i.quantity ?? i.amount ?? 1,
            unit: i.unit || "pc",
          };
        }
        return { name: String(i), amount: 1, unit: "pc" };
      });
    };

    const passedIngredients = normalizeIngs(ingredients || []);
    const passedInstructions = Array.isArray(instructions) ? instructions : [];

    console.log("[SuggestionDetail] recipeId:", recipeId, "name:", name);
    console.log(
      "[SuggestionDetail] passedIngredients.length:",
      passedIngredients.length,
    );
    console.log(
      "[SuggestionDetail] passedInstructions.length:",
      passedInstructions.length,
    );
    console.log(
      "[SuggestionDetail] raw ingredients param:",
      JSON.stringify(ingredients?.slice(0, 3)),
    );

    // If we already have full data, use it directly — no fetch needed
    if (passedIngredients.length > 0 && passedInstructions.length > 0) {
      setResolvedIngredients(passedIngredients);
      setResolvedInstructions(passedInstructions);
      return;
    }

    const loadFullRecipe = async () => {
      try {
        setIsLoadingRecipe(true);

        // Step 1: try fetching by ID
        let fullRecipe: any = null;
        if (recipeId) {
          try {
            fullRecipe = await recipesApi.getRecipeById(recipeId);
            console.log(
              "[SuggestionDetail] getRecipeById result ingredients:",
              fullRecipe?.ingredients?.length,
              JSON.stringify(fullRecipe?.ingredients?.slice(0, 2)),
            );
          } catch (e) {
            console.log("[SuggestionDetail] getRecipeById failed:", e);
          }
        }

        // Step 2: if ID lookup returned no ingredients, try searching by name
        if (
          (!fullRecipe ||
            !Array.isArray(fullRecipe.ingredients) ||
            fullRecipe.ingredients.length === 0) &&
          name
        ) {
          try {
            console.log(
              "[SuggestionDetail] falling back to name search:",
              name,
            );
            const results = await recipesApi.getRecipes({
              search: name,
              limit: 5,
            });
            console.log(
              "[SuggestionDetail] name search results:",
              results.length,
              results.map((r) => r.title),
            );
            const match = results.find(
              (r) =>
                r.title?.toLowerCase() === name.toLowerCase() ||
                r.title?.toLowerCase().includes(name.toLowerCase()),
            );
            if (match) {
              fullRecipe = match;
              console.log(
                "[SuggestionDetail] matched by name, ingredients:",
                match.ingredients?.length,
              );
            }
          } catch (e) {
            console.log("[SuggestionDetail] name search failed:", e);
          }
        }

        if (!isMounted || !fullRecipe) return;

        const ings = normalizeIngs(fullRecipe.ingredients || []);
        setResolvedIngredients(ings);
        setResolvedInstructions(fullRecipe.instructions || []);
        setResolvedImage(
          fullRecipe.food_image ?? fullRecipe.image ?? food_image,
        );
        setResolvedRegion(fullRecipe.region || region);
        setResolvedCookingTime(
          String(
            fullRecipe.cooking_time ??
              fullRecipe.cookingTime ??
              ((fullRecipe.prepTime || 0) + (fullRecipe.cookTime || 0) ||
                cooking_time),
          ),
        );
      } finally {
        if (isMounted) setIsLoadingRecipe(false);
      }
    };

    loadFullRecipe();

    return () => {
      isMounted = false;
    };
  }, [recipeId, ingredients, instructions, food_image, region, cooking_time]);

  const isMissing = (ingName: string | undefined) => {
    if (!ingName) return false;
    if (!hasPassedMatch) return !pantryHas(ingName, pantryNames);
    // Same strict matching as the pantry check: "Egg Plants" is the missing
    // "eggplant", and "Eggs" isn't. (Substring checks missed the first and
    // could hit unrelated names.)
    return missing_ingredients.some((m) => pantryHas(ingName, [m]));
  };

  const handleAddIngredient = (ingName: string) => {
    if (addedIngredients.has(ingName) || loadingIngredients.has(ingName))
      return;
    setIngredientChoice(ingName);
  };

  const handleAddIngredientTo = async (target: "pantry" | "grocery") => {
    const ingName = ingredientChoice;
    if (!ingName) return;
    setIngredientChoice(null);
    setLoadingIngredients((prev) => new Set(prev).add(ingName));
    try {
      if (target === "pantry") {
        await addItem({ name: ingName });
        setAddedIngredients((prev) => new Set(prev).add(ingName));
        showPantryChange({ action: "added", names: [ingName] });
      } else if (await addIngredientToGrocery(ingName)) {
        setGroceryAddedIngredients((prev) => new Set(prev).add(ingName));
      }
    } catch {
      hainAlert(
        "Error",
        `Could not add ${ingName} to your ${target === "pantry" ? "pantry" : "grocery list"}.`,
      );
    } finally {
      setLoadingIngredients((prev) => {
        const next = new Set(prev);
        next.delete(ingName);
        return next;
      });
    }
  };

  // Already have this dish's ingredient list? Tell the user instead of
  // silently making a duplicate.
  const findExistingRecipeFolder = async () => {
    await loadFolders().catch(() => {});
    const folders = useGroceryStore.getState().folders;
    const listName = `${name} Ingredient List`.trim().toLowerCase();
    return folders.find(
      (f) =>
        (recipeId && f.recipeId && String(f.recipeId) === String(recipeId)) ||
        f.name?.trim().toLowerCase() === listName,
    );
  };

  const handleAddAllToGrocery = async () => {
    if (isAddingToGrocery || displayedIngredients.length === 0) return;
    const existing = await findExistingRecipeFolder();
    if (existing) {
      hainAlert(
        "Already in Your Grocery List",
        `"${existing.name}" already has this dish's ingredients.`,
        [
          { text: "Close", style: "cancel" },
          {
            text: "View grocery list",
            onPress: () =>
              (navigation as any).navigate("GroceryItem", {
                folderId: existing.id,
                folderName: existing.name,
                folderCategory: existing.category ?? "Meals & Recipe",
              }),
          },
        ],
        { variant: "info", icon: "bag-check-outline" },
      );
      return;
    }

    if (isAddingToGrocery || displayedIngredients.length === 0) return;
    if (!ensureGroceryFolderRoom()) return;
    setIsAddingToGrocery(true);
    try {
      const folderId = Date.now().toString();
      const folderName = `${name} Ingredient List`;
      await createFolder({
        id: folderId,
        name: folderName,
        category: "Meals & Recipe",
        icon: "Meals & Recipe",
        imageUrl: resolvedImage ?? undefined,
        recipeId: recipeId ?? undefined,
        source: "recipe",
      });
      const results = await Promise.allSettled(
        displayedIngredients
          .filter((ing) => !!(ing as any).name?.trim())
          .map((ing) =>
            groceryApi.addGroceryItem({
              name: (ing as any).name.trim(),
              quantity:
                (ing as any).amount != null && !isNaN((ing as any).amount)
                  ? String((ing as any).amount)
                  : undefined,
              unit: (ing as any).unit ?? undefined,
              notes: JSON.stringify({ folderId, category: "Meals & Recipe" }),
            }),
          ),
      );
      const added = results.filter((r) => r.status === "fulfilled").length;
      const failed = results.filter((r) => r.status === "rejected").length;
      // Grocery item limit hit partway: say so instead of "N failed".
      const limitHit = results.find(
        (r): r is PromiseRejectedResult => r.status === "rejected" && !!(r.reason as any)?.response?.data?.limit_reached,
      );
      if (limitHit) {
        const cap = (limitHit.reason as any).response.data.limit;
        showPlanLimit({
          message: `"${folderName}" got ${added} of ${added + failed} ingredients. Your plan allows ${cap} grocery items.`,
        });
        return;
      }
      if (failed > 0) {
        console.warn(
          "Some grocery items failed to add:",
          results.filter((r) => r.status === "rejected"),
        );
      }
      hainAlert(
        "Added to Grocery List",
        `"${folderName}" created with ${added} ingredient${added !== 1 ? "s" : ""}${failed > 0 ? ` (${failed} failed)` : ""}.`,
        [
          { text: "Close", style: "cancel" },
          {
            text: "View grocery list",
            onPress: () =>
              (navigation as any).navigate("GroceryItem", {
                folderId,
                folderName,
                folderCategory: "Meals & Recipe",
              }),
          },
        ],
        { variant: "success", icon: "bag-check-outline" },
      );
    } catch (err) {
      console.error("handleAddAllToGrocery error:", err);
      hainAlert("Error", "Could not create grocery folder. Try again.");
    } finally {
      setIsAddingToGrocery(false);
    }
  };

  // Decimal or fraction (½ cup) — follows the app-wide choice.
  const formatAmount = (amount: number | string) => {
    if (typeof amount === "string") return fmtAmount(amount);
    if (isNaN(Number(amount))) return "—";
    const scaled = amount * scale;
    if (isNaN(scaled)) return "—";
    return fmtAmount(scaled);
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Food Image */}
      <View className="relative">
        {resolvedImage ? (
          <Image
            source={{ uri: resolvedImage }}
            className="w-full"
            style={{ height: 260 }}
            resizeMode="cover"
          />
        ) : (
          <View
            className="w-full bg-gray-100 justify-center items-center"
            style={{ height: 260 }}
          >
            <Ionicons name="restaurant-outline" size={64} color="#194132" />
          </View>
        )}

        {/* Back button */}
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          className="absolute top-4 left-4 w-9 h-9 rounded-full bg-white items-center justify-center shadow"
        >
          <Ionicons name="chevron-back" size={20} color="#374151" />
        </TouchableOpacity>

        {/* Action buttons */}
        <View className="absolute top-4 right-4 flex-row gap-2">
          <TouchableOpacity
            onPress={handleToggleBookmark}
            disabled={isBookmarking}
            className="w-9 h-9 rounded-full  items-center justify-center shadow"
          >
            {isBookmarking ? (
              <ActivityIndicator size="small" color="#374151" />
            ) : (
              <Ionicons
                name={isBookmarked ? "bookmark" : "bookmark-outline"}
                size={20}
                color={isBookmarked ? "#E8763A" : "#374151"}
              />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowReportModal(true)}
            className="w-9 h-9 rounded-full items-center justify-center shadow"
          >
            <Ionicons name="flag-outline" size={20} color="#374151" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 160 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="px-5 pt-4">
          {/* Title */}
          <Text className="text-2xl font-bold text-gray-900">{name}</Text>
          <Text className="text-sm text-gray-400 mt-1">
            {resolvedRegion
              ? `${resolvedRegion} Filipino Recipe`
              : "Classic Filipino Recipe"}
          </Text>

          {/* Time + Ingredient count */}
          <View className="flex-row items-center mt-4 gap-6">
            <View className="flex-row items-center gap-2">
              <Ionicons name="time-outline" size={18} color="#E8763A" />
              <Text className="text-sm text-[#E8763A] font-medium">
                Est. {resolvedCookingTime}
              </Text>
            </View>
            <View className="w-px h-5 bg-gray-200" />
            <View className="flex-row items-center gap-2">
              <Ionicons name="nutrition-outline" size={18} color="#E8763A" />
              <Text className="text-sm text-[#E8763A] font-medium">
                {displayedIngredients.length} Ingredients
              </Text>
            </View>
          </View>

          {/* Ingredients + Servings */}
          <View className="flex-row items-center justify-between mt-6 mb-4">
            <Text className="text-lg font-bold text-gray-900">Ingredients</Text>
            <View className="flex-row items-center gap-3">
              <Text className="text-sm text-gray-500">Servings</Text>
              <TouchableOpacity
                onPress={() => setServings((s) => Math.max(1, Number(s) - 1))}
                className="w-8 h-8 rounded-full border border-gray-200 items-center justify-center"
              >
                <Ionicons name="remove" size={16} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-semibold w-5 text-center">
                {servings}
              </Text>
              <TouchableOpacity
                onPress={() => setServings((s) => Number(s) + 1)}
                className="w-8 h-8 rounded-full border border-gray-200 items-center justify-center"
              >
                <Ionicons name="add" size={16} color="#374151" />
              </TouchableOpacity>
            </View>
          </View>
          <View className="flex-row items-center justify-end mb-3" style={{ gap: 8 }}>
            <Text className="text-xs text-gray-400">Show amounts as</Text>
            <MeasurementToggle />
          </View>

          {/* Ingredient list */}
          {isLoadingRecipe ? (
            <SkeletonList count={6} avatar={40} padding={0} />
          ) : displayedIngredients.length > 0 ? (
            displayedIngredients
              .filter((ing) => ing.name)
              .map((ing, index) => {
                const missing = isMissing(ing.name);
                const subs = missing && !addedIngredients.has(ing.name)
                  ? getSubstitutions(ing.name)
                  : [];
                const isSubExpanded = expandedSubs.has(index);
                return (
                  <View key={index} className="border-b border-gray-100">
                    <View className="flex-row items-center py-3">
                      {/* Icon */}
                      <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center mr-3">
                        <Ionicons name="leaf-outline" size={18} color="#6b7280" />
                      </View>

                      {/* Name + missing label + substitution toggle */}
                      <View className="flex-1">
                        <Text className="text-sm font-medium text-gray-800">
                          {ing.name}
                        </Text>
                        {missing && !addedIngredients.has(ing.name) && (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                            <Text className="text-xs text-[#E8763A]">
                              {groceryAddedIngredients.has(ing.name)
                                ? "Added to grocery list"
                                : "Missing ingredient"}
                            </Text>
                            {subs.length > 0 && (
                              <TouchableOpacity
                                onPress={() => toggleSubstitutes(index, ing.name)}
                                style={{ flexDirection: "row", alignItems: "center" }}
                                activeOpacity={0.7}
                              >
                                <Text style={{ fontSize: 10, color: "#194132", fontWeight: "600" }}>
                                  {isSubExpanded ? "hide subs" : "substitutes?"}
                                </Text>
                                <Ionicons
                                  name={isSubExpanded ? "chevron-up" : "chevron-down"}
                                  size={10}
                                  color="#194132"
                                />
                              </TouchableOpacity>
                            )}
                          </View>
                        )}
                      </View>

                      {/* Amount */}
                      <Text className="text-sm text-gray-600 mr-3">
                        {formatAmount(ing.amount)}
                        {ing.unit && ing.unit !== "pc" ? ` ${ing.unit}` : ""}
                      </Text>

                      {/* Status: a green check when it's in the pantry,
                          otherwise the orange add-to-grocery button */}
                      {!missing ? (
                        <View
                          className="w-8 h-8 items-center justify-center"
                          accessibilityLabel={`${ing.name} is in your pantry`}
                        >
                          <Ionicons name="checkmark" size={22} color="#16A34A" />
                        </View>
                      ) : (
                      <TouchableOpacity
                        onPress={() => missing && handleAddIngredient(ing.name)}
                        activeOpacity={
                          missing &&
                          !addedIngredients.has(ing.name) &&
                          !loadingIngredients.has(ing.name)
                            ? 0.7
                            : 1
                        }
                        className="w-8 h-8 rounded-full items-center justify-center bg-[#E8763A]"
                      >
                        {loadingIngredients.has(ing.name) ? (
                          <ActivityIndicator size="small" color="white" />
                        ) : (
                          <Ionicons
                            name={
                              !missing || addedIngredients.has(ing.name)
                                ? "checkmark"
                                : "add"
                            }
                            size={16}
                            color="white"
                          />
                        )}
                      </TouchableOpacity>
                      )}
                    </View>

                    {/* Substitutions panel */}
                    {isSubExpanded && subs.length > 0 && (
                      <View style={{ backgroundColor: "#f3f4f6", borderRadius: 10, marginHorizontal: 2, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: "700", color: "#6b7280", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.5 }}>
                          Possible substitutes
                        </Text>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                          {subs.map((sub, i) => (
                            <View key={i} style={{ backgroundColor: "#ffffff", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: "#e5e7eb" }}>
                              <Text style={{ fontSize: 12, color: "#111827", fontWeight: "500" }}>{sub}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
          ) : (
            /* Fallback: show matched/missing as simple lists */
            <>
              {matched_ingredients.length === 0 &&
                missing_ingredients.length === 0 && (
                  <View className="py-6 items-center">
                    <Text className="text-sm font-medium text-gray-500 text-center">
                      No ingredients found from database.
                    </Text>
                  </View>
                )}
              {matched_ingredients.length > 0 && (
                <View className="mb-3">
                  <Text className="text-sm font-semibold text-gray-700 mb-2">
                    You have:
                  </Text>
                  {matched_ingredients.map((ing, i) => (
                    <View
                      key={i}
                      className="flex-row items-center py-2 border-b border-gray-100"
                    >
                      <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center mr-3">
                        <Ionicons name="checkmark" size={18} color="#194132" />
                      </View>
                      <Text className="flex-1 text-sm text-gray-800">
                        {ing}
                      </Text>
                      <View className="w-8 h-8 items-center justify-center">
                        <Ionicons name="checkmark" size={22} color="#16A34A" />
                      </View>
                    </View>
                  ))}
                </View>
              )}
              {missing_ingredients.map((ing, i) => (
                <View
                  key={i}
                  className="flex-row items-center py-2 border-b border-gray-100"
                >
                  <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center mr-3">
                    <Ionicons name="leaf-outline" size={18} color="#6b7280" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm text-gray-800">{ing}</Text>
                    {!addedIngredients.has(ing) && (
                      <Text className="text-xs text-[#E8763A]">
                        {groceryAddedIngredients.has(ing)
                          ? "Added to grocery list"
                          : "Missing ingredient"}
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() => handleAddIngredient(ing)}
                    activeOpacity={
                      !addedIngredients.has(ing) && !loadingIngredients.has(ing)
                        ? 0.7
                        : 1
                    }
                    className="w-8 h-8 rounded-full bg-[#E8763A] items-center justify-center"
                  >
                    {loadingIngredients.has(ing) ? (
                      <ActivityIndicator size="small" color="white" />
                    ) : (
                      <Ionicons
                        name={addedIngredients.has(ing) ? "checkmark" : "add"}
                        size={16}
                        color="white"
                      />
                    )}
                  </TouchableOpacity>
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>

      {/* Cook Button */}
      <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-white border-t border-gray-100">
        <TouchableOpacity
          onPress={handleAddAllToGrocery}
          disabled={isAddingToGrocery}
          className="border border-[#100804] rounded-full py-3 items-center mb-3 justify-center"
        >
          {isAddingToGrocery ? (
            <ActivityIndicator size="small" color="#E8763A" />
          ) : (
            <Text className="text-[#100804] text-base font-bold text-center self-stretch">
              Add All to Grocery
            </Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          className="bg-[#194132] rounded-full py-4 items-center"
          onPress={() =>
            navigation.navigate("CookingAssistant", {
              name,
              instructions: displayedInstructions,
              food_image: resolvedImage,
              matched_ingredients,
              missing_ingredients,
              ingredients: displayedIngredients,
              servings,
            })
          }
        >
          <Text className="text-white text-base font-bold">Cook</Text>
        </TouchableOpacity>
      </View>

      {/* Report Modal */}
      <SheetModal
        visible={showReportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowReportModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.65)",
            justifyContent: "flex-end",
          }}
        >
          <SheetSlide
            style={{
              backgroundColor: "white",
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 20,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 16,
              }}
            >
              <Text
                style={{ fontSize: 17, fontWeight: "700", color: "#111827" }}
              >
                Report Recipe
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setShowReportModal(false);
                  setSelectedReason("");
                }}
              >
                <Ionicons name="close" size={22} color="#6b7280" />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 13, color: "#6b7280", marginBottom: 14 }}>
              Why are you reporting this recipe?
            </Text>
            {REPORT_REASONS.map((r) => (
              <TouchableOpacity
                key={r.key}
                onPress={() => setSelectedReason(r.key)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: "#f3f4f6",
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    borderWidth: 2,
                    borderColor:
                      selectedReason === r.key ? "#E8763A" : "#d1d5db",
                    backgroundColor:
                      selectedReason === r.key ? "#E8763A" : "white",
                    marginRight: 12,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {selectedReason === r.key && (
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: "white",
                      }}
                    />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "600",
                      color: "#111827",
                    }}
                  >
                    {r.label}
                  </Text>
                  {!!r.sublabel && (
                    <Text style={{ fontSize: 12, color: "#6b7280" }}>
                      {r.sublabel}
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              onPress={handleReport}
              disabled={!selectedReason || isReporting}
              style={{
                marginTop: 16,
                backgroundColor:
                  selectedReason && !isReporting ? "#194132" : "#e5e7eb",
                borderRadius: 12,
                paddingVertical: 14,
                alignItems: "center",
              }}
            >
              {isReporting ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text
                  style={{
                    color: selectedReason ? "white" : "#9ca3af",
                    fontWeight: "700",
                    fontSize: 15,
                  }}
                >
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </SheetSlide>
        </View>
      </SheetModal>

      {/* Per-ingredient add-to-pantry/grocery modal */}
      <Modal
        visible={ingredientChoice !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setIngredientChoice(null)}
      >
        <TouchableOpacity
          className="flex-1 items-center justify-center px-8"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setIngredientChoice(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="w-full bg-white rounded-3xl px-6 py-7 items-center"
            style={{ shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 20, elevation: 12 }}
          >
            <View className="w-14 h-14 rounded-full bg-[#FEF0E7] items-center justify-center mb-3.5">
              <Ionicons name="leaf-outline" size={28} color="#E8763A" />
            </View>
            <Text className="text-[17px] font-bold text-gray-900 text-center mb-1" numberOfLines={2}>
              {ingredientChoice}
            </Text>
            <Text className="text-[13px] text-gray-400 text-center mb-5">
              What would you like to do?
            </Text>

            <TouchableOpacity
              onPress={() => handleAddIngredientTo("pantry")}
              activeOpacity={0.85}
              className="w-full flex-row items-center justify-center rounded-2xl py-4 mb-2.5 bg-[#194132]"
            >
              <Ionicons name="leaf-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
              <Text className="text-white text-[15px] font-bold">Add to Pantry</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handleAddIngredientTo("grocery")}
              activeOpacity={0.85}
              className="w-full flex-row items-center justify-center rounded-2xl py-4 mb-2.5 bg-[#E8763A]"
            >
              <Ionicons name="cart-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
              <Text className="text-white text-[15px] font-bold">Add to Grocery List</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setIngredientChoice(null)}
              className="py-2.5 mt-0.5"
              activeOpacity={0.7}
            >
              <Text className="text-sm text-gray-400 font-medium">Cancel</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

export default SuggestionDetailScreen;
