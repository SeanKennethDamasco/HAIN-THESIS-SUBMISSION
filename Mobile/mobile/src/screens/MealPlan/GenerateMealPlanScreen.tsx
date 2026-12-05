import React from "react";
import { View } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const GenerateMealPlanScreen = () => {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="flex-1 justify-center items-center px-8">
        <View className="w-20 h-20 rounded-full bg-amber-100 justify-center items-center mb-6">
          <Ionicons name="calendar-outline" size={40} color="#d97706" />
        </View>
        <Text className="text-2xl font-bold text-gray-800 mb-2">
          Generate Meal Plan
        </Text>
        <Text className="text-base text-gray-500 text-center">
          This screen will let AI create a personalized meal plan based on your preferences and pantry items.
        </Text>
      </View>
    </SafeAreaView>
  );
};

export default GenerateMealPlanScreen;
