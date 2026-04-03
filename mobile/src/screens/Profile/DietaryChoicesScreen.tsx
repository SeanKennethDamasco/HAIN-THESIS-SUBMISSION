import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";

// ─── Diet options ─────────────────────────────────────────────────────────────

interface DietOption {
  key: string;
  label: string;
  description: string;
}

const DIET_OPTIONS: DietOption[] = [
  {
    key: "vegetarian",
    label: "Vegetarian",
    description: "No meat, poultry, and fish, but includes eggs and dairy.",
  },
  {
    key: "vegan",
    label: "Vegan",
    description: "No animal products, including meat, diary, eggs, etc.",
  },
  {
    key: "low-carb",
    label: "Low-Carb",
    description: "Low-carb, focusing on protein and fats instead.",
  },
  {
    key: "dairy-free",
    label: "Dairy-Free",
    description: "No dairy products due to lactose intolerance.",
  },
  {
    key: "soy-free",
    label: "Soy-Free",
    description: "Excludes all forms of soy and soy-based ingredients.",
  },
  {
    key: "gluten-free",
    label: "Gluten-Free",
    description: "Avoids gluten, a protein found in wheat, barley, and rye.",
  },
  {
    key: "pescatarian",
    label: "Pescatarian",
    description: "No meat except fish and other seafood.",
  },
  {
    key: "halal",
    label: "Halal",
    description: "Follows Islamic dietary laws, no pork or alcohol.",
  },
  {
    key: "no-restrictions",
    label: "No Restrictions",
    description: "No specific dietary restrictions or preferences.",
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export default function DietaryChoicesScreen() {
  const navigation = useNavigation();
  const { user, updateProfile, loadUser } = useAuthStore();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [selected, setSelected] = useState<string[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Hide tab bar
  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // Fetch fresh user on mount
  useEffect(() => {
    loadUser().finally(() => setIsFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync selection from loaded user
useEffect(() => {
    if (user?.dietary_restrictions) {
      setSelected(user.dietary_restrictions);
    }
  }, [user]);

  const toggle = (key: string) => {
    setSelected((prev) => {
      if (key === "no-restrictions") {
        // Toggle off if already selected, otherwise select exclusively
        return prev.includes("no-restrictions") ? [] : ["no-restrictions"];
      }
      // Selecting any other option removes "no-restrictions"
      const without = prev.filter((k) => k !== "no-restrictions");
      return without.includes(key)
        ? without.filter((k) => k !== key)
        : [...without, key];
    });
  };

 const hasChanged =
    JSON.stringify([...(user?.dietary_restrictions ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // API call payload updated to dietaryRestrictions
      await updateProfile({ dietaryRestrictions: selected });
      
      Alert.alert("Saved", "Your dietary preferences have been updated.", [
        { text: "OK", onPress: () => navigation.goBack() },
      ]);
    } catch (error: any) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to save preferences.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isFetching) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 items-center justify-center">
        <ActivityIndicator size="large" color="#194132" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 pt-1 pb-3">
        <TouchableOpacity onPress={() => navigation.goBack()} className="p-2 -ml-2">
          <View className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center shadow-sm">
            <Ionicons name="chevron-back" size={20} color="#374151" />
          </View>
        </TouchableOpacity>

        {/* Pro badge */}
        <View className="w-9 h-9 rounded-full bg-[#E8763A] items-center justify-center shadow-sm">
          <Ionicons name="diamond-outline" size={18} color="white" />
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
      >
        {/* Title */}
        <View className="px-5 mt-4 mb-8">
          <Text className="text-2xl font-bold text-[#194132] leading-tight">
            What type of diet suits your{"\n"}preferences?
          </Text>
        </View>

        {/* Diet cards */}
        <View className="px-5 gap-4">
          {DIET_OPTIONS.map((option) => {
            const isSelected = selected.includes(option.key);
            const noRestrictionsActive =
              selected.includes("no-restrictions") && option.key !== "no-restrictions";
            return (
              <TouchableOpacity
                key={option.key}
                onPress={() => toggle(option.key)}
                activeOpacity={0.75}
                disabled={noRestrictionsActive}
                className={`bg-white rounded-2xl p-4 border shadow-sm ${
                  isSelected
                    ? "border-[#E8763A]"
                    : "border-gray-100"
                } ${noRestrictionsActive ? "opacity-40" : ""}`}
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-base font-semibold text-gray-800 mb-1">
                      {option.label}
                    </Text>
                    <Text className="text-sm text-gray-500 leading-5">
                      {option.description}
                    </Text>
                  </View>
                  {isSelected && (
                    <View className="mt-1">
                      <Ionicons name="checkmark-circle" size={22} color="#E8763A" />
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>

      {/* Save button — fixed at bottom */}
      <View className="absolute bottom-6 left-0 right-0 px-5 pb-8 pt-5 bg-gray-50">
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
              Save Preferences
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}