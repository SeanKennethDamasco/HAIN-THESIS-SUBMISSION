import React from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import { Recipe } from "../../api/recipesApi";
import { RootStackParamList } from "../../navigation/types";

type Props = {
  recipe: Recipe;
  isSelected: boolean;
  onBack: () => void;
  onToggleSelect: () => void;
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
}: Props) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const totalTime = getTotalTime(recipe);
  const tags = getPrimaryTags(recipe).slice(0, 5);
  const servings = recipe.servings ? `${recipe.servings} servings` : "2 servings";
  const description =
    recipe.description?.trim() ||
    "A dish selected for your meal plan. Review the details below before adding it to your plan.";
  const ingredients = recipe.ingredients ?? [];
  const instructions = recipe.instructions ?? [];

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
              ingredients.map((ingredient, index) => (
                <View key={`${ingredient.name}-${index}`} className="flex-row items-start">
                  <View className="w-2 h-2 rounded-full bg-[#1D9E75] mt-1.5 mr-3" />
                  <Text className="flex-1 text-[14px] leading-5 text-gray-600">
                    {formatIngredient(ingredient, index)}
                  </Text>
                </View>
              ))
            ) : (
              <Text className="text-[14px] leading-5 text-gray-400">
                No ingredient list available for this dish yet.
              </Text>
            )}
          </View>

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
            navigation.navigate("CookingAssistant", {
              name: recipe.title,
              instructions,
              food_image: recipe.food_image,
              matched_ingredients: [],
              missing_ingredients: [],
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
            {isSelected ? "Added to selection" : "Add to meal plan"}
          </Text>
        </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}
