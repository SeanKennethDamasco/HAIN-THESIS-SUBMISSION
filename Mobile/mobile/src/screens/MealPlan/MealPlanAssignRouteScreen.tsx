import React, { useEffect, useState } from "react";
import {
  Modal,
  TextInput,
  TouchableOpacity,
  View } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { format } from "date-fns";
import { useNavigation, NavigationProp, useIsFocused } from "@react-navigation/native";
import { useAppLoading } from "../../components/AppLoadingHost";
import MealPlanAssignMealsScreen from "./MealPlanAssignMealsScreen";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import { useMealPlanRouteBridgeStore } from "../../store/mealPlanRouteBridgeStore";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { Ionicons } from "@expo/vector-icons";
import { mealPlanApi } from "../../api/mealPlanApi";
import { MealPlanStackParamList } from "../../navigation/types";
import { hainAlert } from "../../components/hainAlert";
import { handlePlanLimitError } from "../../utils/planUpsell";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";

export default function MealPlanAssignRouteScreen() {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();

  const onBack = useMealPlanRouteBridgeStore((s) => s.assignBack);
  const onOpenCopyModal = useMealPlanRouteBridgeStore((s) => s.assignOpenCopyModal);
  const clearAssignCallbacks = useMealPlanRouteBridgeStore((s) => s.clearAssignCallbacks);

  const saveMealPlan = useMealPlanStore((s) => s.saveMealPlan);
  const updateMealPlan = useMealPlanStore((s) => s.updateMealPlan);
  const editingPlanId = useMealPlanDraftStore((s) => s.editingPlanId);
  const mealAssignments = useMealPlanDraftStore((s) => s.mealAssignments);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);
  const setSelectionTarget = useMealPlanDraftStore((s) => s.setSelectionTarget);
  const resetDraft = useMealPlanDraftStore((s) => s.resetDraft);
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
  const [isPersisting, setIsPersisting] = useState(false);
  // Same Ino loader as the planner while "Regenerate" remakes the AI draft.
  const isFocused = useIsFocused();
  useAppLoading("mealPlan", isRegenerating && isFocused);

  const hasAssignments = Object.keys(mealAssignments).length > 0;

  useEffect(() => {
    if (hasAssignments) return;
    clearAssignCallbacks();
    navigation.reset({
      index: 0,
      routes: [{ name: "MealPlanHome" }],
    });
  }, [clearAssignCallbacks, hasAssignments, navigation]);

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

  // Navigate to BrowseRecipe with assignment context stored in draft store
  const openBrowseMeal = (
    dateKey: string,
    mealTypeLabel: string,
    replaceSlotIdx?: number,
  ) => {
    setSelectionTarget({
      dateKey,
      mealTypeLabel,
      replaceSlotIdx: replaceSlotIdx ?? null,
    });
    navigation.navigate("BrowseRecipe");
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
        return { ...prev, [dateKey]: slots.filter((_, i) => i !== slotIdx) };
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

  const copySlot = (dateKey: string, slotIdx: number) => {
    setMealAssignments((prev) => {
      const slots = [...prev[dateKey]];
      const source = slots[slotIdx];
      if (!source?.recipe) return prev;

      slots.splice(slotIdx + 1, 0, {
        ...source,
        isDefault: false,
      });

      return { ...prev, [dateKey]: slots };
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
        .map((slot, i) => (slot.label === label ? i : -1))
        .filter((i) => i !== -1);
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
        const slotIndex = daySlots.findIndex((s) => s.label === entry.meal_type);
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
      if (handlePlanLimitError(error)) return;
      hainAlert(
        "Generation Failed",
        error?.response?.data?.error ||
          error?.message ||
          "Could not regenerate the meal plan draft right now.",
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleBackPress = () => {
    clearAssignCallbacks();
    if (onBack) {
      onBack();
      return;
    }
    navigation.goBack();
  };

  const handleSavePress = async () => {
    if (!planTitle.trim()) {
      hainAlert("Title Required", "Please enter a name for your meal plan.");
      return;
    }

    const incompleteDays = Object.entries(mealAssignments).filter(
      ([, slots]) => !slots.some((slot) => slot.recipeId !== null),
    );
    if (incompleteDays.length > 0) {
      hainAlert(
        "Incomplete Plan",
        "Each day must have at least one meal assigned before saving.",
      );
      return;
    }

    const entries = Object.entries(mealAssignments).flatMap(([dateKey, slots]) =>
      slots
        .filter((slot) => slot.recipeId !== null)
        .map((slot) => ({
          scheduled_date: dateKey,
          meal_type: slot.label,
          recipe_id: slot.recipeId!,
          servings: 1,
        })),
    );

    try {
      setIsPersisting(true);
      const meta = {
        title: planTitle.trim(),
        startDate: format(startDate, "yyyy-MM-dd"),
        endDate: format(endDate, "yyyy-MM-dd"),
        usePantry,
      };

      if (editingPlanId) {
        await updateMealPlan(editingPlanId, entries, meta);
      } else {
        await saveMealPlan(entries, meta);
      }

      clearAssignCallbacks();
      resetDraft();
      navigation.reset({
        index: 0,
        routes: [{ name: "MealPlanHome" }],
      });
    } catch (error: any) {
      if (handlePlanLimitError(error)) return;
      hainAlert(
        "Error",
        error?.response?.data?.error ||
          error?.message ||
          "Failed to save meal plan. Please try again.",
      );
    } finally {
      setIsPersisting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      <MealPlanAssignMealsScreen
        mealAssignments={mealAssignments}
        startDate={startDate}
        endDate={endDate}
        getMealIcon={getMealIcon}
        onBack={handleBackPress}
        onOpenCopyModal={onOpenCopyModal ?? (() => {})}
        removeMealTypeGroup={removeMealTypeGroup}
        clearOrRemoveSlot={clearOrRemoveSlot}
        copySlot={copySlot}
        moveSlotInGroup={moveSlotInGroup}
        openBrowseMeal={openBrowseMeal}
        addMealSlotToDay={openAddMealTypeModal}
        onRegenerate={useAI ? handleRegenerate : undefined}
        isRegenerating={isRegenerating}
        handleSaveMealPlan={handleSavePress}
        isSaving={isPersisting}
      />

      {/* Add meal type modal */}
      <Modal
        visible={showAddMealTypeModal}
        transparent
        animationType="fade"
        onRequestClose={closeAddMealTypeModal}
      >
        {/* Moves the dialog up when the keyboard opens */}
        <KeyboardAvoidingView style={{ flex: 1 }}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeAddMealTypeModal}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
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
                <Text className="text-sm font-semibold text-gray-600">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  newMealTypeName.trim() ? "bg-[#194132]" : "bg-[#194132]/40"
                }`}
                onPress={addMealSlotToDay}
                disabled={!newMealTypeName.trim()}
              >
                <Text className="text-sm font-bold text-white">Add meal type</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
