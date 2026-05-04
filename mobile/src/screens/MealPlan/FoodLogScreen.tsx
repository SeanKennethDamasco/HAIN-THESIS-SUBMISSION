import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { format, addDays, subDays, isToday } from "date-fns";
import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "@hain_food_log_v1";

const MEAL_TYPES = ["Breakfast", "Lunch", "Dinner", "Snacks"] as const;
type MealType = (typeof MEAL_TYPES)[number];

const MEAL_ICONS: Record<MealType, any> = {
  Breakfast: "sunny-outline",
  Lunch: "partly-sunny-outline",
  Dinner: "moon-outline",
  Snacks: "cafe-outline",
};

interface LogEntry {
  id: string;
  text: string;
  createdAt: string;
}

type DayLog = Record<MealType, LogEntry[]>;
type FoodLogData = Record<string, DayLog>;

const emptyDay = (): DayLog => ({
  Breakfast: [],
  Lunch: [],
  Dinner: [],
  Snacks: [],
});

const FoodLogScreen = () => {
  const navigation = useNavigation();
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [foodLog, setFoodLog] = useState<FoodLogData>({});
  const [isLoading, setIsLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [addingMealType, setAddingMealType] = useState<MealType>("Breakfast");
  const [inputText, setInputText] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const dateKey = format(selectedDate, "yyyy-MM-dd");
  const todayLog: DayLog = foodLog[dateKey] ?? emptyDay();

  const loadLog = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) setFoodLog(JSON.parse(raw));
    } catch {}
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadLog();
  }, [loadLog]);

  const persistLog = async (updated: FoodLogData) => {
    setFoodLog(updated);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {}
  };

  const openAdd = (meal: MealType) => {
    setAddingMealType(meal);
    setInputText("");
    setShowAddModal(true);
  };

  const handleSaveEntry = async () => {
    const text = inputText.trim();
    if (!text) return;
    setIsSaving(true);
    const entry: LogEntry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
      text,
      createdAt: new Date().toISOString(),
    };
    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        [addingMealType]: [...(todayLog[addingMealType] ?? []), entry],
      },
    };
    await persistLog(updated);
    setIsSaving(false);
    setShowAddModal(false);
  };

  const handleDeleteEntry = (meal: MealType, id: string) => {
    Alert.alert("Delete entry?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const updated: FoodLogData = {
            ...foodLog,
            [dateKey]: {
              ...todayLog,
              [meal]: (todayLog[meal] ?? []).filter((e) => e.id !== id),
            },
          };
          await persistLog(updated);
        },
      },
    ]);
  };

  const totalEntries = MEAL_TYPES.reduce(
    (sum, m) => sum + (todayLog[m]?.length ?? 0),
    0
  );
  const loggedMealCount = MEAL_TYPES.filter(
    (m) => (todayLog[m]?.length ?? 0) > 0
  ).length;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Food Log</Text>
      </View>

      {/* Date navigation */}
      <View className="flex-row items-center justify-between mx-6 mt-3 mb-1">
        <TouchableOpacity
          onPress={() => setSelectedDate((d) => subDays(d, 1))}
          className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center"
        >
          <Ionicons name="chevron-back" size={18} color="#194132" />
        </TouchableOpacity>
        <View className="items-center">
          <Text className="text-base font-bold text-[#194132]">
            {isToday(selectedDate) ? "Today" : format(selectedDate, "EEEE")}
          </Text>
          <Text className="text-xs text-gray-400">
            {format(selectedDate, "MMMM d, yyyy")}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setSelectedDate((d) => addDays(d, 1))}
          className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center"
          disabled={isToday(selectedDate)}
          style={{ opacity: isToday(selectedDate) ? 0.3 : 1 }}
        >
          <Ionicons name="chevron-forward" size={18} color="#194132" />
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#194132" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 100 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Meal sections */}
          {MEAL_TYPES.map((meal) => {
            const entries = todayLog[meal] ?? [];
            return (
              <View key={meal} className="mx-5 mt-4">
                {/* Meal type header */}
                <View className="flex-row items-center justify-between mb-2">
                  <View className="flex-row items-center gap-2">
                    <View className="w-7 h-7 rounded-full bg-[#EEF8F5] items-center justify-center">
                      <Ionicons
                        name={MEAL_ICONS[meal]}
                        size={15}
                        color="#194132"
                      />
                    </View>
                    <Text className="text-base font-bold text-gray-800">
                      {meal}
                    </Text>
                    {entries.length > 0 && (
                      <View className="bg-[#194132] rounded-full w-5 h-5 items-center justify-center">
                        <Text className="text-[10px] font-bold text-white">
                          {entries.length}
                        </Text>
                      </View>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() => openAdd(meal)}
                    className="flex-row items-center gap-1 bg-[#EEF8F5] rounded-full px-3 py-1"
                  >
                    <Ionicons name="add" size={16} color="#194132" />
                    <Text className="text-xs font-semibold text-[#194132]">
                      Add
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Entries or empty state */}
                {entries.length === 0 ? (
                  <TouchableOpacity
                    onPress={() => openAdd(meal)}
                    className="bg-gray-50 rounded-2xl px-4 py-5 items-center border border-dashed border-gray-200"
                  >
                    <Text className="text-sm text-gray-400">
                      No {meal.toLowerCase()} logged yet. Tap to add.
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View className="bg-gray-50 rounded-2xl overflow-hidden border border-gray-100">
                    {entries.map((entry, idx) => (
                      <View
                        key={entry.id}
                        className={`flex-row items-center px-4 py-3 ${idx > 0 ? "border-t border-gray-100" : ""}`}
                      >
                        <View className="w-2 h-2 rounded-full bg-[#1D9E75] mr-3 flex-shrink-0" />
                        <Text className="flex-1 text-sm text-gray-700">
                          {entry.text}
                        </Text>
                        <TouchableOpacity
                          onPress={() => handleDeleteEntry(meal, entry.id)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons
                            name="close-circle-outline"
                            size={18}
                            color="#d1d5db"
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                    {/* Add more button at bottom of filled list */}
                    <TouchableOpacity
                      onPress={() => openAdd(meal)}
                      className="flex-row items-center px-4 py-2.5 border-t border-gray-100"
                    >
                      <Ionicons name="add" size={14} color="#9ca3af" />
                      <Text className="text-xs text-gray-400 ml-1.5">
                        Add more
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}

          {/* Summary card */}
          <View className="mx-5 mt-6 bg-[#EEF8F5] rounded-2xl p-4">
            <Text className="text-base font-bold text-[#194132] mb-1">
              {isToday(selectedDate) ? "Today's Summary" : "Day Summary"}
            </Text>
            {totalEntries === 0 ? (
              <Text className="text-sm text-gray-500">
                No food logged yet for {isToday(selectedDate) ? "today" : "this day"}.
              </Text>
            ) : (
              <Text className="text-sm text-gray-600">
                {totalEntries} food item{totalEntries !== 1 ? "s" : ""} logged
                across {loggedMealCount} meal{loggedMealCount !== 1 ? "s" : ""}.
              </Text>
            )}
          </View>
        </ScrollView>
      )}

      {/* Add Entry Bottom Sheet Modal */}
      <Modal
        visible={showAddModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAddModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setShowAddModal(false)}
            className="flex-1 justify-end"
            style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          >
            <TouchableOpacity
              activeOpacity={1}
              className="bg-white rounded-t-3xl px-6 pt-5 pb-10"
            >
              {/* Drag handle */}
              <View className="w-10 h-1 rounded-full bg-gray-200 self-center mb-5" />

              <View className="flex-row items-center gap-2 mb-1">
                <View className="w-7 h-7 rounded-full bg-[#EEF8F5] items-center justify-center">
                  <Ionicons
                    name={MEAL_ICONS[addingMealType]}
                    size={15}
                    color="#194132"
                  />
                </View>
                <Text className="text-lg font-bold text-gray-900">
                  Add to {addingMealType}
                </Text>
              </View>
              <Text className="text-xs text-gray-400 mb-4">
                Type what you ate — e.g. &quot;fried egg, rice, chicken adobo&quot;
              </Text>

              <TextInput
                className="bg-gray-50 rounded-2xl px-4 py-3 text-sm text-gray-800 border border-gray-200 mb-4"
                placeholder={`What did you eat for ${addingMealType.toLowerCase()}?`}
                placeholderTextColor="#9ca3af"
                value={inputText}
                onChangeText={setInputText}
                multiline
                autoFocus
                style={{ minHeight: 80, textAlignVertical: "top" }}
              />

              <TouchableOpacity
                className={`rounded-2xl py-3.5 items-center ${
                  isSaving || !inputText.trim()
                    ? "bg-gray-200"
                    : "bg-[#194132]"
                }`}
                onPress={handleSaveEntry}
                disabled={isSaving || !inputText.trim()}
              >
                {isSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text className="text-white font-bold text-base">
                    Save Entry
                  </Text>
                )}
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

export default FoodLogScreen;
