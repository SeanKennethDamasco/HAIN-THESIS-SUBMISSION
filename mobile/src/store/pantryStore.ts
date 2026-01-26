import { create } from 'zustand';
import { pantryApi, PantryItem, CreatePantryItemData } from '../api/pantryApi';

interface PantryState {
  items: PantryItem[];
  isLoading: boolean;
  error: string | null;

  // Actions
  fetchItems: () => Promise<void>;
  getItemById: (id: string) => Promise<PantryItem>;
  createItem: (data: CreatePantryItemData) => Promise<void>;
  updateItem: (id: string, data: Partial<CreatePantryItemData>) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  updateQuantity: (id: string, quantity: number) => Promise<void>;
  getExpiringItems: (days?: number) => Promise<PantryItem[]>;
  clearError: () => void;
}

export const usePantryStore = create<PantryState>((set, get) => ({
  items: [],
  isLoading: false,
  error: null,

  fetchItems: async () => {
    set({ isLoading: true, error: null });
    try {
      const items = await pantryApi.getPantryItems();
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to fetch items',
        isLoading: false,
      });
    }
  },

  getItemById: async (id: string) => {
    try {
      return await pantryApi.getPantryItemById(id);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch item' });
      throw error;
    }
  },

  createItem: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const newItem = await pantryApi.createPantryItem(data);
      set((state) => ({
        items: [...state.items, newItem],
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to create item',
        isLoading: false,
      });
      throw error;
    }
  },

  updateItem: async (id, data) => {
    set({ isLoading: true, error: null });
    try {
      const updatedItem = await pantryApi.updatePantryItem(id, data);
      set((state) => ({
        items: state.items.map((item) =>
          item.id === id ? updatedItem : item
        ),
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to update item',
        isLoading: false,
      });
      throw error;
    }
  },

  deleteItem: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await pantryApi.deletePantryItem(id);
      set((state) => ({
        items: state.items.filter((item) => item.id !== id),
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to delete item',
        isLoading: false,
      });
      throw error;
    }
  },

  updateQuantity: async (id, quantity) => {
    try {
      const updatedItem = await pantryApi.updateQuantity(id, quantity);
      set((state) => ({
        items: state.items.map((item) =>
          item.id === id ? updatedItem : item
        ),
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to update quantity' });
      throw error;
    }
  },

  getExpiringItems: async (days = 7) => {
    try {
      return await pantryApi.getExpiringItems(days);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch expiring items' });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
