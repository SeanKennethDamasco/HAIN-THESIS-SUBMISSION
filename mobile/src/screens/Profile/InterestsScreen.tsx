import React, { useEffect, useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";
import { hainAlert } from "../../components/hainAlert";
import { SkeletonChips } from "../../components/Skeleton";

const INTEREST_OPTIONS = [
  "Filipino Cuisine",
  "Healthy Eating",
  "Quick & Easy Meals",
  "Baking & Desserts",
  "Meal Prep",
];

export default function InterestsScreen() {
  const navigation = useNavigation();
  const { user, updateProfile, loadUser } = useAuthStore();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [selected, setSelected] = useState<string[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  useEffect(() => {
    loadUser().finally(() => setIsFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setSelected(user?.interests ?? []);
  }, [user]);

  const toggleInterest = (interest: string) => {
    setSelected((prev) =>
      prev.includes(interest)
        ? prev.filter((item) => item !== interest)
        : [...prev, interest],
    );
  };

  const hasChanged =
    JSON.stringify([...(user?.interests ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateProfile({ interests: selected });
      hainAlert("Saved", "Your interests have been updated.");
    } catch (error: any) {
      hainAlert(
        "Error",
        error.response?.data?.error || "Failed to save interests.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isFetching) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50">
        <SkeletonChips count={12} style={{ paddingTop: 56 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Interests
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, paddingTop: 16 }}
      >
        <View className="px-5 mt-4 mb-8">
          <Text className="font-bold text-[#194132] leading-tight" style={{ fontSize: 21.5 }}>
            What type of food content do{"\n"}you want to see more of?
          </Text>
        </View>

        <View className="px-5 gap-4">
          {INTEREST_OPTIONS.map((option) => {
            const isSelected = selected.includes(option);
            return (
              <TouchableOpacity
                key={option}
                onPress={() => toggleInterest(option)}
                activeOpacity={0.75}
                className={`bg-white rounded-2xl p-4 border shadow-sm ${
                  isSelected ? "border-[#E8763A]" : "border-gray-100"
                }`}
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-semibold text-gray-800 flex-1 pr-3">
                    {option}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={22} color="#E8763A" />
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      <View className="px-5 pb-8 pt-4 bg-gray-50 border-t border-gray-100">
        <TouchableOpacity
          onPress={handleSave}
          disabled={isSaving || !hasChanged}
          className={`rounded-2xl py-4 items-center ${
            isSaving || !hasChanged ? "bg-[#194132] opacity-40" : "bg-[#194132]"
          }`}
        >
          {isSaving ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text className="text-white text-base font-semibold">
              Save Interests
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
