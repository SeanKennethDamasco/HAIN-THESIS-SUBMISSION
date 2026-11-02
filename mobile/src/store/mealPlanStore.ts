import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import {
  mealPlanApi,
  MealPlan,
  GenerateMealPlanRequest,
  ShoppingListItem,
} from '../api/mealPlanApi';
import { userStorageKey } from '../utils/userStorageKey';

// Per account: the plan last activated by this account on this phone.
const activePlanKey = () => userStorageKey('@hain_active_meal_plan_id');

const toDateKey = (date = new Date()) => format(date, 'yyyy-MM-dd');

const isMealPlanEnded = (plan: MealPlan | null) => {
  if (!plan?.endDate) return false;
  return plan.endDate < toDateKey();
};

interface MealPlanState {
  /** Forget the signed-out account's plans (logout). */
  reset: () => void;
  currentMealPlan: MealPlan | null;
  mealPlans: MealPlan[];
  shoppingList: ShoppingListItem[];
  editMealPlanDraft: MealPlan | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setCurrentMealPlan: (plan: MealPlan | null) => void;
  generateMealPlan: (request: GenerateMealPlanRequest) => Promise<void>;
  fetchCurrentMealPlan: () => Promise<void>;
  fetchMealPlans: () => Promise<void>;
  getMealPlanById: (id: string) => Promise<MealPlan>;
  updateMeal: (
    mealPlanId: string,
    date: string,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snacks',
    recipeId: string
  ) => Promise<void>;
  deleteMealPlan: (id: string) => Promise<void>;
  reuseMealPlan: (id: string, newStartDate: string, newEndDate?: string) => Promise<MealPlan>;
  updateMealPlan: (
    id: string,
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
    meta: { title: string; startDate: string; endDate: string; usePantry?: boolean },
  ) => Promise<MealPlan>;
  addMealsToPlan: (
    id: string,
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
  ) => Promise<MealPlan>;
  removeMealFromPlan: (
    id: string,
    entry: { scheduled_date: string; meal_type: string; recipe_id: string },
  ) => Promise<void>;
  startEditingMealPlan: (plan: MealPlan) => void;
  consumeEditMealPlanDraft: () => void;
  generateShoppingList: (mealPlanId: string) => Promise<void>;
  saveMealPlan: (
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
    meta?: { title?: string; startDate?: string; endDate?: string; usePantry?: boolean },
  ) => Promise<void>;
  clearError: () => void;
}

// Mirrors the active plan to the server. Without this only the phone knew it,
// so whenever the phone had no active plan the server's fallback (the newest
// plan) came back on the Schedule tab — e.g. right after switching away from
// it — and reminders kept coming for every plan.
// fetchCurrentMealPlan waits for the latest sync, so the Schedule tab never
// reads the server's answer from before the switch.
let pendingActiveSync: Promise<void> = Promise.resolve();
const syncActivePlan = (id: string | null) => {
  pendingActiveSync = (id ? mealPlanApi.activateMealPlan(id) : mealPlanApi.deactivateMealPlans()).catch(() => {});
  return pendingActiveSync;
};

