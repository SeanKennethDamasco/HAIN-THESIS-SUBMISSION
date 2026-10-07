import React from "react";
import {
  ActivityIndicator,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import groceryApi from "../../api/groceryApi";
import pantryApi from "../../api/pantryApi";
import { Recipe } from "../../api/recipesApi";
import { hainAlert } from "../../components/hainAlert";

type Props = {
  recipe: Recipe;
  isSelected: boolean;
  onBack: () => void;
  onToggleSelect: () => void;
  selectButtonLabel?: string;
  selectedButtonLabel?: string;
  onCookNow: (payload: {
    name: string;
    instructions: string[];
    food_image?: string | null;
    matched_ingredients: string[];
    missing_ingredients: string[];
    ingredients: Recipe["ingredients"];
    servings?: number;
  }) => void;
};

const INGREDIENT_SYNONYM_GROUPS = [
  ["chicken", "manok"],
  ["egg", "eggs", "itlog"],
  ["pork", "baboy"],
  ["beef", "baka"],
  ["fish", "isda"],
  ["shrimp", "hipon"],
  ["squid", "pusit"],
  ["garlic", "bawang"],
  ["onion", "sibuyas"],
  ["tomato", "kamatis"],
  ["rice", "kanin", "bigas"],
  ["vinegar", "suka"],
  ["soy sauce", "toyo"],
  ["salt", "asin"],
  ["pepper", "paminta"],
  ["coconut milk", "gata"],
];

const normalizeIngredientText = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ");

const tokenizeIngredientText = (value: string) =>
  normalizeIngredientText(value)
    .split(" ")
    .map((token) => token.trim())
    .filter(Boolean);

const getIngredientVariants = (value: string) => {
  const normalized = normalizeIngredientText(value);
  const variants = new Set<string>([normalized]);

  INGREDIENT_SYNONYM_GROUPS.forEach((group) => {
    const normalizedGroup = group.map(normalizeIngredientText);
    if (normalizedGroup.includes(normalized)) {
      normalizedGroup.forEach((item) => variants.add(item));
    }
  });

  return variants;
};

const ingredientMatchesPantry = (ingredientName: string, pantryNames: string[]) => {
  const ingredientVariants = Array.from(getIngredientVariants(ingredientName));
  const ingredientTokens = new Set(
    ingredientVariants.flatMap((variant) => tokenizeIngredientText(variant)),
  );

  return pantryNames.some((pantryName) => {
    const pantryVariants = Array.from(getIngredientVariants(pantryName));
    const pantryTokens = new Set(
      pantryVariants.flatMap((variant) => tokenizeIngredientText(variant)),
    );

    const hasDirectVariantMatch = ingredientVariants.some((ingredientVariant) =>
      pantryVariants.some(
        (pantryVariant) =>
          pantryVariant === ingredientVariant ||
          pantryVariant.includes(ingredientVariant) ||
          ingredientVariant.includes(pantryVariant),
      ),
    );

    if (hasDirectVariantMatch) return true;

    for (const token of ingredientTokens) {
      if (pantryTokens.has(token)) return true;
    }

    return false;
  });
};

const getTotalTime = (recipe: Recipe) => {
  if (typeof recipe.cooking_time === "number") return recipe.cooking_time;
  if (typeof recipe.cooking_time === "string") {
    const match = recipe.cooking_time.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  const computed = (recipe.prepTime || 0) + (recipe.cookTime || 0);
  return computed || 30;
};

const getPrimaryTags = (recipe: Recipe) =>
  [
    ...(recipe.meal_type ?? recipe.mealType ?? []),
    ...(recipe.course_type ?? []),
    ...(recipe.food_category ?? []),
    ...(recipe.cuisine ? [recipe.cuisine] : []),
  ].filter(Boolean);

const formatIngredient = (
  ingredient: Recipe["ingredients"][number],
  index: number,
) => {
  const amount =
    ingredient.amount !== undefined && ingredient.amount !== null
      ? `${ingredient.amount}`.trim()
      : "";
  const unit = ingredient.unit?.trim() ?? "";
  const name = ingredient.name?.trim() || `Ingredient ${index + 1}`;

  return [amount, unit, name].filter(Boolean).join(" ");
};

export default function MealPlanDishDetailScreen({
  recipe,
  isSelected,
  onBack,
  onToggleSelect,
  selectButtonLabel = "Add to meal plan",
  selectedButtonLabel = "Added to selection",
  onCookNow,
}: Props) {
  const [isAddingToGrocery, setIsAddingToGrocery] = React.useState(false);
  const [pantryIngredientNames, setPantryIngredientNames] = React.useState<string[]>([]);
  const [showIngredientModal, setShowIngredientModal] = React.useState(false);
  const [selectedIngredient, setSelectedIngredient] = React.useState("");
  const [ingredientActionLoading, setIngredientActionLoading] = React.useState<"pantry" | "grocery" | null>(null);
  const totalTime = getTotalTime(recipe);
  const tags = getPrimaryTags(recipe).slice(0, 5);
  const servings = recipe.servings ? `${recipe.servings} servings` : "2 servings";
  const description =
    recipe.description?.trim() ||
    "A dish selected for your meal plan. Review the details below before adding it to your plan.";
  const ingredients = recipe.ingredients ?? [];
  const instructions = recipe.instructions ?? [];
  const pantryMatchedIngredients = ingredients
    .map((ingredient) => ingredient.name?.trim() ?? "")
    .filter(Boolean)
    .filter((ingredientName) =>
      ingredientMatchesPantry(ingredientName, pantryIngredientNames),
    );
  const pantryMissingIngredients = ingredients
    .map((ingredient) => ingredient.name?.trim() ?? "")
    .filter(Boolean)
    .filter(
      (ingredientName) =>
        !ingredientMatchesPantry(ingredientName, pantryIngredientNames),
    );

  React.useEffect(() => {
    let isMounted = true;

    const loadPantryItems = async () => {
      try {
        const pantryItems = await pantryApi.getPantryItems();
        if (!isMounted) return;
        setPantryIngredientNames(
          pantryItems.map((item) => item.ingredient_name).filter(Boolean),
        );
      } catch {
        if (!isMounted) return;
        setPantryIngredientNames([]);
      }
    };

    loadPantryItems();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleAddIngredientsToGrocery = async () => {
    const validIngredients = ingredients
      .map((ingredient) => ingredient.name?.trim())
      .filter(Boolean) as string[];

    if (validIngredients.length === 0) {
      hainAlert("No Ingredients", "This dish does not have ingredients to add.");
      return;
    }

    try {
      setIsAddingToGrocery(true);
      await Promise.all(validIngredients.map((name) => groceryApi.addGroceryItem({ name })));
      hainAlert(
        "Added to Grocery List",
        `${validIngredients.length} ingredient${validIngredients.length === 1 ? "" : "s"} added.`,
      );
    } catch {
      hainAlert("Error", "Could not add ingredients to Grocery List. Please try again.");
    } finally {
      setIsAddingToGrocery(false);
    }
  };

  // Per-ingredient "Add to Pantry / Add to Grocery List" choice — same
  // pattern used on the Hain recipe detail screens, for consistency.
  const openIngredientModal = (name: string) => {
    setSelectedIngredient(name);
    setShowIngredientModal(true);
  };

  const handleAddIngredientToPantry = async () => {
    try {
      setIngredientActionLoading("pantry");
      await pantryApi.createPantryItem({ name: selectedIngredient });
      setPantryIngredientNames((prev) => [...prev, selectedIngredient]);
      setShowIngredientModal(false);
      hainAlert("Added to Pantry!", `"${selectedIngredient}" is now in your pantry.`);
    } catch {
      hainAlert("Error", "Could not add to Pantry. Please try again.");
    } finally {
      setIngredientActionLoading(null);
    }
  };

  const handleAddIngredientToGroceryList = async () => {
    try {
      setIngredientActionLoading("grocery");
      await groceryApi.addGroceryItem({ name: selectedIngredient });
      setShowIngredientModal(false);
      hainAlert("Added to Grocery List!", `"${selectedIngredient}" has been added.`);
    } catch {
      hainAlert("Error", "Could not add to Grocery List. Please try again.");
    } finally {
      setIngredientActionLoading(null);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 20 }}
      >
        <View className="relative">
          <View
            className="overflow-hidden"
            style={{ height: 250, backgroundColor: "#E1F5EE" }}
          >
            {recipe.food_image ? (
              <Image
                source={{ uri: recipe.food_image }}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <View className="flex-1 items-center justify-center">
                <View className="w-24 h-24 rounded-full bg-white/70 items-center justify-center">
                  <Ionicons name="restaurant-outline" size={42} color="#1D9E75" />
                </View>
                <Text className="mt-4 text-sm font-medium text-[#0F6E56] px-8 text-center">
                  {recipe.title}
                </Text>
              </View>
            )}
          </View>

          <TouchableOpacity
            onPress={onBack}
            className="absolute top-4 left-4 w-10 h-10 rounded-full items-center justify-center"
            style={{ backgroundColor: "rgba(255,255,255,0.88)" }}
          >
            <Ionicons name="arrow-back" size={20} color="#085041" />
          </TouchableOpacity>
        </View>

        <View className="px-5 pt-5">
          <Text className="text-[28px] font-bold text-[#194132]">
            {recipe.title}
          </Text>

          <View className="flex-row flex-wrap items-center mt-3 mb-4" style={{ gap: 14 }}>
            <View className="flex-row items-center">
              <Ionicons name="time-outline" size={15} color="#6b7280" />
              <Text className="ml-1.5 text-sm text-gray-500">{totalTime} mins</Text>
            </View>
            <View className="flex-row items-center">
              <Ionicons name="people-outline" size={15} color="#6b7280" />
              <Text className="ml-1.5 text-sm text-gray-500">{servings}</Text>
            </View>
          </View>

          <View className="flex-row flex-wrap mb-4" style={{ gap: 6 }}>
            {tags.map((tag, index) => {
              const variants = [
                { backgroundColor: "#FAEEDA", color: "#633806" },
                { backgroundColor: "#E6F1FB", color: "#0C447C" },
                { backgroundColor: "#EAF3DE", color: "#27500A" },
                { backgroundColor: "#E1F5EE", color: "#085041" },
              ];
              const variant = variants[index % variants.length];
              return (
                <View
                  key={`${tag}-${index}`}
                  className="px-3 py-1.5 rounded-xl"
                  style={{ backgroundColor: variant.backgroundColor }}
                >
                  <Text className="text-[11px] font-semibold" style={{ color: variant.color }}>
                    {tag}
                  </Text>
                </View>
              );
            })}
          </View>

          <View className="h-px bg-gray-200 mb-4" />

          <Text className="text-xs font-semibold uppercase tracking-[1.8px] text-[#194132] mb-2">
            About this dish
          </Text>
          <Text className="text-[14px] leading-6 text-gray-600 mb-5">
            {description}
          </Text>

          <View className="h-px bg-gray-200 mb-4" />

          <Text className="text-xs font-semibold uppercase tracking-[1.8px] text-[#194132] mb-3">
            Ingredients
          </Text>
          <View className="mb-5" style={{ gap: 10 }}>
            {ingredients.length > 0 ? (
              ingredients.map((ingredient, index) => {
                const ingredientName = ingredient.name?.trim() ?? "";
                const inPantry = ingredientName
                  ? ingredientMatchesPantry(ingredientName, pantryIngredientNames)
                  : false;

                return (
                  <View key={`${ingredient.name}-${index}`} className="flex-row items-start">
                    <Ionicons
                      name={inPantry ? "checkmark-circle" : "alert-circle"}
                      size={18}
                      color={inPantry ? "#1D9E75" : "#D97706"}
                      style={{ marginTop: 1, marginRight: 10 }}
                    />
                    <View className="flex-1">
                      <Text className="text-[14px] leading-5 text-gray-600">
                        {formatIngredient(ingredient, index)}
                      </Text>
                      <Text
                        className={`text-[11px] mt-1 ${
                          inPantry ? "text-[#1D9E75]" : "text-[#D97706]"
                        }`}
                      >
                        {inPantry ? "Already in your pantry" : "Not in your pantry yet"}
                      </Text>
                    </View>
                    {!inPantry && ingredientName && (
                      <TouchableOpacity
                        onPress={() => openIngredientModal(ingredientName)}
                        activeOpacity={0.75}
                        className="w-7 h-7 rounded-full bg-[#194132] items-center justify-center ml-2"
                      >
                        <Ionicons name="add" size={16} color="#fff" />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            ) : (
              <Text className="text-[14px] leading-5 text-gray-400">
                No ingredient list available for this dish yet.
              </Text>
            )}
          </View>

          <TouchableOpacity
            onPress={handleAddIngredientsToGrocery}
            disabled={isAddingToGrocery || ingredients.length === 0}
            className={`rounded-2xl py-4 items-center justify-center mb-5 ${
              isAddingToGrocery || ingredients.length === 0
                ? "bg-[#194132]/15"
                : "bg-[#194132]"
            }`}
            activeOpacity={0.85}
          >
            {isAddingToGrocery ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text
                className={`text-base font-bold ${
                  ingredients.length === 0 ? "text-[#194132]/50" : "text-white"
                }`}
              >
                Add to grocery
              </Text>
            )}
          </TouchableOpacity>

          <View className="h-px bg-gray-200 mb-4" />

          <Text className="text-xs font-semibold uppercase tracking-[1.8px] text-[#194132] mb-3">
            Steps
          </Text>
          <View style={{ gap: 12 }}>
            {instructions.length > 0 ? (
              instructions.map((step, index) => (
                <View key={`step-${index}`} className="flex-row items-start">
                  <View className="w-6 h-6 rounded-full bg-[#194132] items-center justify-center mr-3 mt-0.5">
                    <Text className="text-[11px] font-bold text-white">
                      {index + 1}
                    </Text>
                  </View>
                  <Text className="flex-1 text-[14px] leading-6 text-gray-600">
                    {step}
                  </Text>
                </View>
              ))
            ) : (
              <Text className="text-[14px] leading-5 text-gray-400">
                No cooking steps were provided for this dish.
              </Text>
            )}
          </View>
        </View>
      </ScrollView>

      <View className="px-5 pt-4 pb-5 bg-white border-t border-gray-100">
        <View className="flex-row" style={{ gap: 12 }}>
        <TouchableOpacity
          onPress={() =>
            onCookNow({
              name: recipe.title,
              instructions,
              food_image: recipe.food_image,
              matched_ingredients: pantryMatchedIngredients,
              missing_ingredients: pantryMissingIngredients,
              ingredients,
              servings: recipe.servings,
            })
          }
          className="flex-1 rounded-2xl py-4 flex-row items-center justify-center border border-[#194132]"
          activeOpacity={0.85}
        >
          <Text className="text-base font-bold text-[#194132]">Cook now</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onToggleSelect}
          className={`flex-1 rounded-2xl py-4 flex-row items-center justify-center ${
            isSelected ? "bg-[#E6ECE9]" : "bg-[#194132]"
          }`}
          activeOpacity={0.85}
        >
          <Text
            className={`text-base font-bold ${
              isSelected ? "text-[#194132]" : "text-white"
            }`}
          >
            {isSelected ? selectedButtonLabel : selectButtonLabel}
          </Text>
        </TouchableOpacity>
        </View>
      </View>

      {/* Per-ingredient add-to-pantry/grocery modal */}
      <Modal
        visible={showIngredientModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowIngredientModal(false)}
      >
        <TouchableOpacity
          className="flex-1 items-center justify-center px-8"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => { if (!ingredientActionLoading) setShowIngredientModal(false); }}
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
              {selectedIngredient}
            </Text>
            <Text className="text-[13px] text-gray-400 text-center mb-5">
              What would you like to do?
            </Text>

            <TouchableOpacity
              onPress={handleAddIngredientToPantry}
              disabled={ingredientActionLoading !== null}
              activeOpacity={0.85}
              className="w-full flex-row items-center justify-center rounded-2xl py-4 mb-2.5 bg-[#194132]"
            >
              {ingredientActionLoading === "pantry" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="leaf-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
                  <Text className="text-white text-[15px] font-bold">Add to Pantry</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleAddIngredientToGroceryList}
              disabled={ingredientActionLoading !== null}
              activeOpacity={0.85}
              className="w-full flex-row items-center justify-center rounded-2xl py-4 mb-2.5 bg-[#E8763A]"
            >
              {ingredientActionLoading === "grocery" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="cart-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
                  <Text className="text-white text-[15px] font-bold">Add to Grocery List</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setShowIngredientModal(false)}
              disabled={ingredientActionLoading !== null}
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
}
