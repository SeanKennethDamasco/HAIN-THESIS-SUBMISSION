import React, { useState } from "react";
import {
  Alert,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { format } from "date-fns";
import MealPlanAssignMealsScreen from "./MealPlanAssignMealsScreen";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import { useMealPlanRouteBridgeStore } from "../../store/mealPlanRouteBridgeStore";
import { Ionicons } from "@expo/vector-icons";
import { mealPlanApi } from "../../api/mealPlanApi";

export default function MealPlanAssignRouteScreen() {
  const onBack = useMealPlanRouteBridgeStore((s) => s.assignBack);
  const onOpenCopyModal = useMealPlanRouteBridgeStore((s) => s.assignOpenCopyModal);
  const openMealSelection = useMealPlanRouteBridgeStore((s) => s.assignOpenMealSelection);
  const handleSaveMealPlan = useMealPlanRouteBridgeStore((s) => s.assignHandleSaveMealPlan);
  const isSaving = useMealPlanRouteBridgeStore((s) => s.assignIsSaving);
  const mealAssignments = useMealPlanDraftStore((s) => s.mealAssignments);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);
  const startDate = useMealPlanDraftStore((s) => s.startDate);
  const endDate = useMealPlanDraftStore((s) => s.endDate);
  const planTitle = useMealPlanDraftStore((s) => s.planTitle);
  const selectedMealTypes = useMealPlanDraftStore((s) => s.selectedMealTypes);
  const usePantry = useMealPlanDraftStore((s) => s.usePantry);
  const useAI = useMealPlanDraftStore((s) => s.useAI);
  const [showAddMealTypeModal, setShowAddMealTypeModal] = useState(false);
  const [pendingDateKey, setPendingDateKey] = useState<string | null>(null);
  const [newMealTypeName, setNewMealTypeName] = useState("");
  const [isRegenerating, setIsRegenerating] = useState(false);

  const getMealIcon = (label: string): React.ComponentProps<typeof Ionicons>["name"] => {
    const lower = label.toLowerCase();
    if (lower.includes("breakfast") || lower.includes("morning")) return "sunny";
    if (lower.includes("lunch") || lower.includes("noon")) return "fast-food";
    if (lower.includes("dinner") || lower.includes("evening")) return "restaurant";
    if (lower.includes("snack")) return "cafe";
    if (lower.includes("dessert") || lower.includes("sweet")) return "ice-cream";
    if (lower.includes("drink") || lower.includes("smoothie")) return "wine";
    return "nutrition";
  };

  const removeMealTypeGroup = (dateKey: string, label: string) => {
    setMealAssignments((prev) => ({
      ...prev,
      [dateKey]: prev[dateKey].filter((slot) => slot.label !== label),
    }));
  };

  const clearOrRemoveSlot = (dateKey: string, slotIdx: number) => {
    setMealAssignments((prev) => {
      const slots = prev[dateKey];
      const label = slots[slotIdx].label;
      const groupCount = slots.filter((slot) => slot.label === label).length;
      if (groupCount > 1) {
        return { ...prev, [dateKey]: slots.filter((_, index) => index !== slotIdx) };
      }
      const updated = [...slots];
      updated[slotIdx] = {
        ...updated[slotIdx],
        recipe: null,
        recipeId: null,
        recipeImage: null,
        recipeTime: null,
      };
      return { ...prev, [dateKey]: updated };
    });
  };

  const moveSlotInGroup = (
    dateKey: string,
    slotIdx: number,
    direction: "up" | "down",
  ) => {
    setMealAssignments((prev) => {
      const allSlots = [...prev[dateKey]];
      const label = allSlots[slotIdx].label;
      const groupIndices = allSlots
        .map((slot, index) => (slot.label === label ? index : -1))
        .filter((index) => index !== -1);
      const posInGroup = groupIndices.indexOf(slotIdx);
      if (direction === "up" && posInGroup > 0) {
        const swapIdx = groupIndices[posInGroup - 1];
        [allSlots[slotIdx], allSlots[swapIdx]] = [allSlots[swapIdx], allSlots[slotIdx]];
      } else if (direction === "down" && posInGroup < groupIndices.length - 1) {
        const swapIdx = groupIndices[posInGroup + 1];
        [allSlots[slotIdx], allSlots[swapIdx]] = [allSlots[swapIdx], allSlots[slotIdx]];
      }
      return { ...prev, [dateKey]: allSlots };
    });
  };

  const openAddMealTypeModal = (dateKey: string) => {
    setPendingDateKey(dateKey);
    setNewMealTypeName("");
    setShowAddMealTypeModal(true);
  };

  const closeAddMealTypeModal = () => {
    setShowAddMealTypeModal(false);
    setPendingDateKey(null);
    setNewMealTypeName("");
  };

  const addMealSlotToDay = () => {
    const trimmedLabel = newMealTypeName.trim();
    if (!pendingDateKey || !trimmedLabel) return;

    setMealAssignments((prev) => ({
      ...prev,
      [pendingDateKey]: [
        ...prev[pendingDateKey],
        {
          label: trimmedLabel,
          isDefault: false,
          recipe: null,
          recipeId: null,
          recipeImage: null,
          recipeTime: null,
        },
      ],
    }));
    closeAddMealTypeModal();
  };

  const handleRegenerate = async () => {
    try {
      setIsRegenerating(true);
      const response = await mealPlanApi.generateMealPlanDraft({
        title: planTitle.trim(),
        startDate: format(startDate, "yyyy-MM-dd"),
        endDate: format(endDate, "yyyy-MM-dd"),
        mealTypes: selectedMealTypes,
        usePantry,
      });

      const next: typeof mealAssignments = {};
      Object.keys(mealAssignments).forEach((dateKey) => {
        next[dateKey] = mealAssignments[dateKey].map((slot) => ({
          ...slot,
          recipe: null,
          recipeId: null,
          recipeImage: null,
          recipeTime: null,
        }));
      });

      response.entries.forEach((entry) => {
        const daySlots = next[entry.scheduled_date];
        if (!daySlots) return;
        const slotIndex = daySlots.findIndex((slot) => slot.label === entry.meal_type);
        if (slotIndex === -1) return;

        daySlots[slotIndex] = {
          ...daySlots[slotIndex],
          recipe: entry.recipe_title,
          recipeId: entry.recipe_id,
          recipeImage: entry.recipe_image || null,
          recipeTime: entry.recipe_time ?? null,
        };
      });

      setMealAssignments(next);
    } catch (error: any) {
      Alert.alert(
        "Generation Failed",
        error?.response?.data?.error ||
          error?.message ||
          "Could not regenerate this meal plan draft right now.",
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      <MealPlanAssignMealsScreen
        mealAssignments={mealAssignments}
        startDate={startDate}
        endDate={endDate}
        getMealIcon={getMealIcon}
        onBack={onBack ?? (() => {})}
        onOpenCopyModal={onOpenCopyModal ?? (() => {})}
        removeMealTypeGroup={removeMealTypeGroup}
        clearOrRemoveSlot={clearOrRemoveSlot}
        moveSlotInGroup={moveSlotInGroup}
        openMealSelection={openMealSelection ?? (() => {})}
        setMealAssignments={setMealAssignments}
        addMealSlotToDay={openAddMealTypeModal}
        onRegenerate={useAI ? handleRegenerate : undefined}
        isRegenerating={isRegenerating}
        handleSaveMealPlan={handleSaveMealPlan ?? (() => {})}
        isSaving={isSaving}
      />

      <Modal
        visible={showAddMealTypeModal}
        transparent
        animationType="fade"
        onRequestClose={closeAddMealTypeModal}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeAddMealTypeModal}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="w-full bg-white rounded-3xl p-6"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 mb-1">
              Add meal type
            </Text>
            <Text className="text-sm text-gray-400 mb-4">
              Name the meal type you want to add for this day.
            </Text>
            <TextInput
              className="border border-gray-200 rounded-2xl px-4 py-3 text-base text-gray-800 bg-gray-50"
              placeholder="e.g. Afternoon Snack, Midnight Meal"
              placeholderTextColor="#9ca3af"
              value={newMealTypeName}
              onChangeText={setNewMealTypeName}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={addMealSlotToDay}
            />
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={closeAddMealTypeModal}
              >
                <Text className="text-sm font-semibold text-gray-600">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  newMealTypeName.trim() ? "bg-[#194132]" : "bg-[#194132]/40"
                }`}
                onPress={addMealSlotToDay}
                disabled={!newMealTypeName.trim()}
              >
                <Text className="text-sm font-bold text-white">
                  Add meal type
                </Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}
