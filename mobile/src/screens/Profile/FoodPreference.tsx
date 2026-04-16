import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";

// ─── Common food items ────────────────────────────────────────────────────────

const COMMON_FOODS = [
  "Shrimp", "Peanuts", "Egg",
  "Honey", "Sesame", "Avocado",
  "Shellfish", "Soybean", "Milk",
  "Fish", "Tree Nuts", "Celery",
  "Salmon", "Chicken", "Beef",
  "Tuna", "Mayonnaise", "Okra",
  "Raisins", "Liver", "Tofu",
];

// Terms that are dietary labels, not food/ingredients
const DIETARY_LABELS = new Set([
  "vegan", "vegetarian", "pescatarian", "halal", "kosher",
  "gluten-free", "gluten free", "dairy-free", "dairy free",
  "soy-free", "soy free", "nut-free", "nut free",
  "low-carb", "low carb", "keto", "paleo",
  "no restrictions", "omnivore",
]);

// ─── Component ────────────────────────────────────────────────────────────────

export default function FoodPreference() {
  const navigation = useNavigation();
  const { user, updateProfile, loadUser } = useAuthStore();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [selected, setSelected] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [customInput, setCustomInput] = useState("");
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Hide tab bar while on screen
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

  // Sync selections from loaded user
  useEffect(() => {
    setSelected(user?.food_preferences ?? []);
  }, [user]);

  const toggleFood = (item: string) => {
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((f) => f !== item) : [...prev, item],
    );
  };

  const removeFood = (item: string) => {
    setSelected((prev) => prev.filter((f) => f !== item));
  };

  const addCustomItem = () => {
    const trimmed = customInput.trim();
    if (!trimmed) return;
    if (DIETARY_LABELS.has(trimmed.toLowerCase())) {
      Alert.alert(
        "Invalid Entry",
        "Please enter a specific food or ingredient only.",
      );
      return;
    }
    if (selected.map((s) => s.toLowerCase()).includes(trimmed.toLowerCase())) {
      setCustomInput("");
      return;
    }
    setSelected((prev) => [...prev, trimmed]);
    setCustomInput("");
  };

  const hasChanged =
    JSON.stringify([...(user?.food_preferences ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateProfile({ foodPreferences: selected });
      Alert.alert("Saved", "Your food preferences have been updated.");
    } catch (error: any) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to save preferences.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const filteredFoods = COMMON_FOODS.filter((item) =>
    item.toLowerCase().includes(searchQuery.toLowerCase()),
  );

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
      <View className="flex-row items-center justify-between px-4 py-5">
        <TouchableOpacity onPress={() => navigation.goBack()}>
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
        contentContainerStyle={{ paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Title */}
        <View className="px-5 mb-5">
          <Text className="text-2xl font-bold text-[#194132] leading-tight">
            Please let us know what foods{"\n"}you prefer not to eat.
          </Text>
        </View>

        {/* Search bar */}
        <View className="px-5 mb-5">
          <View className="flex-row items-center bg-white border border-gray-200 rounded-2xl px-4 py-1.5 shadow-sm">
            <Ionicons name="search-outline" size={18} color="#9CA3AF" />
            <TextInput
              className="flex-1 ml-2 text-sm text-gray-700"
              placeholder="Search Food"
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* "Not to my liking" — selected chips */}
        {selected.length > 0 && (
          <View className="px-5 mb-5">
            <Text className="text-sm font-medium text-gray-500 mb-3">
              Not to my liking
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {selected.map((item) => (
                <TouchableOpacity
                  key={item}
                  onPress={() => removeFood(item)}
                  className="flex-row items-center bg-white border border-[#E8763A] rounded-full px-3 py-1.5"
                >
                  <Text className="text-sm font-medium text-[#194132] mr-1.5">
                    {item}
                  </Text>
                  <Ionicons name="close-circle" size={15} color="#E8763A" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Common products grid */}
        <View className="px-5 mb-4">
          <Text className="text-sm font-medium text-gray-500 mb-3">
            Common products
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {filteredFoods.map((item) => {
              const isSelected = selected.includes(item);
              return (
                <TouchableOpacity
                  key={item}
                  onPress={() => toggleFood(item)}
                  activeOpacity={0.75}
                  className={`flex-row items-center rounded-full px-3 py-2 border ${
                    isSelected
                      ? "bg-[#E8763A] border-[#E8763A]"
                      : "bg-white border-gray-200"
                  }`}
                >
                  <Text
                    className={`text-sm font-medium mr-1.5 ${
                      isSelected ? "text-white" : "text-gray-700"
                    }`}
                  >
                    {item}
                  </Text>
                  <Ionicons
                    name={isSelected ? "checkmark" : "add-circle-outline"}
                    size={16}
                    color={isSelected ? "white" : "#6B7280"}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Add custom item */}
        <View className="px-5 mt-2">
          <Text className="text-sm font-medium text-gray-500 mb-3">
            Add item
          </Text>
          <View className="flex-row items-center bg-white border border-gray-200 rounded-2xl px-4 py-1.5 shadow-sm">
            <TextInput
              className="flex-1 text-sm text-gray-700"
              placeholder="e.g. Coriander, Durian..."
              placeholderTextColor="#9CA3AF"
              value={customInput}
              onChangeText={setCustomInput}
              onSubmitEditing={addCustomItem}
              returnKeyType="done"
            />
            <TouchableOpacity
              onPress={addCustomItem}
              disabled={!customInput.trim()}
              className={`ml-2 ${!customInput.trim() ? "opacity-40" : ""}`}
            >
              <View className="w-7 h-7 rounded-full bg-[#194132] items-center justify-center">
                <Ionicons name="add" size={18} color="white" />
              </View>
            </TouchableOpacity>
          </View>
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