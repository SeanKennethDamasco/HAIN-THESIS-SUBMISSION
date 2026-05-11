import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFabStore } from "../../store/fabStore";
import { rootNavigationRef } from "../../navigation/RootNavigator";
import { RootStackParamList } from "../../navigation/types";

type RootRouteName = keyof RootStackParamList;

// Cast to any for cross-navigator imperative navigation — rootNavigationRef is
// typed as RootStackParamList but nested tab+stack params don't satisfy its
// overloads without verbose generic threading. Behaviour is unchanged.
const nav = () => rootNavigationRef.current as any;

const AddScreen = () => {
  const options = [
    {
      icon: "create-outline" as const,
      title: "Create Post",
      description: "Share a post or recipe with the community",
      color: "bg-primary-500",
      onPress: () =>
<<<<<<< Lorene/WorkBranch
        nav()?.navigate("Main", {
=======
        rootNavigationRef.current?.navigate("Main", {
>>>>>>> main
          screen: "FeedTab",
          params: { screen: "CreatePost" },
        }),
    },
    {
      icon: "cube-outline" as const,
      title: "Add Pantry Item",
      description: "Track ingredients in your pantry",
      color: "bg-secondary-500",
      onPress: () => {
        useFabStore.getState().fire("RecipesTab");
<<<<<<< Lorene/WorkBranch
        nav()?.navigate("Main", {
          screen: "RecipesTab",
=======
        rootNavigationRef.current?.navigate("Main", {
          screen: "RecipesTab",
          params: { screen: "RecipeList" },
>>>>>>> main
        });
      },
    },
    {
      icon: "calendar-outline" as const,
      title: "Create Meal Plan",
      description: "Plan your meals for the week",
      color: "bg-amber-500",
      onPress: () =>
<<<<<<< Lorene/WorkBranch
        nav()?.navigate("Main", {
=======
        rootNavigationRef.current?.navigate("Main", {
>>>>>>> main
          screen: "MealPlanTab",
          params: { screen: "MealPlanPlanner" },
        }),
    },
    {
      icon: "cart-outline" as const,
      title: "Grocery List",
      description: "Manage your grocery list",
      color: "bg-blue-500",
<<<<<<< Lorene/WorkBranch
      onPress: () => nav()?.navigate("GroceryList"),
=======
      onPress: () => rootNavigationRef.current?.navigate("GroceryList" satisfies RootRouteName),
>>>>>>> main
    },
  ];

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View className="flex-1 px-6 pt-8 pb-24">
        <Text className="text-3xl font-bold text-gray-800 mb-2">
          What would you like to add?
        </Text>
        <Text className="text-base text-gray-500 mb-8">
          Choose an option below
        </Text>

        <View className="gap-4">
          {options.map((option, index) => (
            <TouchableOpacity
              key={index}
              className="flex-row items-center bg-white rounded-2xl p-4 shadow-sm"
              onPress={option.onPress}
            >
              <View
                className={`w-14 h-14 rounded-xl ${option.color} justify-center items-center mr-4`}
              >
                <Ionicons name={option.icon} size={28} color="#fff" />
              </View>
              <View className="flex-1">
                <Text className="text-lg font-semibold text-gray-800 mb-1">
                  {option.title}
                </Text>
                <Text className="text-sm text-gray-500">
                  {option.description}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
};

export default AddScreen;
