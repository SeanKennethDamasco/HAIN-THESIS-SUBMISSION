import React from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { format } from "date-fns";

const FoodLogScreen = () => {
  const navigation = useNavigation();
  const today = format(new Date(), "EEEE, MMMM d");

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Food Log</Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Date strip */}
        <View className="mx-6 mt-4 flex-row items-center gap-2">
          <Ionicons name="calendar-outline" size={16} color="#194132" />
          <Text className="text-sm font-semibold text-[#194132]">{today}</Text>
        </View>

        {/* Meal sections */}
        {["Breakfast", "Lunch", "Dinner", "Snacks"].map((meal) => (
          <View key={meal} className="mx-5 mt-5">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-base font-bold text-gray-800">{meal}</Text>
              <TouchableOpacity className="flex-row items-center gap-1">
                <Ionicons name="add-circle-outline" size={18} color="#194132" />
                <Text className="text-sm text-[#194132] font-medium">Add</Text>
              </TouchableOpacity>
            </View>

            {/* Empty slot */}
            <View className="bg-gray-50 rounded-2xl px-4 py-5 items-center border border-dashed border-gray-200">
              <Text className="text-sm text-gray-400">No {meal.toLowerCase()} logged yet</Text>
            </View>
          </View>
        ))}

        {/* Summary card */}
        <View
          className="mx-5 mt-6 bg-[#EEF8F5] rounded-2xl p-4"
          style={{ gap: 12 }}
        >
          <Text className="text-base font-bold text-[#194132]">Today's Summary</Text>
          <View className="flex-row justify-between">
            {[
              { label: "Calories", value: "—" },
              { label: "Protein", value: "—" },
              { label: "Carbs", value: "—" },
              { label: "Fat", value: "—" },
            ].map((item) => (
              <View key={item.label} className="items-center">
                <Text className="text-lg font-bold text-[#194132]">{item.value}</Text>
                <Text className="text-xs text-gray-500 mt-0.5">{item.label}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default FoodLogScreen;
