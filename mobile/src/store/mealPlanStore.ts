import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import {
  mealPlanApi,
  MealPlan,
  GenerateMealPlanRequest,
  ShoppingListItem,
} from '../api/mealPlanApi';

const ACTIVE_MEAL_PLAN_ID_KEY = '@hain_active_meal_plan_id';

const toDateKey = (date = new Date()) => format(date, 'yyyy-MM-dd');

const isMealPlanEnded = (plan: MealPlan | null) => {
  if (!plan?.endDate) return false;
  return plan.endDate < toDateKey();
};

interface MealPlanState {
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
  reuseMealPlan: (id: string, newStartDate: string) => Promise<MealPlan>;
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

export const useMealPlanStore = create<MealPlanState>((set, get) => ({
  currentMealPlan: null,
  mealPlans: [],
  shoppingList: [],
  editMealPlanDraft: null,
  isLoading: false,
  error: null,

  setCurrentMealPlan: (plan) => {
    if (isMealPlanEnded(plan)) {
      set({ currentMealPlan: null });
      AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY).catch(() => {});
      return;
    }

    set({ currentMealPlan: plan });
    if (plan?.id) {
      AsyncStorage.setItem(ACTIVE_MEAL_PLAN_ID_KEY, plan.id).catch(() => {});
    } else {
      AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY).catch(() => {});
    }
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
    try {
      const activeMealPlanId =
        get().currentMealPlan?.id ||
        (await AsyncStorage.getItem(ACTIVE_MEAL_PLAN_ID_KEY));
      const mealPlan = activeMealPlanId
        ? await mealPlanApi.getMealPlanById(activeMealPlanId)
        : await mealPlanApi.getCurrentMealPlan();

      if (isMealPlanEnded(mealPlan)) {
        await AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY);
        set({ currentMealPlan: null, isLoading: false });
        return;
      }

      set({ currentMealPlan: mealPlan, isLoading: false });
    } catch (error: any) {
      try {
        await AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY);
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
      set((state) => ({
        mealPlans: state.mealPlans.filter((plan) => plan.id !== id),
        currentMealPlan:
          state.currentMealPlan?.id === id ? null : state.currentMealPlan,
        isLoading: false,
      }));
      const activeMealPlanId = await AsyncStorage.getItem(ACTIVE_MEAL_PLAN_ID_KEY);
      if (activeMealPlanId === id) {
        await AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY);
      }
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to delete meal plan',
        isLoading: false,
      });
      throw error;
    }
  },

  reuseMealPlan: async (id, newStartDate) => {
    set({ isLoading: true, error: null });
    try {
      const reusedPlan = await mealPlanApi.reuseMealPlan(id, newStartDate);
      const mealPlans = await mealPlanApi.getMealPlans();
      set({
        currentMealPlan: reusedPlan,
        mealPlans,
        isLoading: false,
      });
      await AsyncStorage.setItem(ACTIVE_MEAL_PLAN_ID_KEY, reusedPlan.id);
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
        await AsyncStorage.removeItem(ACTIVE_MEAL_PLAN_ID_KEY);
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
        await AsyncStorage.setItem(ACTIVE_MEAL_PLAN_ID_KEY, mealPlan.id);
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
