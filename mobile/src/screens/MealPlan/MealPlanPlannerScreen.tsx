import React, { useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { addDays, format } from "date-fns";
import { sanitizeDisplayNameInput } from "../../utils/validation";
import { containsBlockedWord, BLOCKED_WORD_MESSAGE } from "../../constants/blockedWords";

type Props = {
  editingPlanId: string | null;
  closePlanner: () => void;
  planTitle: string;
  setPlanTitle: (value: string) => void;
  startDate: Date;
  endDate: Date;
  showStartPicker: boolean;
  showEndPicker: boolean;
  setShowStartPicker: (value: boolean) => void;
  setShowEndPicker: (value: boolean) => void;
  setStartDate: (value: Date) => void;
  setEndDate: (value: Date) => void;
  allMealTypes: string[];
  selectedMealTypes: string[];
  defaultMealTypes: string[];
  getMealIcon: (label: string) => React.ComponentProps<typeof Ionicons>["name"];
  toggleMealType: (type: string) => void;
  removeCustomMealType: (type: string) => void;
  showAddMealType: boolean;
  setShowAddMealType: (value: boolean) => void;
  newMealTypeInput: string;
  setNewMealTypeInput: (value: string) => void;
  addCustomMealType: () => void;
  usePantry: boolean;
  setUsePantry: (value: boolean) => void;
  useAI: boolean;
  setUseAI: (value: boolean) => void;
  handleNext: () => void;
  isSubmitting?: boolean;
};

export default function MealPlanPlannerScreen(props: Props) {
  const [mealTypesExpanded, setMealTypesExpanded] = useState(true);

  const {
    editingPlanId,
    closePlanner,
    planTitle,
    setPlanTitle,
    startDate,
    endDate,
    showStartPicker,
    showEndPicker,
    setShowStartPicker,
    setShowEndPicker,
    setStartDate,
    setEndDate,
    allMealTypes,
    selectedMealTypes,
    defaultMealTypes,
    getMealIcon,
    toggleMealType,
    removeCustomMealType,
    showAddMealType,
    setShowAddMealType,
    newMealTypeInput,
    setNewMealTypeInput,
    addCustomMealType,
    usePantry,
    setUsePantry,
    useAI,
    setUseAI,
    handleNext,
    isSubmitting = false,
  } = props;

  // Real-time validation — Next stays disabled until these are clean.
  const titleHasBlockedWord = containsBlockedWord(planTitle);
  const mealTypeInputHasBlockedWord = containsBlockedWord(newMealTypeInput);
  const customMealTypeHasBlockedWord = allMealTypes.some(
    (t) => !defaultMealTypes.includes(t) && containsBlockedWord(t),
  );
  const canProceed =
    !isSubmitting && !titleHasBlockedWord && !customMealTypeHasBlockedWord;

  return (
    <View className="flex-1">
      <ScrollView
        className="flex-1 px-6 pt-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        <View className="flex-row items-center justify-between mb-1">
          <View className="w-8" />
          <View className="flex-1 items-center">
            <Text className="text-3xl font-extrabold text-gray-900">
              {editingPlanId ? "Edit Meal Plan" : "My Planner"}
            </Text>
          </View>
          <TouchableOpacity className="w-8 items-end" onPress={closePlanner}>
            <Ionicons name="close" size={24} color="#374151" />
          </TouchableOpacity>
        </View>
        <Text className="text-center text-sm text-gray-400 mb-8">
          {editingPlanId
            ? "Rename, adjust dates, and update meal types"
            : "Set up your meal plan details"}
        </Text>

        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
          Plan Title <Text className="text-red-400">*</Text>
        </Text>
        <View
          className={`bg-gray-50 border rounded-2xl px-4 ${titleHasBlockedWord ? "border-red-400 mb-1.5" : "border-gray-200 mb-6"}`}
        >
          <TextInput
            className="py-4 text-md font-semibold text-gray-800"
            placeholder="e.g. Gym Week, Dorm Diet, Normal Week..."
            placeholderTextColor="#9ca3af"
            value={planTitle}
            onChangeText={(text) => setPlanTitle(sanitizeDisplayNameInput(text))}
            returnKeyType="done"
          />
        </View>
        {titleHasBlockedWord && (
          <View className="flex-row items-center mb-6">
            <Ionicons name="alert-circle" size={14} color="#ef4444" style={{ marginRight: 5 }} />
            <Text className="text-xs text-red-500">{BLOCKED_WORD_MESSAGE}</Text>
          </View>
        )}

        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">
          Date Range
        </Text>
        <View className="flex-row items-center mb-2" style={{ gap: 10 }}>
          <TouchableOpacity
            className="flex-1 bg-gray-50 border border-gray-200 rounded-2xl p-4"
            onPress={() => setShowStartPicker(true)}
          >
            <Text className="text-xs font-bold text-gray-400 mb-1">FROM</Text>
            <Text className="text-base font-bold text-gray-800">
              {format(startDate, "MMM d, yyyy")}
            </Text>
          </TouchableOpacity>
          <Ionicons name="arrow-forward" size={18} color="#d1d5db" />
          <TouchableOpacity
            className="flex-1 bg-gray-50 border border-gray-200 rounded-2xl p-4"
            onPress={() => setShowEndPicker(true)}
          >
            <Text className="text-xs font-bold text-gray-400 mb-1">TO</Text>
            <Text className="text-base font-bold text-gray-800">
              {format(endDate, "MMM d, yyyy")}
            </Text>
          </TouchableOpacity>
        </View>
        {showStartPicker && (
          <DateTimePicker
            value={startDate}
            mode="date"
            minimumDate={editingPlanId ? undefined : new Date()}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={(_, date) => {
              setShowStartPicker(Platform.OS === "ios");
              if (date) {
                setStartDate(date);
                if (date > endDate) setEndDate(addDays(date, 1));
              }
            }}
          />
        )}
        {showEndPicker && (
          <DateTimePicker
            value={endDate}
            mode="date"
            minimumDate={startDate}
            maximumDate={addDays(startDate, 30)}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={(_, date) => {
              setShowEndPicker(Platform.OS === "ios");
              if (date) setEndDate(date);
            }}
          />
        )}
        <Text className="text-xs text-gray-400 mb-6">Max 30 days per plan</Text>

        {/* Meal Types Header — collapsible */}
        <TouchableOpacity
          className="flex-row items-center justify-between mb-3"
          onPress={() => setMealTypesExpanded((prev) => !prev)}
          activeOpacity={0.7}
        >
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              Meal Types
            </Text>
            {selectedMealTypes.length > 0 && (
              <View className="bg-amber-500 rounded-full px-2 py-0.5">
                <Text className="text-white text-xs font-bold">
                  {selectedMealTypes.length}
                </Text>
              </View>
            )}
          </View>
          <Ionicons
            name={mealTypesExpanded ? "chevron-up" : "chevron-down"}
            size={16}
            color="#9ca3af"
          />
        </TouchableOpacity>

        {/* Collapsed summary */}
        {!mealTypesExpanded && selectedMealTypes.length > 0 && (
          <Text className="text-sm text-gray-500 mb-6">
            {selectedMealTypes.join(" · ")}
          </Text>
        )}

        {/* Expanded meal type list */}
        {mealTypesExpanded && (
          <>
            <View className="bg-gray-50 border border-gray-200 rounded-2xl overflow-hidden mb-2">
              {allMealTypes.map((type, index) => {
                const selected = selectedMealTypes.includes(type);
                const isCustom = !defaultMealTypes.includes(type);
                const icon = getMealIcon(type);
                const isLast = index === allMealTypes.length - 1;
                return (
                  <TouchableOpacity
                    key={type}
                    className={`flex-row items-center px-4 py-3 ${
                      !isLast ? "border-b border-gray-100" : ""
                    } ${selected ? "bg-amber-50" : ""}`}
                    onPress={() => toggleMealType(type)}
                    activeOpacity={0.7}
                  >
                    <View
                      className={`w-8 h-8 rounded-full items-center justify-center mr-3 ${
                        selected ? "bg-amber-500" : "bg-gray-100"
                      }`}
                    >
                      <Ionicons
                        name={icon}
                        size={15}
                        color={selected ? "#fff" : "#9ca3af"}
                      />
                    </View>
                    <Text
                      className={`flex-1 text-sm font-semibold ${
                        selected ? "text-gray-800" : "text-gray-400"
                      }`}
                    >
                      {type}
                    </Text>
                    {isCustom && (
                      <TouchableOpacity
                        className="mr-3"
                        onPress={() => removeCustomMealType(type)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="trash-outline" size={15} color="#d1d5db" />
                      </TouchableOpacity>
                    )}
                    <View
                      className={`w-6 h-6 rounded-full border items-center justify-center ${
                        selected
                          ? "bg-amber-500 border-amber-500"
                          : "border-gray-300 bg-white"
                      }`}
                    >
                      {selected && (
                        <Ionicons name="checkmark" size={13} color="#fff" />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {showAddMealType ? (
              <>
              <View
                className={`flex-row items-center mt-2 ${mealTypeInputHasBlockedWord ? "mb-1.5" : "mb-6"}`}
                style={{ gap: 8 }}
              >
                <View
                  className={`flex-1 flex-row items-center bg-gray-50 border rounded-xl px-3 ${mealTypeInputHasBlockedWord ? "border-red-400" : "border-gray-200"}`}
                >
                  <TextInput
                    className="flex-1 py-3 text-base text-gray-800"
                    placeholder="e.g. Afternoon Snack, Pre-workout..."
                    placeholderTextColor="#9ca3af"
                    value={newMealTypeInput}
                    onChangeText={(text) => setNewMealTypeInput(sanitizeDisplayNameInput(text))}
                    autoFocus
                    onSubmitEditing={() => {
                      if (!mealTypeInputHasBlockedWord) addCustomMealType();
                    }}
                  />
                </View>
                <TouchableOpacity
                  className="bg-primary-700 rounded-xl px-4 py-3"
                  style={{ opacity: mealTypeInputHasBlockedWord ? 0.5 : 1 }}
                  onPress={addCustomMealType}
                  disabled={mealTypeInputHasBlockedWord}
                >
                  <Text className="text-white text-sm font-semibold">Add</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  className="px-2 py-3"
                  onPress={() => {
                    setShowAddMealType(false);
                    setNewMealTypeInput("");
                  }}
                >
                  <Ionicons name="close" size={20} color="#9ca3af" />
                </TouchableOpacity>
              </View>
              {mealTypeInputHasBlockedWord && (
                <View className="flex-row items-center mb-6">
                  <Ionicons name="alert-circle" size={14} color="#ef4444" style={{ marginRight: 5 }} />
                  <Text className="text-xs text-red-500">{BLOCKED_WORD_MESSAGE}</Text>
                </View>
              )}
              </>
            ) : (
              <TouchableOpacity
                className="flex-row items-center mb-6 mt-2"
                onPress={() => setShowAddMealType(true)}
              >
                <View className="w-6 h-6 rounded-full bg-primary-50 border border-primary-200 items-center justify-center mr-2">
                  <Ionicons name="add" size={14} color="#194132" />
                </View>
                <Text className="text-sm text-primary-700 font-medium">Add meal type</Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* Spacer when collapsed and no add-type input */}
        {!mealTypesExpanded && <View className="mb-6" />}

        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">
          Plan Options
        </Text>
        <View className="bg-gray-50 border border-gray-100 rounded-2xl overflow-hidden mb-4">
          <TouchableOpacity
            className={`flex-row items-center px-4 py-4 border-b ${
              usePantry ? "bg-emerald-50 border-emerald-100" : "border-gray-100"
            }`}
            onPress={() => setUsePantry(!usePantry)}
            activeOpacity={0.85}
          >
            <View className="w-10 h-10 rounded-full bg-emerald-100 items-center justify-center mr-3">
              <Ionicons name="basket-outline" size={18} color="#194132" />
            </View>
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-gray-800">
                Plan meals based on pantry
              </Text>
              <Text className="text-xs text-gray-500 mt-1 leading-5">
                Prioritize dishes that match what you already have.
              </Text>
            </View>
            <View
              className={`w-7 h-7 rounded-full border items-center justify-center ${
                usePantry ? "bg-[#194132] border-[#194132]" : "border-gray-300 bg-white"
              }`}
            >
              {usePantry ? (
                <Ionicons name="checkmark" size={14} color="#fff" />
              ) : null}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            className={`flex-row items-center px-4 py-4 ${
              useAI ? "bg-amber-50" : "bg-transparent"
            }`}
            onPress={() => setUseAI(!useAI)}
            activeOpacity={0.85}
          >
            <View className="w-10 h-10 rounded-full bg-amber-100 items-center justify-center mr-3">
              <Ionicons name="sparkles-outline" size={18} color="#d97706" />
            </View>
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-gray-800">
                Generate meal plan
              </Text>
              <Text className="text-xs text-gray-500 mt-1 leading-5">
                Let the app prepare a suggested plan for this schedule.
              </Text>
            </View>
            <View
              className={`w-7 h-7 rounded-full border items-center justify-center ${
                useAI ? "bg-[#d97706] border-[#d97706]" : "border-gray-300 bg-white"
              }`}
            >
              {useAI ? (
                <Ionicons name="checkmark" size={14} color="#fff" />
              ) : null}
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <View className="px-6 pt-3 pb-6 bg-white border-t border-gray-100">
        <TouchableOpacity
          className={`rounded-2xl py-4 items-center ${canProceed ? "bg-amber-500" : "bg-amber-300"}`}
          onPress={handleNext}
          disabled={!canProceed}
        >
          {isSubmitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white text-base font-bold">
              {useAI ? "Create Meal Plan" : editingPlanId ? "Edit Meals" : "Next"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}
