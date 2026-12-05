import React from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Recipe } from "../../api/recipesApi";

type Props = {
  recipes: Recipe[];
  onBack: () => void;
  onRemove: (recipeId: string) => void;
  onConfirm: () => void;
  confirmButtonLabel?: string;
};

const getTotalTime = (recipe: Recipe) => {
  if (typeof recipe.cooking_time === "number") return recipe.cooking_time;
  if (typeof recipe.cooking_time === "string") {
    const match = recipe.cooking_time.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  return (recipe.prepTime || 0) + (recipe.cookTime || 0) || 30;
};

export default function MealPlanSelectedDishesScreen({
  recipes,
  onBack,
  onRemove,
  onConfirm,
  confirmButtonLabel = "Add to meal plan",
}: Props) {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="px-5 pt-1 pb-2 border-b border-gray-100">
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={onBack}
            className="w-10 h-10 rounded-full items-center justify-center mr-2"
          >
            <Ionicons name="arrow-back" size={22} color="#194132" />
          </TouchableOpacity>
          <View className="flex-1">
            <Text className="text-[22px] font-bold text-[#194132]">
              Selected dishes
            </Text>
            <Text className="text-[12px] text-gray-400 mt-0.5">
              {recipes.length} selected
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
      >
        {recipes.length === 0 ? (
          <View className="py-20 items-center justify-center">
            <Text className="text-base text-gray-400">No selected dishes yet</Text>
          </View>
        ) : (
          recipes.map((recipe) => (
            <View
              key={recipe.id}
              className="flex-row items-center bg-white border border-gray-100 rounded-3xl px-3 py-3 mb-3"
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.04,
                shadowRadius: 10,
                elevation: 2,
              }}
            >
              <View className="w-16 h-16 rounded-2xl overflow-hidden bg-gray-100 mr-3">
                {recipe.food_image ? (
                  <Image
                    source={{ uri: recipe.food_image }}
                    className="w-full h-full"
                    resizeMode="cover"
                  />
                ) : (
                  <View className="w-full h-full items-center justify-center">
                    <Ionicons name="restaurant-outline" size={24} color="#9ca3af" />
                  </View>
                )}
              </View>

              <View className="flex-1 pr-3">
                <Text className="text-[15px] font-semibold text-gray-800" numberOfLines={2}>
                  {recipe.title}
                </Text>
                <View className="flex-row items-center mt-1">
                  <Ionicons name="time-outline" size={13} color="#6b7280" />
                  <Text className="ml-1 text-xs text-gray-500">
                    {getTotalTime(recipe)} mins
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => onRemove(recipe.id)}
                className="px-4 py-2 rounded-2xl bg-[#FBE4D4]"
                activeOpacity={0.85}
              >
                <Text className="text-sm font-semibold text-[#A35028]">
                  Remove
                </Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>

      {recipes.length > 0 && (
        <View className="px-4 pt-3 pb-5 border-t border-gray-100 bg-white">
          <TouchableOpacity
            onPress={onConfirm}
            className="rounded-2xl py-4 items-center justify-center bg-[#194132]"
            activeOpacity={0.85}
          >
            <Text className="text-base font-bold text-white">
              {confirmButtonLabel}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}
