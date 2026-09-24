import React, { useState } from "react";
import { View, TouchableOpacity, ScrollView } from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { AccountSetupStackParamList } from "../../navigation/types";
import { useProfileSetupStore } from "../../store/profileSetupStore";

type Nav = NativeStackNavigationProp<
  AccountSetupStackParamList,
  "YourInterests"
>;

const TOTAL_STEPS = 6;
const CURRENT_STEP = 4;

const INTERESTS = [
  "International Dishes",
  "Filipino Cuisine",
  "Healthy Eating",
  "tantadooo",
  "Baking & Desserts",
  "Quick & Easy Meals",
  "Advanced Cooking",
  "Meal Prep",
];

const YourInterestsScreen = () => {
  const navigation = useNavigation<Nav>();
  const setInterests = useProfileSetupStore((s) => s.setInterests);
  const [selected, setSelected] = useState<string[]>([]);

  const toggle = (item: string) => {
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item],
    );
  };

  const handleNext = () => {
    setInterests(selected);
    navigation.navigate("FoodPreferences");
  };

  return (
    <View className="flex-1 bg-white">
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header: Logo + Previous */}
        <View className="pt-14 pb-2 px-5 flex-row items-center justify-between">
          <View className="flex-row items-center">
            <Image
              source={require("../../../assets/images/hain_logo.png")}
              style={{ width: 36, height: 36 }}
              resizeMode="contain"
            />
            <Text className="text-xl font-bold text-primary-800 ml-2 tracking-wide">
              HAIN
            </Text>
          </View>
          <TouchableOpacity
            className="flex-row items-center"
            onPress={() => navigation.goBack()}
          >
            <Ionicons name="chevron-back" size={18} color="#f59e0b" />
            <Text className="text-amber-500 text-sm font-medium">Previous</Text>
          </TouchableOpacity>
        </View>

        {/* Title */}
        <View className="px-5 mt-2 mb-1">
          <Text className="text-base font-bold text-gray-800">
            Your Interests
          </Text>
        </View>

        {/* Segmented Progress Bar */}
        <View className="flex-row px-5 mt-2 mb-6 gap-1">
          {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
            <View
              key={i}
              className={`flex-1 h-2 rounded-full ${
                i < CURRENT_STEP ? "bg-primary-500" : "bg-gray-200"
              }`}
            />
          ))}
        </View>

        {/* Content */}
        <View className="flex-1 px-5">
          <Text className="text-sm text-gray-500 mb-6">
            Select topics you&apos;re interested in so we can recommend great
            recipes.
          </Text>

          {INTERESTS.map((item) => {
            const isSelected = selected.includes(item);
            return (
              <TouchableOpacity
                key={item}
                className={`flex-row items-center p-4 rounded-xl border mb-3 ${
                  isSelected
                    ? "border-primary-500 bg-primary-50"
                    : "border-gray-200 bg-gray-50"
                }`}
                onPress={() => toggle(item)}
              >
                <View
                  className={`w-6 h-6 rounded border-2 mr-3 justify-center items-center ${
                    isSelected
                      ? "bg-primary-500 border-primary-500"
                      : "border-gray-300"
                  }`}
                >
                  {isSelected && (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                </View>
                <Text className="text-base text-gray-800">{item}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Bottom Button */}
        <View className="px-5 pb-10 pt-4">
          <TouchableOpacity
            className={`rounded-xl py-4 items-center ${
              selected.length > 0 ? "bg-amber-500" : "bg-gray-300"
            }`}
            onPress={handleNext}
            disabled={selected.length === 0}
          >
            <Text className="text-white text-base font-semibold">Next</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
};

export default YourInterestsScreen;
