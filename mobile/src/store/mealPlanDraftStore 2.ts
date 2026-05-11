import { create } from "zustand";

export type MealSlotDraft = {
  label: string;
  isDefault: boolean;
  recipe: string | null;
  recipeId: string | null;
  recipeImage: string | null;
  recipeTime: number | null;
};

export type SelectionTarget = {
  dateKey: string;
  mealTypeLabel: string;
  replaceSlotIdx: number | null;
};

type MealPlanDraftState = {
  editingPlanId: string | null;
  editingOriginalStartDate: Date | null;
  planTitle: string;
  startDate: Date;
  endDate: Date;
  selectedMealTypes: string[];
  customMealTypes: string[];
  usePantry: boolean;
  useAI: boolean;
  mealAssignments: Record<string, MealSlotDraft[]>;
  showAddMealType: boolean;
  newMealTypeInput: string;
  showStartPicker: boolean;
  showEndPicker: boolean;
  selectionTarget: SelectionTarget | null;
  setEditingPlanId: (value: string | null) => void;
  setEditingOriginalStartDate: (value: Date | null) => void;
  setPlanTitle: (value: string) => void;
  setStartDate: (value: Date) => void;
  setEndDate: (value: Date) => void;
  setSelectedMealTypes: (value: string[] | ((prev: string[]) => string[])) => void;
  setCustomMealTypes: (value: string[] | ((prev: string[]) => string[])) => void;
  setUsePantry: (value: boolean) => void;
  setUseAI: (value: boolean) => void;
  setMealAssignments: (
    value:
      | Record<string, MealSlotDraft[]>
      | ((prev: Record<string, MealSlotDraft[]>) => Record<string, MealSlotDraft[]>),
  ) => void;
  setShowAddMealType: (value: boolean) => void;
  setNewMealTypeInput: (value: string) => void;
  setShowStartPicker: (value: boolean) => void;
  setShowEndPicker: (value: boolean) => void;
  setSelectionTarget: (value: SelectionTarget | null) => void;
  resetDraft: () => void;
};

const getDefaultState = () => ({
  editingPlanId: null,
  editingOriginalStartDate: null,
  planTitle: "",
  startDate: new Date(),
  endDate: new Date(),
  selectedMealTypes: ["Breakfast"],
  customMealTypes: [],
  usePantry: false,
  useAI: false,
  mealAssignments: {},
  showAddMealType: false,
  newMealTypeInput: "",
  showStartPicker: false,
  showEndPicker: false,
  selectionTarget: null,
});

export const useMealPlanDraftStore = create<MealPlanDraftState>((set) => ({
  ...getDefaultState(),
  setEditingPlanId: (value) => set({ editingPlanId: value }),
  setEditingOriginalStartDate: (value) => set({ editingOriginalStartDate: value }),
  setPlanTitle: (value) => set({ planTitle: value }),
  setStartDate: (value) => set({ startDate: value }),
  setEndDate: (value) => set({ endDate: value }),
  setSelectedMealTypes: (value) =>
    set((state) => ({
      selectedMealTypes:
        typeof value === "function" ? value(state.selectedMealTypes) : value,
    })),
  setCustomMealTypes: (value) =>
    set((state) => ({
      customMealTypes:
        typeof value === "function" ? value(state.customMealTypes) : value,
    })),
  setUsePantry: (value) => set({ usePantry: value }),
  setUseAI: (value) => set({ useAI: value }),
  setMealAssignments: (value) =>
    set((state) => ({
      mealAssignments:
        typeof value === "function" ? value(state.mealAssignments) : value,
    })),
  setShowAddMealType: (value) => set({ showAddMealType: value }),
  setNewMealTypeInput: (value) => set({ newMealTypeInput: value }),
  setShowStartPicker: (value) => set({ showStartPicker: value }),
  setShowEndPicker: (value) => set({ showEndPicker: value }),
  setSelectionTarget: (value) => set({ selectionTarget: value }),
  resetDraft: () => set(getDefaultState()),
}));
