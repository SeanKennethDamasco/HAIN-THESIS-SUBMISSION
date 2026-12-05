import React, { useEffect } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  RefreshControl } from "react-native";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { usePantryStore } from "../../store/pantryStore";
import { useMealPlanStore } from "../../store/mealPlanStore";

const HomeScreen = () => {
  const navigation = useNavigation();
  const { user } = useAuthStore();
  const { items: pantryItems, loadItems: fetchPantryItems } = usePantryStore();
  const { currentMealPlan, fetchCurrentMealPlan } = useMealPlanStore();
  const [refreshing, setRefreshing] = React.useState(false);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadData = async () => {
    await Promise.all([fetchPantryItems(), fetchCurrentMealPlan()]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const expiringItems = pantryItems.filter((item) => {
    if (!item.expiry_date) return false;
    const daysUntilExpiry = Math.floor(
      (new Date(item.expiry_date).getTime() - Date.now()) /
        (1000 * 60 * 60 * 24),
    );
    return daysUntilExpiry <= 7 && daysUntilExpiry >= 0;
  });

  return (
    <ScrollView
      className="flex-1 bg-white"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      {/* Header */}
      <View className="p-6 pt-8">
        <Text className="text-3xl font-bold text-gray-800 mb-1">
          Hello, {user?.name || "there"}!
        </Text>
        <Text className="text-base text-gray-500">
          What would you like to cook today?
        </Text>
      </View>

      {/* Quick Actions */}
      <View className="px-6 mb-6">
        <Text className="text-xl font-semibold text-gray-800 mb-4">
          Quick Actions
        </Text>
        <View className="flex-row justify-between">
          <TouchableOpacity
            className="flex-1 bg-primary-50 rounded-xl p-4 items-center mx-1"
            onPress={() => navigation.navigate("CookingAssistant" as never)}
          >
            <Ionicons name="chatbubble-ellipses" size={32} color="#194132" />
            <Text className="mt-2 text-sm font-medium text-gray-800 text-center">
              AI Assistant
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="flex-1 bg-primary-50 rounded-xl p-4 items-center mx-1"
            onPress={() => navigation.navigate("GenerateMealPlan" as never)}
          >
            <Ionicons name="calendar" size={32} color="#194132" />
            <Text className="mt-2 text-sm font-medium text-gray-800 text-center">
              Meal Plan
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            className="flex-1 bg-primary-50 rounded-xl p-4 items-center mx-1"
            onPress={() => navigation.navigate("GroceryList" as never)}
          >
            <Ionicons name="cart" size={32} color="#194132" />
            <Text className="mt-2 text-sm font-medium text-gray-800 text-center">
              Grocery List
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Expiring Items Alert */}
      {expiringItems.length > 0 && (
        <View className="px-6 mb-6">
          <View className="flex-row bg-amber-50 rounded-xl p-4 border border-amber-100">
            <Ionicons name="warning" size={24} color="#f59e0b" />
            <View className="flex-1 ml-3">
              <Text className="text-base font-semibold text-amber-800 mb-1">
                Items Expiring Soon
              </Text>
              <Text className="text-sm text-amber-900">
                {expiringItems.length} item
                {expiringItems.length > 1 ? "s" : ""} in your pantry
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* Current Meal Plan */}
      {currentMealPlan && (
        <View className="px-6 mb-6">
          <Text className="text-xl font-semibold text-gray-800 mb-4">
            Today&apos;s Meal Plan
          </Text>
          <View className="bg-primary-50 rounded-xl p-4">
            <Text className="text-base font-semibold text-gray-800 mb-1">
              Active Plan
            </Text>
            <Text className="text-sm text-gray-500">
              {currentMealPlan.days.length} days planned
            </Text>
          </View>
        </View>
      )}

      {/* Stats */}
      <View className="px-6 mb-6">
        <Text className="text-xl font-semibold text-gray-800 mb-4">
          Your Kitchen
        </Text>
        <View className="flex-row gap-3">
          <View className="flex-1 bg-gray-50 rounded-xl p-5 items-center">
            <Text className="text-3xl font-bold text-primary-500 mb-1">
              {pantryItems.length}
            </Text>
            <Text className="text-sm text-gray-500">Pantry Items</Text>
          </View>
          <View className="flex-1 bg-gray-50 rounded-xl p-5 items-center">
            <Text className="text-3xl font-bold text-primary-500 mb-1">0</Text>
            <Text className="text-sm text-gray-500">Saved Recipes</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
};

export default HomeScreen;
