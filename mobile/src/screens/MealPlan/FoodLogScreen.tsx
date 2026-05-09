import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  useNavigation,
  useRoute,
  RouteProp,
  NavigationProp,
} from "@react-navigation/native";
import { format, addDays, subDays, isToday, parseISO, isValid } from "date-fns";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MealPlanStackParamList } from "../../navigation/types";

const STORAGE_KEY = "@hain_food_log_v2";
const LEGACY_STORAGE_KEY = "@hain_food_log_v1";

interface LogEntry {
  id: string;
  text: string;
  createdAt: string;
}

interface LabelLog {
  id: string;
  label: string;
  createdAt: string;
  entries: LogEntry[];
}

interface DayLog {
  labels: LabelLog[];
  completedAt: string | null;
}

type FoodLogData = Record<string, DayLog>;
type RouteProps = RouteProp<MealPlanStackParamList, "FoodLog">;

const emptyDay = (): DayLog => ({
  labels: [],
  completedAt: null,
});

const createId = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

const normalizeLabel = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^./, (char) => char.toUpperCase());

const getLabelIcon = (label: string): keyof typeof Ionicons.glyphMap => {
  const lower = label.toLowerCase();
  if (lower.includes("breakfast") || lower.includes("morning")) return "sunny-outline";
  if (lower.includes("lunch") || lower.includes("noon")) return "fast-food-outline";
  if (lower.includes("dinner") || lower.includes("evening")) return "moon-outline";
  if (lower.includes("snack") || lower.includes("merienda")) return "cafe-outline";
  if (lower.includes("drink") || lower.includes("juice") || lower.includes("coffee")) {
    return "wine-outline";
  }
  return "pricetag-outline";
};

const sanitizeDayLog = (value: any): DayLog => {
  if (!value || typeof value !== "object") return emptyDay();

  const labels = Array.isArray(value.labels)
    ? value.labels
        .map((labelLog: any) => {
          const label = normalizeLabel(String(labelLog?.label || ""));
          if (!label) return null;

          const entries = Array.isArray(labelLog?.entries)
            ? labelLog.entries
                .map((entry: any) => {
                  const text = String(entry?.text || "").trim();
                  if (!text) return null;
                  return {
                    id: String(entry?.id || createId()),
                    text,
                    createdAt: String(entry?.createdAt || new Date().toISOString()),
                  };
                })
                .filter(Boolean)
            : [];

          return {
            id: String(labelLog?.id || createId()),
            label,
            createdAt: String(labelLog?.createdAt || new Date().toISOString()),
            entries,
          } as LabelLog;
        })
        .filter(Boolean)
    : [];

  return {
    labels,
    completedAt:
      typeof value.completedAt === "string" && value.completedAt.trim()
        ? value.completedAt
        : null,
  };
};

const migrateLegacyData = (legacy: Record<string, Record<string, LogEntry[]>>) => {
  const next: FoodLogData = {};

  Object.entries(legacy || {}).forEach(([dateKey, dayLog]) => {
    const labels: LabelLog[] = Object.entries(dayLog || {})
      .map(([label, entries]) => {
        const normalizedLabel = normalizeLabel(label);
        if (!normalizedLabel) return null;

        return {
          id: createId(),
          label: normalizedLabel,
          createdAt: new Date().toISOString(),
          entries: (entries || [])
            .map((entry) => ({
              id: entry?.id || createId(),
              text: String(entry?.text || "").trim(),
              createdAt: entry?.createdAt || new Date().toISOString(),
            }))
            .filter((entry) => entry.text),
        } as LabelLog;
      })
      .filter((labelLog): labelLog is LabelLog => Boolean(labelLog));

    next[dateKey] = {
      labels,
      completedAt: null,
    };
  });

  return next;
};

const getInitialDate = (initialDate?: string) => {
  if (!initialDate) return new Date();
  const parsed = parseISO(initialDate);
  return isValid(parsed) ? parsed : new Date();
};

