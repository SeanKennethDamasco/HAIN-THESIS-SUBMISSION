import React from "react";
import { View } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const NewRecipeScreen = () => {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="flex-1 justify-center items-center px-8">
        <View className="w-20 h-20 rounded-full bg-primary-100 justify-center items-center mb-6">
          <Ionicons name="add-circle" size={40} color="#194132" />
        </View>
        <Text className="text-2xl font-bold text-gray-800 mb-2">
          New Recipe
        </Text>
        <Text className="text-base text-gray-500 text-center">
          This screen will allow you to create and share your own recipes with the community.
        </Text>
      </View>
    </SafeAreaView>
  );
};

export default NewRecipeScreen;
