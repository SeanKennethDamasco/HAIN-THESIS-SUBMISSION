import { create } from 'zustand';
import {
  pantryApi,
  PantryItem,
  CreatePantryItemData,
  MealSuggestion,
} from '../api/pantryApi';

interface PantryState {
  items: PantryItem[];
  mealSuggestions: MealSuggestion[];
  isLoading: boolean;
  isLoadingSuggestions: boolean;
  error: string | null;

  loadItems: () => Promise<void>;
  addItem: (data: CreatePantryItemData) => Promise<void>;
  removeItem: (pantryId: string) => Promise<void>;
  fetchMealSuggestions: () => Promise<void>;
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
        error: error.response?.data?.error || 'Failed to fetch items',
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
        error: error.response?.data?.error || 'Failed to add item',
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
        error: error.response?.data?.error || 'Failed to delete item',
        isLoading: false,
      });
      throw error;
    }
  },

  fetchMealSuggestions: async () => {
    set({ isLoadingSuggestions: true, error: null });
    try {
      const suggestions = await pantryApi.getMealSuggestions();
      set({ mealSuggestions: suggestions, isLoadingSuggestions: false });
    } catch (error: any) {
      set({
        error:
          error.response?.data?.error || 'Failed to get meal suggestions',
        isLoadingSuggestions: false,
      });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
