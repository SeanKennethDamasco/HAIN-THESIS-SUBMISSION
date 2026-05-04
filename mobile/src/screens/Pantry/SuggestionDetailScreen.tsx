import React, { useEffect, useMemo, useState } from "react";
import { View, Text, Image, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp, NavigationProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";
import { usePantryStore } from "../../store/pantryStore";
import recipesApi from "../../api/recipesApi";

type RouteProps = RouteProp<RootStackParamList, "SuggestionDetail">;

const SuggestionDetailScreen = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProps>();
  const {
    recipeId,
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

  const [servings, setServings] = useState(defaultServings || 4);
  const [addedIngredients, setAddedIngredients] = useState<Set<string>>(new Set());
  const [loadingIngredients, setLoadingIngredients] = useState<Set<string>>(new Set());
  const [resolvedIngredients, setResolvedIngredients] = useState(ingredients || []);
  const [resolvedInstructions, setResolvedInstructions] = useState(instructions || []);
  const [resolvedImage, setResolvedImage] = useState(food_image);
  const [resolvedRegion, setResolvedRegion] = useState(region);
  const [resolvedCookingTime, setResolvedCookingTime] = useState(cooking_time);
  const [isLoadingRecipe, setIsLoadingRecipe] = useState(false);

  const { addItem } = usePantryStore();

  const scale = servings / (defaultServings || 4);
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

    const shouldFetchFullRecipe =
      !!recipeId &&
      ((!Array.isArray(ingredients) || ingredients.length === 0) ||
        (!Array.isArray(instructions) || instructions.length === 0));

    if (!shouldFetchFullRecipe) return;

    const loadFullRecipe = async () => {
      try {
        setIsLoadingRecipe(true);
        const fullRecipe = await recipesApi.getRecipeById(recipeId);
        if (!isMounted) return;
        setResolvedIngredients(fullRecipe.ingredients || []);
        setResolvedInstructions(fullRecipe.instructions || []);
        setResolvedImage(fullRecipe.food_image || food_image);
        setResolvedRegion(fullRecipe.region || region);
        setResolvedCookingTime(
          String(
            fullRecipe.cooking_time ??
              ((fullRecipe.prepTime || 0) + (fullRecipe.cookTime || 0) || cooking_time),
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

  const isMissing = (ingName: string) => {
    const lower = ingName.toLowerCase();
    return missing_ingredients.some(
      (m) => m.toLowerCase().includes(lower) || lower.includes(m.toLowerCase()),
    );
  };

  const handleAddIngredient = async (ingName: string) => {
    if (addedIngredients.has(ingName) || loadingIngredients.has(ingName)) return;
    setLoadingIngredients((prev) => new Set(prev).add(ingName));
    try {
      await addItem({ name: ingName });
      setAddedIngredients((prev) => new Set(prev).add(ingName));
    } catch {
      Alert.alert("Error", `Could not add ${ingName} to your pantry.`);
    } finally {
      setLoadingIngredients((prev) => { const next = new Set(prev); next.delete(ingName); return next; });
    }
  };

  const formatAmount = (amount: number | string) => {
    if (typeof amount === "string") return amount;
    const scaled = amount * scale;
    if (scaled % 1 === 0) return String(scaled);
    return scaled.toFixed(1).replace(/\.0$/, "");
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

        {/* Bookmark */}
        <TouchableOpacity className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white items-center justify-center shadow">
          <Ionicons name="bookmark-outline" size={20} color="#374151" />
        </TouchableOpacity>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="px-5 pt-4">
          {/* Title */}
          <Text className="text-2xl font-bold text-gray-900">{name}</Text>
          <Text className="text-sm text-gray-400 mt-1">
            {resolvedRegion ? `${resolvedRegion} Filipino Recipe` : "Classic Filipino Recipe"}
          </Text>

          {/* Time + Ingredient count */}
          <View className="flex-row items-center mt-4 gap-6">
            <View className="flex-row items-center gap-2">
              <Ionicons name="time-outline" size={18} color="#E8763A" />
              <Text className="text-sm text-[#E8763A] font-medium">
                {resolvedCookingTime}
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
                onPress={() => setServings((s) => Math.max(1, s - 1))}
                className="w-8 h-8 rounded-full border border-gray-200 items-center justify-center"
              >
                <Ionicons name="remove" size={16} color="#374151" />
              </TouchableOpacity>
              <Text className="text-base font-semibold w-5 text-center">
                {servings}
              </Text>
              <TouchableOpacity
                onPress={() => setServings((s) => s + 1)}
                className="w-8 h-8 rounded-full border border-gray-200 items-center justify-center"
              >
                <Ionicons name="add" size={16} color="#374151" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Ingredient list */}
          {isLoadingRecipe ? (
            <View className="py-6 items-center">
              <ActivityIndicator color="#194132" />
              <Text className="text-sm text-gray-400 mt-3">
                Loading full recipe details...
              </Text>
            </View>
          ) : displayedIngredients.length > 0 ? (
            displayedIngredients.map((ing, index) => {
              const missing = isMissing(ing.name);
              return (
                <View
                  key={index}
                  className="flex-row items-center py-3 border-b border-gray-100"
                >
                  {/* Icon */}
                  <View className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center mr-3">
                    <Ionicons name="leaf-outline" size={18} color="#6b7280" />
                  </View>

                  {/* Name + missing label */}
                  <View className="flex-1">
                    <Text className="text-sm font-medium text-gray-800">
                      {ing.name}
                    </Text>
                    {missing && !addedIngredients.has(ing.name) && (
                      <Text className="text-xs text-[#E8763A] mt-0.5">
                        Missing ingredient
                      </Text>
                    )}
                  </View>

                  {/* Amount */}
                  <Text className="text-sm text-gray-600 mr-3">
                    {formatAmount(ing.amount)}
                    {ing.unit && ing.unit !== "pc" ? ` ${ing.unit}` : ""}
                  </Text>

                  {/* Status button */}
                  <TouchableOpacity
                    onPress={() => missing && handleAddIngredient(ing.name)}
                    activeOpacity={missing && !addedIngredients.has(ing.name) && !loadingIngredients.has(ing.name) ? 0.7 : 1}
                    className="w-8 h-8 rounded-full items-center justify-center bg-[#E8763A]"
                  >
                    {loadingIngredients.has(ing.name) ? (
                      <ActivityIndicator size="small" color="white" />
                    ) : (
                      <Ionicons
                        name={!missing || addedIngredients.has(ing.name) ? "checkmark" : "add"}
                        size={16}
                        color="white"
                      />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })
          ) : (
            /* Fallback: show matched/missing as simple lists */
            <>
              {matched_ingredients.length === 0 && missing_ingredients.length === 0 && (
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
                      <View className="w-8 h-8 rounded-full bg-[#E8763A] items-center justify-center">
                        <Ionicons name="checkmark" size={16} color="white" />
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
                        Missing ingredient
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() => handleAddIngredient(ing)}
                    activeOpacity={!addedIngredients.has(ing) && !loadingIngredients.has(ing) ? 0.7 : 1}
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
          className="bg-[#194132] rounded-full py-4 items-center"
          onPress={() =>
            navigation.navigate(
              "CookingAssistant",
              {
                name,
                instructions: displayedInstructions,
                food_image: resolvedImage,
                matched_ingredients,
                missing_ingredients,
                ingredients: displayedIngredients,
                servings,
              },
            )
          }
        >
          <Text className="text-white text-base font-bold">Cook</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default SuggestionDetailScreen;