const FoodLogScreen = () => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const route = useRoute<RouteProps>();
  const [selectedDate, setSelectedDate] = useState(() =>
    getInitialDate(route.params?.initialDate),
  );
  const [foodLog, setFoodLog] = useState<FoodLogData>({});
  const [isLoading, setIsLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showLabelModal, setShowLabelModal] = useState(false);
  const [addingLabelId, setAddingLabelId] = useState<string | null>(null);
  const [labelInput, setLabelInput] = useState("");
  const [inputText, setInputText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [openEntryAfterLabel, setOpenEntryAfterLabel] = useState(false);

  const dateKey = format(selectedDate, "yyyy-MM-dd");
  const todayLog: DayLog = useMemo(
    () => sanitizeDayLog(foodLog[dateKey]),
    [dateKey, foodLog],
  );

  const loadLog = useCallback(async () => {
    try {
      const currentRaw = await AsyncStorage.getItem(STORAGE_KEY);
      if (currentRaw) {
        const parsed = JSON.parse(currentRaw);
        const sanitized = Object.fromEntries(
          Object.entries(parsed || {}).map(([key, value]) => [key, sanitizeDayLog(value)]),
        );
        setFoodLog(sanitized);
        setIsLoading(false);
        return;
      }

      const legacyRaw = await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const migrated = migrateLegacyData(JSON.parse(legacyRaw));
        setFoodLog(migrated);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      }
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

  const openAddEntry = (labelId: string) => {
    setAddingLabelId(labelId);
    setInputText("");
    setShowAddModal(true);
  };

  const openCreateLabel = (shouldOpenEntryAfterCreate = false) => {
    setLabelInput("");
    setOpenEntryAfterLabel(shouldOpenEntryAfterCreate);
    setShowLabelModal(true);
  };

  const closeLabelModal = () => {
    setShowLabelModal(false);
    setLabelInput("");
    setOpenEntryAfterLabel(false);
  };

  const handleCreateLabel = async () => {
    const normalizedLabel = normalizeLabel(labelInput);
    if (!normalizedLabel) return;

    const existing = todayLog.labels.find(
      (labelLog) => labelLog.label.toLowerCase() === normalizedLabel.toLowerCase(),
    );

    if (existing) {
      closeLabelModal();
      if (openEntryAfterLabel) openAddEntry(existing.id);
      return;
    }

    const createdLabel: LabelLog = {
      id: createId(),
      label: normalizedLabel,
      createdAt: new Date().toISOString(),
      entries: [],
    };

    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        labels: [...todayLog.labels, createdLabel],
      },
    };

    await persistLog(updated);
    closeLabelModal();

    if (openEntryAfterLabel) openAddEntry(createdLabel.id);
  };

  const handleSaveEntry = async () => {
    const text = inputText.trim();
    if (!text || !addingLabelId) return;

    const targetLabel = todayLog.labels.find((labelLog) => labelLog.id === addingLabelId);
    if (!targetLabel) return;

    setIsSaving(true);

    const entry: LogEntry = {
      id: createId(),
      text,
      createdAt: new Date().toISOString(),
    };

    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        labels: todayLog.labels.map((labelLog) =>
          labelLog.id === addingLabelId
            ? {
                ...labelLog,
                entries: [...labelLog.entries, entry],
              }
            : labelLog,
        ),
      },
    };

    await persistLog(updated);
    setIsSaving(false);
    setShowAddModal(false);
    setAddingLabelId(null);
    setInputText("");
  };

  const handleDeleteEntry = (labelId: string, id: string) => {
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
              labels: todayLog.labels.map((labelLog) =>
                labelLog.id === labelId
                  ? {
                      ...labelLog,
                      entries: labelLog.entries.filter((entry) => entry.id !== id),
                    }
                  : labelLog,
              ),
            },
          };
          await persistLog(updated);
        },
      },
    ]);
  };

  const handleDoneDay = async () => {
    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        completedAt: new Date().toISOString(),
      },
    };

    await persistLog(updated);
  };

  const totalEntries = todayLog.labels.reduce(
    (sum, labelLog) => sum + labelLog.entries.length,
    0,
  );
  const targetLabel = todayLog.labels.find((labelLog) => labelLog.id === addingLabelId);

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Food Log</Text>
      </View>

      <View className="flex-row items-center justify-between mx-6 mt-3 mb-1">
        <TouchableOpacity
          onPress={() => setSelectedDate((date) => subDays(date, 1))}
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
          onPress={() => setSelectedDate((date) => addDays(date, 1))}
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
          contentContainerStyle={{ paddingBottom: 110 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="mx-5 mt-4 flex-row" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={() => openCreateLabel(true)}
              className="flex-1 flex-row items-center justify-center rounded-2xl bg-[#194132] py-3"
            >
              <Ionicons name="add" size={16} color="#fff" />
              <Text className="ml-2 text-sm font-bold text-white">Add Label</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleDoneDay}
              className={`flex-1 flex-row items-center justify-center rounded-2xl py-3 ${
                todayLog.completedAt ? "bg-[#EEF8F5]" : "bg-gray-100"
              }`}
            >
              <Ionicons
                name={todayLog.completedAt ? "checkmark-circle" : "checkmark-done-outline"}
                size={16}
                color="#194132"
              />
              <Text className="ml-2 text-sm font-bold text-[#194132]">
                {todayLog.completedAt ? "Done Day" : "Mark Done"}
              </Text>
            </TouchableOpacity>
          </View>

          {todayLog.labels.length === 0 ? (
            <View className="mx-5 mt-4 rounded-3xl border border-dashed border-gray-200 bg-gray-50 px-5 py-8 items-center">
              <View className="w-14 h-14 rounded-full bg-white items-center justify-center mb-4">
                <Ionicons name="receipt-outline" size={24} color="#194132" />
              </View>
              <Text className="text-base font-bold text-[#194132] mb-1">
                No food logged yet
              </Text>
              <Text className="text-sm text-gray-400 text-center mb-4">
                Create a label first, then list the food you ate under that label.
              </Text>
              <TouchableOpacity
                onPress={() => openCreateLabel(true)}
                className="rounded-2xl bg-[#194132] px-5 py-3"
              >
                <Text className="text-sm font-bold text-white">Create first label</Text>
              </TouchableOpacity>
            </View>
          ) : (
            todayLog.labels.map((labelLog) => {
              const entries = labelLog.entries;

              return (
                <View key={labelLog.id} className="mx-5 mt-4">
                  <View className="flex-row items-center justify-between mb-2">
                    <View className="flex-row items-center gap-2">
                      <View className="w-8 h-8 rounded-full bg-[#EEF8F5] items-center justify-center">
                        <Ionicons
                          name={getLabelIcon(labelLog.label)}
                          size={16}
                          color="#194132"
                        />
                      </View>
                      <Text className="text-base font-bold text-gray-800">
                        {labelLog.label}
                      </Text>
                      <View className="bg-[#194132] rounded-full min-w-[20px] h-5 px-1.5 items-center justify-center">
                        <Text className="text-[10px] font-bold text-white">
                          {entries.length}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() => openAddEntry(labelLog.id)}
                      className="flex-row items-center gap-1 bg-[#EEF8F5] rounded-full px-3 py-1"
                    >
                      <Ionicons name="add" size={16} color="#194132" />
                      <Text className="text-xs font-semibold text-[#194132]">Add</Text>
                    </TouchableOpacity>
                  </View>

                  {entries.length === 0 ? (
                    <TouchableOpacity
                      onPress={() => openAddEntry(labelLog.id)}
                      className="bg-gray-50 rounded-2xl px-4 py-5 items-center border border-dashed border-gray-200"
                    >
                      <Text className="text-sm text-gray-400">
                        No food listed for {labelLog.label.toLowerCase()} yet. Tap to add.
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <View className="bg-gray-50 rounded-2xl overflow-hidden border border-gray-100">
                      {entries.map((entry, idx) => (
                        <View
                          key={entry.id}
                          className={`flex-row items-center px-4 py-3 ${
                            idx > 0 ? "border-t border-gray-100" : ""
                          }`}
                        >
                          <View className="w-2 h-2 rounded-full bg-[#1D9E75] mr-3 flex-shrink-0" />
                          <Text className="flex-1 text-sm text-gray-700">{entry.text}</Text>
                          <TouchableOpacity
                            onPress={() => handleDeleteEntry(labelLog.id, entry.id)}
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
                      <TouchableOpacity
                        onPress={() => openAddEntry(labelLog.id)}
                        className="flex-row items-center px-4 py-2.5 border-t border-gray-100"
                      >
                        <Ionicons name="add" size={14} color="#9ca3af" />
                        <Text className="text-xs text-gray-400 ml-1.5">Add more</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}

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
                {totalEntries} food item{totalEntries !== 1 ? "s" : ""} across{" "}
                {todayLog.labels.length} label{todayLog.labels.length !== 1 ? "s" : ""}.
              </Text>
            )}
            <Text className="mt-2 text-xs text-[#5f7f73]">
              {todayLog.completedAt
                ? "This day is already marked done, but you can still add more food anytime."
                : "You can mark the day done even if the day is not finished yet."}
            </Text>
          </View>
        </ScrollView>
      )}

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
              <View className="w-10 h-1 rounded-full bg-gray-200 self-center mb-5" />

              <View className="flex-row items-center gap-2 mb-1">
                <View className="w-7 h-7 rounded-full bg-[#EEF8F5] items-center justify-center">
                  <Ionicons
                    name={getLabelIcon(targetLabel?.label || "")}
                    size={15}
                    color="#194132"
                  />
                </View>
                <Text className="text-lg font-bold text-gray-900">
                  Add to {targetLabel?.label || "Label"}
                </Text>
              </View>
              <Text className="text-xs text-gray-400 mb-4">
                Type the food you ate. You can still keep adding even after the day is marked done.
              </Text>

              <TextInput
                className="bg-gray-50 rounded-2xl px-4 py-3 text-sm text-gray-800 border border-gray-200 mb-4"
                placeholder="e.g. fried egg, rice, chicken adobo"
                placeholderTextColor="#9ca3af"
                value={inputText}
                onChangeText={setInputText}
                multiline
                autoFocus
                style={{ minHeight: 80, textAlignVertical: "top" }}
              />

              <TouchableOpacity
                className={`rounded-2xl py-3.5 items-center ${
                  isSaving || !inputText.trim() ? "bg-gray-200" : "bg-[#194132]"
                }`}
                onPress={handleSaveEntry}
                disabled={isSaving || !inputText.trim()}
              >
                {isSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text className="text-white font-bold text-base">Save Entry</Text>
                )}
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={showLabelModal}
        transparent
        animationType="fade"
        onRequestClose={closeLabelModal}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeLabelModal}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="w-full bg-white rounded-3xl p-6"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 mb-1">
              Add label
            </Text>
            <Text className="text-sm text-gray-400 mb-4">
              Use any label you want, like Pre-workout, Midnight Meal, or Merienda.
            </Text>
            <TextInput
              className="border border-gray-200 rounded-2xl px-4 py-3 text-base text-gray-800 bg-gray-50"
              placeholder="Enter label name"
              placeholderTextColor="#9ca3af"
              value={labelInput}
              onChangeText={setLabelInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleCreateLabel}
            />
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={closeLabelModal}
              >
                <Text className="text-sm font-semibold text-gray-600">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  labelInput.trim() ? "bg-[#194132]" : "bg-[#194132]/40"
                }`}
                onPress={handleCreateLabel}
                disabled={!labelInput.trim()}
              >
                <Text className="text-sm font-bold text-white">Save Label</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

export default FoodLogScreen;
