import React from "react";
import { View, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const CookingAssistantScreen = () => {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="flex-1 justify-center items-center px-8">
        <View className="w-20 h-20 rounded-full bg-purple-100 justify-center items-center mb-6">
          <Ionicons name="chatbubble-ellipses" size={40} color="#9333ea" />
        </View>
        <Text className="text-2xl font-bold text-gray-800 mb-2">
          AI Cooking Assistant
        </Text>
        <Text className="text-base text-gray-500 text-center">
          This screen will provide an AI-powered chat assistant to help with cooking questions and recipe suggestions.
        </Text>
      </View>
    </SafeAreaView>
  );
};

export default CookingAssistantScreen;
