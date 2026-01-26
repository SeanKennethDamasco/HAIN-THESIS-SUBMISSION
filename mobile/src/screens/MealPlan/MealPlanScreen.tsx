import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlanDay } from "../../api/mealPlanApi";

const MealPlanScreen = () => {
  const navigation = useNavigation();
  const { currentMealPlan, fetchCurrentMealPlan, isLoading } = useMealPlanStore();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadMealPlan();
  }, []);

  const loadMealPlan = async () => {
    await fetchCurrentMealPlan();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadMealPlan();
    setRefreshing(false);
  };

  const renderMealCard = (
    mealType: string,
    recipeName?: string,
    icon: keyof typeof Ionicons.glyphMap = "restaurant"
  ) => (
    <View className="flex-row items-center py-3">
      <Ionicons name={icon} size={20} color="#194132" />
      <View className="flex-1 ml-3">
        <Text className="text-xs text-gray-500 uppercase font-semibold mb-0.5">
          {mealType}
        </Text>
        <Text className="text-base text-gray-800">
          {recipeName || "No meal planned"}
        </Text>
      </View>
    </View>
  );

  const renderDay = (day: MealPlanDay, index: number) => {
    const date = new Date(day.date);
    const dayName = date.toLocaleDateString("en-US", { weekday: "long" });
    const dateStr = date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });

    return (
      <View key={index} className="bg-white rounded-xl p-4 mb-4 shadow-sm">
        <View className="flex-row justify-between items-center mb-4 pb-3 border-b border-gray-200">
          <Text className="text-lg font-semibold text-gray-800">{dayName}</Text>
          <Text className="text-sm text-gray-500">{dateStr}</Text>
        </View>

        {renderMealCard("Breakfast", day.breakfast?.title, "sunny")}
        {renderMealCard("Lunch", day.lunch?.title, "fast-food")}
        {renderMealCard("Dinner", day.dinner?.title, "restaurant")}
      </View>
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top"]}>
      {/* Header */}
      <View className="px-4 py-3 bg-white border-b border-gray-100">
        <Text className="text-2xl font-bold text-gray-800">Meal Plan</Text>
        <Text className="text-sm text-gray-500">
          Plan your meals for the week
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {currentMealPlan ? (
          <>
            <View className="mb-4">
              <Text className="text-sm text-gray-500">
                {new Date(currentMealPlan.startDate).toLocaleDateString()} -{" "}
                {new Date(currentMealPlan.endDate).toLocaleDateString()}
              </Text>
            </View>

            {currentMealPlan.days.map((day, index) => renderDay(day, index))}

            <TouchableOpacity
              className="flex-row items-center justify-center bg-primary-500 rounded-lg p-4 mt-2"
              onPress={() => navigation.getParent()?.navigate("GroceryList" as never)}
            >
              <Ionicons name="cart-outline" size={20} color="#fff" />
              <Text className="text-white text-base font-semibold ml-2">
                View Shopping List
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <View className="items-center justify-center py-16">
            <Ionicons name="calendar-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4">
              No meal plan yet
            </Text>
            <Text className="text-sm text-gray-300 mt-2 text-center px-8">
              Let AI create a personalized meal plan for you
            </Text>
            <TouchableOpacity
              className="bg-primary-500 px-6 py-3 rounded-lg mt-6"
              onPress={() => navigation.getParent()?.navigate("GenerateMealPlan" as never)}
            >
              <Text className="text-white text-base font-semibold">
                Generate Meal Plan
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default MealPlanScreen;
