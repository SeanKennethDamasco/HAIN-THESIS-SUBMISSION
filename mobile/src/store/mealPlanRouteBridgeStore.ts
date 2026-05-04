import { create } from "zustand";

type MealPlanRouteBridgeState = {
  plannerClose: (() => void) | null;
  plannerNext: (() => void) | null;
  assignBack: (() => void) | null;
  assignOpenCopyModal: ((dateKey: string) => void) | null;
  assignOpenMealSelection: ((dateKey: string, slotIndex: number) => void) | null;
  assignHandleSaveMealPlan: (() => void) | null;
  assignIsSaving: boolean;
  setPlannerCallbacks: (callbacks: {
    plannerClose: (() => void) | null;
    plannerNext: (() => void) | null;
  }) => void;
  setAssignCallbacks: (callbacks: {
    assignBack: (() => void) | null;
    assignOpenCopyModal: ((dateKey: string) => void) | null;
    assignOpenMealSelection: ((dateKey: string, slotIndex: number) => void) | null;
    assignHandleSaveMealPlan: (() => void) | null;
    assignIsSaving?: boolean;
  }) => void;
  clearPlannerCallbacks: () => void;
  clearAssignCallbacks: () => void;
};

export const useMealPlanRouteBridgeStore = create<MealPlanRouteBridgeState>((set) => ({
  plannerClose: null,
  plannerNext: null,
  assignBack: null,
  assignOpenCopyModal: null,
  assignOpenMealSelection: null,
  assignHandleSaveMealPlan: null,
  assignIsSaving: false,
  setPlannerCallbacks: ({ plannerClose, plannerNext }) =>
    set({ plannerClose, plannerNext }),
  setAssignCallbacks: ({
    assignBack,
    assignOpenCopyModal,
    assignOpenMealSelection,
    assignHandleSaveMealPlan,
    assignIsSaving = false,
  }) =>
    set({
      assignBack,
      assignOpenCopyModal,
      assignOpenMealSelection,
      assignHandleSaveMealPlan,
      assignIsSaving,
    }),
  clearPlannerCallbacks: () => set({ plannerClose: null, plannerNext: null }),
  clearAssignCallbacks: () =>
    set({
      assignBack: null,
      assignOpenCopyModal: null,
      assignOpenMealSelection: null,
      assignHandleSaveMealPlan: null,
      assignIsSaving: false,
    }),
}));