export const useMealPlanStore = create<MealPlanState>((set, get) => ({
  currentMealPlan: null,
  mealPlans: [],
  shoppingList: [],
  editMealPlanDraft: null,
  isLoading: false,
  error: null,

  reset: () =>
    set({ currentMealPlan: null, mealPlans: [], shoppingList: [], editMealPlanDraft: null, isLoading: false, error: null }),

  setCurrentMealPlan: (plan) => {
    // An ended plan can't be the active one (its days are all past); it's
    // reused onto new dates instead. Leave the current plan as it is —
    // clearing it here used to wipe the user's real active plan.
    if (isMealPlanEnded(plan)) return;

    set({ currentMealPlan: plan });
    if (plan?.id) {
      AsyncStorage.setItem(activePlanKey(), plan.id).catch(() => {});
    } else {
      AsyncStorage.removeItem(activePlanKey()).catch(() => {});
    }
    syncActivePlan(plan?.id ?? null);
  },

  generateMealPlan: async (request) => {
    set({ isLoading: true, error: null });
    try {
      const response = await mealPlanApi.generateMealPlan(request);
      set({
        currentMealPlan: response.mealPlan,
        shoppingList: response.shoppingList || [],
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to generate meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  fetchCurrentMealPlan: async () => {
    set({ isLoading: true, error: null });
    await pendingActiveSync;
    try {
      const activeMealPlanId =
        get().currentMealPlan?.id ||
        (await AsyncStorage.getItem(activePlanKey()));
      const mealPlan = activeMealPlanId
        ? await mealPlanApi.getMealPlanById(activeMealPlanId)
        : await mealPlanApi.getCurrentMealPlan();

      if (isMealPlanEnded(mealPlan)) {
        await AsyncStorage.removeItem(activePlanKey());
        set({ currentMealPlan: null, isLoading: false });
        return;
      }

      set({ currentMealPlan: mealPlan, isLoading: false });
    } catch (error: any) {
      try {
        await AsyncStorage.removeItem(activePlanKey());
        const mealPlan = await mealPlanApi.getCurrentMealPlan();
        if (isMealPlanEnded(mealPlan)) {
          set({ currentMealPlan: null, isLoading: false });
          return;
        }
        set({ currentMealPlan: mealPlan, isLoading: false });
      } catch {
        set({
          error: error.response?.data?.message || 'Failed to fetch meal plan',
          isLoading: false,
        });
      }
    }
  },

  fetchMealPlans: async () => {
    set({ isLoading: true, error: null });
    try {
      const mealPlans = await mealPlanApi.getMealPlans();
      set({ mealPlans, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to fetch meal plans',
        isLoading: false,
      });
    }
  },

  getMealPlanById: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const mealPlan = await mealPlanApi.getMealPlanById(id);
      set((state) => ({
        mealPlans: state.mealPlans.some((plan) => plan.id === id)
          ? state.mealPlans.map((plan) => (plan.id === id ? mealPlan : plan))
          : [mealPlan, ...state.mealPlans],
        isLoading: false,
      }));
      return mealPlan;
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to fetch meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  updateMeal: async (mealPlanId, date, mealType, recipeId) => {
    set({ isLoading: true, error: null });
    try {
      const updatedMealPlan = await mealPlanApi.updateMeal(
        mealPlanId,
        date,
        mealType,
        recipeId
      );
      set({
        currentMealPlan: updatedMealPlan,
        isLoading: false,
      });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to update meal',
        isLoading: false,
      });
      throw error;
    }
  },

  deleteMealPlan: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await mealPlanApi.deleteMealPlan(id);
      const wasShowing = get().currentMealPlan?.id === id;
      set((state) => ({
        mealPlans: state.mealPlans.filter((plan) => plan.id !== id),
        currentMealPlan:
          state.currentMealPlan?.id === id ? null : state.currentMealPlan,
        isLoading: false,
      }));
      const activeMealPlanId = await AsyncStorage.getItem(activePlanKey());
      if (activeMealPlanId === id) {
        await AsyncStorage.removeItem(activePlanKey());
      }
      // Otherwise the server's next "current plan" (the newest other plan)
      // would quietly take its place on the Schedule tab.
      if (wasShowing || activeMealPlanId === id) syncActivePlan(null);
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to delete meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  reuseMealPlan: async (id, newStartDate, newEndDate) => {
    set({ isLoading: true, error: null });
    try {
      const reusedPlan = await mealPlanApi.reuseMealPlan(id, newStartDate, newEndDate);
      const mealPlans = await mealPlanApi.getMealPlans();
      set({
        currentMealPlan: reusedPlan,
        mealPlans,
        isLoading: false,
      });
      await AsyncStorage.setItem(activePlanKey(), reusedPlan.id);
      syncActivePlan(reusedPlan.id);
      return reusedPlan;
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to reuse meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  updateMealPlan: async (id, entries, meta) => {
    set({ isLoading: true, error: null });
    try {
      const updatedPlan = await mealPlanApi.updateMealPlan(id, entries, meta);
      const mealPlans = await mealPlanApi.getMealPlans();
      set((state) => ({
        currentMealPlan:
          state.currentMealPlan?.id === id && !isMealPlanEnded(updatedPlan)
            ? updatedPlan
            : state.currentMealPlan?.id === id
              ? null
              : state.currentMealPlan,
        mealPlans,
        isLoading: false,
      }));
      if (isMealPlanEnded(updatedPlan)) {
        await AsyncStorage.removeItem(activePlanKey());
      }
      return updatedPlan;
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to update meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  addMealsToPlan: async (id, entries) => {
    const updatedPlan = await mealPlanApi.addMealsToPlan(id, entries);
    // Reload the current plan the same way the app does on start, so every
    // screen sees the new dishes (with full recipe details).
    const [current, mealPlans] = await Promise.all([
      mealPlanApi.getCurrentMealPlan().catch(() => null),
      mealPlanApi.getMealPlans().catch(() => null),
    ]);
    set((state) => ({
      currentMealPlan:
        state.currentMealPlan?.id === id ? current ?? updatedPlan : state.currentMealPlan,
      ...(mealPlans ? { mealPlans } : {}),
    }));
    return updatedPlan;
  },

  removeMealFromPlan: async (id, entry) => {
    await mealPlanApi.removeMealFromPlan(id, entry);
    const current = await mealPlanApi.getCurrentMealPlan().catch(() => null);
    set((state) => ({
      currentMealPlan: state.currentMealPlan?.id === id ? current : state.currentMealPlan,
    }));
  },

  startEditingMealPlan: (plan) => set({ editMealPlanDraft: plan }),

  consumeEditMealPlanDraft: () => set({ editMealPlanDraft: null }),

  generateShoppingList: async (mealPlanId) => {
    set({ isLoading: true, error: null });
    try {
      const shoppingList = await mealPlanApi.generateShoppingList(mealPlanId);
      set({ shoppingList, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to generate shopping list',
        isLoading: false,
      });
      throw error;
    }
  },

  saveMealPlan: async (entries, meta) => {
    set({ isLoading: true, error: null });
    try {
      await mealPlanApi.saveMealPlan(entries, meta);
      const [mealPlan, mealPlans] = await Promise.all([
        mealPlanApi.getCurrentMealPlan(),
        mealPlanApi.getMealPlans(),
      ]);
      set({ currentMealPlan: mealPlan, mealPlans, isLoading: false });
      if (mealPlan?.id) {
        await AsyncStorage.setItem(activePlanKey(), mealPlan.id);
      }
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to save meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
