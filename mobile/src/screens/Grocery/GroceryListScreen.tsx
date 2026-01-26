import React from "react";
import { View, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const GroceryListScreen = () => {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="flex-1 justify-center items-center px-8">
        <View className="w-20 h-20 rounded-full bg-blue-100 justify-center items-center mb-6">
          <Ionicons name="cart" size={40} color="#3b82f6" />
        </View>
        <Text className="text-2xl font-bold text-gray-800 mb-2">
          Grocery List
        </Text>
        <Text className="text-base text-gray-500 text-center">
          This screen will display your shopping list generated from meal plans or manually added items.
        </Text>
      </View>
    </SafeAreaView>
  );
};

export default GroceryListScreen;
