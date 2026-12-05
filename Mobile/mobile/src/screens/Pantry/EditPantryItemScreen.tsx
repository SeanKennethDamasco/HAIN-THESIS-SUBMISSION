import React from "react";
import { View } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

const EditPantryItemScreen = () => {
  return (
    <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
      <View className="flex-1 justify-center items-center px-8">
        <View className="w-20 h-20 rounded-full bg-orange-100 justify-center items-center mb-6">
          <Ionicons name="cube" size={40} color="#CD6C37" />
        </View>
        <Text className="text-2xl font-bold text-gray-800 mb-2">
          Edit Pantry Item
        </Text>
        <Text className="text-base text-gray-500 text-center">
          This screen will allow you to add or edit items in your pantry inventory.
        </Text>
      </View>
    </SafeAreaView>
  );
};

export default EditPantryItemScreen;
