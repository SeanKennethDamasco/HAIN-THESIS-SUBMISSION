import React, { useState } from "react";
import { Platform } from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useAppLoading } from "../../components/AppLoadingHost";
import { SafeAreaView } from "react-native-safe-area-context";
import { addDays, eachDayOfInterval, format } from "date-fns";
import MealPlanPlannerScreen from "./MealPlanPlannerScreen";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import { Ionicons } from "@expo/vector-icons";
import { mealPlanApi } from "../../api/mealPlanApi";
import { containsBlockedWord, BLOCKED_WORD_MESSAGE } from "../../constants/blockedWords";
import { hainAlert } from "../../components/hainAlert";
import { handlePlanLimitError } from "../../utils/planUpsell";

export default function MealPlanPlannerRouteScreen() {
  const navigation = useNavigation<any>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const editingPlanId = useMealPlanDraftStore((s) => s.editingPlanId);
  const editingOriginalStartDate = useMealPlanDraftStore((s) => s.editingOriginalStartDate);
  const planTitle = useMealPlanDraftStore((s) => s.planTitle);
  const setPlanTitle = useMealPlanDraftStore((s) => s.setPlanTitle);
  const startDate = useMealPlanDraftStore((s) => s.startDate);
  const setStartDate = useMealPlanDraftStore((s) => s.setStartDate);
  const endDate = useMealPlanDraftStore((s) => s.endDate);
  const setEndDate = useMealPlanDraftStore((s) => s.setEndDate);
  const showStartPicker = useMealPlanDraftStore((s) => s.showStartPicker);
  const setShowStartPicker = useMealPlanDraftStore((s) => s.setShowStartPicker);
  const showEndPicker = useMealPlanDraftStore((s) => s.showEndPicker);
  const setShowEndPicker = useMealPlanDraftStore((s) => s.setShowEndPicker);
  const selectedMealTypes = useMealPlanDraftStore((s) => s.selectedMealTypes);
  const setSelectedMealTypes = useMealPlanDraftStore((s) => s.setSelectedMealTypes);
  const customMealTypes = useMealPlanDraftStore((s) => s.customMealTypes);
  const setCustomMealTypes = useMealPlanDraftStore((s) => s.setCustomMealTypes);
  const showAddMealType = useMealPlanDraftStore((s) => s.showAddMealType);
  const setShowAddMealType = useMealPlanDraftStore((s) => s.setShowAddMealType);
  const newMealTypeInput = useMealPlanDraftStore((s) => s.newMealTypeInput);
  const setNewMealTypeInput = useMealPlanDraftStore((s) => s.setNewMealTypeInput);
  const usePantry = useMealPlanDraftStore((s) => s.usePantry);
  const setUsePantry = useMealPlanDraftStore((s) => s.setUsePantry);
  const useAI = useMealPlanDraftStore((s) => s.useAI);
  // "Ino is cooking up your plan" over a dimmed, blurred screen while the AI
  // draft generates (the non-AI path is instant, so it never shows there).
  const isFocused = useIsFocused();
  useAppLoading("mealPlan", isSubmitting && useAI && isFocused);
  const setUseAI = useMealPlanDraftStore((s) => s.setUseAI);
  const mealAssignments = useMealPlanDraftStore((s) => s.mealAssignments);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);
  const resetDraft = useMealPlanDraftStore((s) => s.resetDraft);

  const DEFAULT_MEAL_TYPES = ["Breakfast", "Lunch", "Dinner"];
  const allMealTypes = [...DEFAULT_MEAL_TYPES, ...customMealTypes];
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
  const toggleMealType = (type: string) => {
    setSelectedMealTypes(
      selectedMealTypes.includes(type)
        ? selectedMealTypes.filter((t) => t !== type)
        : [...selectedMealTypes, type],
    );
  };
  const addCustomMealType = () => {
    const trimmed = newMealTypeInput.trim();
    if (!trimmed || containsBlockedWord(trimmed)) return;
    const allTypes = [...DEFAULT_MEAL_TYPES, ...customMealTypes].map((t) => t.toLowerCase());
    if (allTypes.includes(trimmed.toLowerCase())) return;
    setCustomMealTypes([...customMealTypes, trimmed]);
    setSelectedMealTypes([...selectedMealTypes, trimmed]);
    setNewMealTypeInput("");
    setShowAddMealType(false);
  };
  const removeCustomMealType = (type: string) => {
    setCustomMealTypes(customMealTypes.filter((t) => t !== type));
    setSelectedMealTypes(selectedMealTypes.filter((t) => t !== type));
  };
  const closePlanner = () => {
    resetDraft();
    navigation.goBack();
  };
  const reconcileAssignmentsForConfig = () => {
    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const next: typeof mealAssignments = {};

    days.forEach((day, index) => {
      const dateKey = format(day, "yyyy-MM-dd");
      const sourceDateKey = editingOriginalStartDate
        ? format(addDays(editingOriginalStartDate, index), "yyyy-MM-dd")
        : dateKey;
      const existingSlots =
        mealAssignments[sourceDateKey] || mealAssignments[dateKey] || [];
      next[dateKey] = selectedMealTypes.map((type) => {
        const matchingSlot = existingSlots.find((slot) => slot.label === type);
        return (
          matchingSlot ?? {
            label: type,
            isDefault: DEFAULT_MEAL_TYPES.includes(type),
            recipe: null,
            recipeId: null,
            recipeImage: null,
            recipeTime: null,
          }
        );
      });
    });

    setMealAssignments(next);
  };
  const generateAssignmentsWithApi = async () => {
    const response = await mealPlanApi.generateMealPlanDraft({
      title: planTitle.trim(),
      startDate: format(startDate, "yyyy-MM-dd"),
      endDate: format(endDate, "yyyy-MM-dd"),
      mealTypes: selectedMealTypes,
      usePantry,
    });

    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const next: typeof mealAssignments = {};

    days.forEach((day) => {
      const dateKey = format(day, "yyyy-MM-dd");
      next[dateKey] = selectedMealTypes.map((type) => ({
        label: type,
        isDefault: DEFAULT_MEAL_TYPES.includes(type),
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
  };
  const handleNext = async () => {
    const trimmedTitle = planTitle.trim();

    if (!trimmedTitle) {
      hainAlert("Title Required", "Please enter a name for your meal plan.");
      return;
    }

    if (containsBlockedWord(trimmedTitle) || customMealTypes.some(containsBlockedWord)) {
      hainAlert("Inappropriate Language", BLOCKED_WORD_MESSAGE);
      return;
    }

    if (selectedMealTypes.length === 0) {
      hainAlert("Meal Types Required", "Select at least one meal type.");
      return;
    }

    try {
      setIsSubmitting(true);

      if (useAI) {
        await generateAssignmentsWithApi();
        navigation.navigate("MealPlanAssign");
        return;
      }

      if (editingPlanId) {
        reconcileAssignmentsForConfig();
        navigation.navigate("MealPlanAssign");
        return;
      }

      const days = eachDayOfInterval({ start: startDate, end: endDate });
      const assignments: typeof mealAssignments = {};

      days.forEach((day) => {
        const dateKey = format(day, "yyyy-MM-dd");
        assignments[dateKey] = selectedMealTypes.map((type) => ({
          label: type,
          isDefault: DEFAULT_MEAL_TYPES.includes(type),
          recipe: null,
          recipeId: null,
          recipeImage: null,
          recipeTime: null,
        }));
      });

      setMealAssignments(assignments);
      navigation.navigate("MealPlanAssign");
    } catch (error: any) {
      if (handlePlanLimitError(error)) return;
      hainAlert(
        "Generation Failed",
        error?.response?.data?.error ||
          error?.message ||
          "Could not generate a meal plan draft right now.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <MealPlanPlannerScreen
          editingPlanId={editingPlanId}
          closePlanner={closePlanner}
          planTitle={planTitle}
          setPlanTitle={setPlanTitle}
          startDate={startDate}
          endDate={endDate}
          showStartPicker={showStartPicker}
          showEndPicker={showEndPicker}
          setShowStartPicker={setShowStartPicker}
          setShowEndPicker={setShowEndPicker}
          setStartDate={setStartDate}
          setEndDate={setEndDate}
          allMealTypes={allMealTypes}
          selectedMealTypes={selectedMealTypes}
          defaultMealTypes={DEFAULT_MEAL_TYPES}
          getMealIcon={getMealIcon}
          toggleMealType={toggleMealType}
          removeCustomMealType={removeCustomMealType}
          showAddMealType={showAddMealType}
          setShowAddMealType={setShowAddMealType}
          newMealTypeInput={newMealTypeInput}
          setNewMealTypeInput={setNewMealTypeInput}
          addCustomMealType={addCustomMealType}
          usePantry={usePantry}
          setUsePantry={setUsePantry}
          useAI={useAI}
          setUseAI={setUseAI}
          handleNext={handleNext}
          isSubmitting={isSubmitting}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
