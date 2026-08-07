import React, { useState, useEffect } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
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
    setSelected(user?.dietary_restrictions ?? []);
  }, [user]);

  const MUTUALLY_EXCLUSIVE: Record<string, string[]> = {
    vegan: ["vegetarian", "pescatarian"],
    vegetarian: ["vegan", "pescatarian"],
    pescatarian: ["vegan", "vegetarian"],
  };

  const toggle = (key: string) => {
    setSelected((prev) => {
      if (key === "no-restrictions") {
        return prev.includes("no-restrictions") ? [] : ["no-restrictions"];
      }
      // Remove no-restrictions and any mutually exclusive keys
      const exclusions = MUTUALLY_EXCLUSIVE[key] ?? [];
      const cleaned = prev.filter((k) => k !== "no-restrictions" && !exclusions.includes(k));
      return cleaned.includes(key)
        ? cleaned.filter((k) => k !== key)
        : [...cleaned, key];
    });
  };

  const isDisabled = (key: string) => {
    if (key === "no-restrictions") return false;
    if (selected.includes("no-restrictions")) return true;
    return Object.entries(MUTUALLY_EXCLUSIVE).some(
      ([owner, blocked]) => blocked.includes(key) && selected.includes(owner),
    );
  };

 const hasChanged =
    JSON.stringify([...(user?.dietary_restrictions ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // API call payload updated to dietaryRestrictions
      await updateProfile({ dietaryRestrictions: selected });
      
      Alert.alert("Saved", "Your dietary preferences have been updated.");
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
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Dietary Choices
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, paddingTop: 16 }}
      >
        {/* Title */}
        <View className="px-5 mt-4 mb-8">
          <Text className="font-bold text-[#194132] leading-tight" style={{ fontSize: 21.5 }}>
            What type of diet suits your{"\n"}preferences?
          </Text>
        </View>

        {/* Diet cards */}
        <View className="px-5 gap-4">
          {DIET_OPTIONS.map((option) => {
            const isSelected = selected.includes(option.key);
            const disabled = isDisabled(option.key);
            return (
              <TouchableOpacity
                key={option.key}
                onPress={() => toggle(option.key)}
                activeOpacity={0.75}
                disabled={disabled}
                className={`bg-white rounded-2xl p-4 border shadow-sm ${
                  isSelected
                    ? "border-[#E8763A]"
                    : "border-gray-100"
                } ${disabled ? "opacity-40" : ""}`}
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-base font-semibold text-gray-800 mb-1">
                      {option.label}
                    </Text>
                    <Text className="text-base text-gray-500 leading-6">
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
              Save Preferences
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}