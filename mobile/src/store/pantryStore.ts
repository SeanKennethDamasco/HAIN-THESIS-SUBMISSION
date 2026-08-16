import { create } from "zustand";
import {
  pantryApi,
  PantryItem,
  CreatePantryItemData,
  MealSuggestion,
} from "../api/pantryApi";

interface PantryState {
  items: PantryItem[];
  mealSuggestions: MealSuggestion[];
  isLoading: boolean;
  isLoadingSuggestions: boolean;
  error: string | null;

  loadItems: () => Promise<void>;
  addItem: (data: CreatePantryItemData) => Promise<void>;
  /** Add multiple items with a single server refresh at the end. */
  addItemsBatch: (dataList: CreatePantryItemData[]) => Promise<void>;
  removeItem: (pantryId: string) => Promise<void>;
  fetchMealSuggestions: (source?: "pantry" | "grocery") => Promise<void>;
  clearError: () => void;
}

export const usePantryStore = create<PantryState>((set) => ({
  items: [],
  mealSuggestions: [],
  isLoading: false,
  isLoadingSuggestions: false,
  error: null,

  loadItems: async () => {
    set({ isLoading: true, error: null });
    try {
      const items = await pantryApi.getPantryItems();
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to fetch items",
        isLoading: false,
      });
    }
  },

  addItem: async (data) => {
    set({ isLoading: true, error: null });
    try {
      await pantryApi.createPantryItem(data);
      const items = await pantryApi.getPantryItems();
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to add item",
        isLoading: false,
      });
      throw error;
    }
  },

  /**
   * Create all pantry items sequentially, then do a single list refresh.
   * Avoids N intermediate refreshes (and N isLoading flips) that occur
   * when calling addItem() in a loop — which is the root cause of transient
   * duplicate-key warnings when items are added rapidly.
   */
  addItemsBatch: async (dataList) => {
    if (dataList.length === 0) return;
    set({ isLoading: true, error: null });
    try {
      for (const data of dataList) {
        await pantryApi.createPantryItem(data);
      }
      const items = await pantryApi.getPantryItems();
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to add items",
        isLoading: false,
      });
      throw error;
    }
  },

  removeItem: async (pantryId) => {
    set({ isLoading: true, error: null });
    try {
      await pantryApi.deletePantryItem(pantryId);
      const items = await pantryApi.getPantryItems();
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to delete item",
        isLoading: false,
      });
      throw error;
    }
  },

  fetchMealSuggestions: async (source = "pantry") => {
    set({ isLoadingSuggestions: true, error: null });
    try {
      const suggestions = await pantryApi.getMealSuggestions(source);
      // Merge instead of replace — earlier recommendations stay visible/
      // revisitable after a refresh instead of being wiped out. New results
      // are shown first; anything already seen (by name) keeps its place.
      set((state) => {
        const seen = new Set(suggestions.map((s) => s.name));
        const stillFresh = state.mealSuggestions.filter((s) => !seen.has(s.name));
        return {
          mealSuggestions: [...suggestions, ...stillFresh],
          isLoadingSuggestions: false,
        };
      });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to get meal suggestions",
        isLoadingSuggestions: false,
      });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
