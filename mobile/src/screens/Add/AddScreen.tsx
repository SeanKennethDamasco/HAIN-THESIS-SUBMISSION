import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

const AddScreen = () => {
  const navigation = useNavigation();

  const options = [
    {
      icon: "create-outline" as const,
      title: "Create Post",
      description: "Share a post or recipe with the community",
      color: "bg-primary-500",
      onPress: () =>
        (navigation as any).getParent()?.navigate("FeedTab", { screen: "CreatePost" }),
    },
    {
      icon: "cube-outline" as const,
      title: "Add Pantry Item",
      description: "Track ingredients in your pantry",
      color: "bg-secondary-500",
      onPress: () => navigation.getParent()?.navigate("PantryItem" as never),
    },
    {
      icon: "calendar-outline" as const,
      title: "Create Meal Plan",
      description: "Plan your meals for the week",
      color: "bg-amber-500",
      onPress: () =>
        navigation.getParent()?.navigate("GenerateMealPlan" as never),
    },
    {
      icon: "cart-outline" as const,
      title: "Grocery List",
      description: "Manage your grocery list",
      color: "bg-blue-500",
      onPress: () => navigation.getParent()?.navigate("GroceryList" as never),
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
