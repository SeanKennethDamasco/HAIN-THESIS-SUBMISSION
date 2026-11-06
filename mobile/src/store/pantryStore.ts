import { create } from "zustand";
import {
  pantryApi,
  PantryItem,
  CreatePantryItemData,
  MealSuggestion,
} from "../api/pantryApi";

// Dishes shown since the app opened (see fetchMealSuggestions).
const seenSuggestionNames = new Set<string>();

interface PantryState {
  items: PantryItem[];
  mealSuggestions: MealSuggestion[];
  /** Batches of past meal suggestions this session, oldest first. */
  mealSuggestionHistory: MealSuggestion[][];
  mealSuggestionHistoryIndex: number;
  isLoading: boolean;
  isLoadingSuggestions: boolean;
  error: string | null;

  loadItems: () => Promise<void>;
  addItem: (data: CreatePantryItemData) => Promise<void>;
  /** Add multiple items with a single server refresh at the end. */
  addItemsBatch: (dataList: CreatePantryItemData[]) => Promise<void>;
  updateItem: (pantryId: string, data: Omit<CreatePantryItemData, "name"> & { name?: string }) => Promise<void>;
  removeItem: (pantryId: string) => Promise<void>;
  /** Remove every pantry item. Throws if some couldn't be removed (those stay). */
  clearAll: () => Promise<void>;
  fetchMealSuggestions: (options?: { refresh?: boolean; source?: "pantry" | "grocery" }) => Promise<void>;
  clearError: () => void;
  /** Forget the signed-out account's pantry and suggestions (logout). */
  reset: () => void;
}

/**
 * After a successful save, reload the list. If the reload can't reach the
 * server (offline), the save still happened — it's queued on this phone — so
 * show it locally instead of reporting the save as failed.
 */
async function reloadAfterWrite(
  current: PantryItem[],
  applyLocally: (items: PantryItem[]) => PantryItem[],
): Promise<PantryItem[]> {
  try {
    return await pantryApi.getPantryItems();
  } catch {
    return applyLocally(current);
  }
}

export const usePantryStore = create<PantryState>((set, get) => ({
  items: [],
  mealSuggestions: [],
  mealSuggestionHistory: [],
  mealSuggestionHistoryIndex: -1,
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
      // Saved on the server, or on this phone when offline (see offlineSync).
      const created = await pantryApi.createPantryItem(data);
      const items = await reloadAfterWrite(get().items, (current) => [
        created,
        ...current.filter((i) => i.pantry_id !== created.pantry_id),
      ]);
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
    const created: PantryItem[] = [];
    const refresh = () =>
      reloadAfterWrite(get().items, (current) => [
        ...created,
        ...current.filter((i) => !created.some((c) => c.pantry_id === i.pantry_id)),
      ]);
    try {
      for (const data of dataList) {
        created.push(await pantryApi.createPantryItem(data));
      }
      set({ items: await refresh(), isLoading: false });
    } catch (error: any) {
      // Items before the failing one were saved — show them, and tell the
      // caller how many made it (error.addedCount) so it can keep the rest.
      set({
        items: created.length > 0 ? await refresh() : get().items,
        error: error.response?.data?.error || "Failed to add items",
        isLoading: false,
      });
      error.addedCount = created.length;
      throw error;
    }
  },

  updateItem: async (pantryId, data) => {
    set({ isLoading: true, error: null });
    try {
      const updated = await pantryApi.updatePantryItem(pantryId, data);
      // Full refresh: a category change updates the shared ingredient row,
      // which can affect other pantry items with the same ingredient.
      const items = await reloadAfterWrite(get().items, (current) =>
        current.map((i) => (i.pantry_id === pantryId ? { ...i, ...updated } : i)),
      );
      set({ items, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to update item",
        isLoading: false,
      });
      throw error;
    }
  },

  removeItem: async (pantryId) => {
    // Optimistically remove from local state so the UI updates instantly,
    // instead of waiting on a full pantry list round-trip after the delete.
    const previousItems = get().items;
    set({
      items: previousItems.filter((item) => item.pantry_id !== pantryId),
      error: null,
    });
    try {
      await pantryApi.deletePantryItem(pantryId);
    } catch (error: any) {
      // Roll back on failure since the item was never actually deleted.
      set({
        items: previousItems,
        error: error.response?.data?.error || "Failed to delete item",
      });
      throw error;
    }
  },

  clearAll: async () => {
    // Empty the list at once, then delete each item. Each delete goes through
    // the same offline queue as a single delete, so this works offline too.
    const previousItems = get().items;
    if (previousItems.length === 0) return;
    set({ items: [], error: null });
    // A few at a time, so a big pantry doesn't fire every request at once.
    const failed: PantryItem[] = [];
    let next = 0;
    const worker = async () => {
      while (next < previousItems.length) {
        const item = previousItems[next++];
        try {
          await pantryApi.deletePantryItem(item.pantry_id);
        } catch {
          failed.push(item);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, previousItems.length) }, worker));
    if (failed.length > 0) {
      // Put back only the ones that weren't deleted (keep anything added meanwhile).
      set((state) => ({
        items: [...failed, ...state.items],
        error: "Some items couldn't be removed",
      }));
      throw new Error(`${failed.length} pantry item(s) couldn't be removed`);
    }
  },

  fetchMealSuggestions: async (options = {}) => {
    const { refresh = false, source = "pantry" } = options;
    set({ isLoadingSuggestions: true, error: null });
    try {
      // On refresh, tell the server every dish already shown this session
      // (not just the ones on screen) so each refresh brings new dishes
      // instead of going back and forth between the same few.
      if (refresh) get().mealSuggestions.forEach((s) => seenSuggestionNames.add(s.name));
      const excludeNames = refresh ? Array.from(seenSuggestionNames) : undefined;
      const suggestions = await pantryApi.getMealSuggestions({ source, excludeNames });
      // Everything that fits has been shown: start the rotation over.
      if (refresh && suggestions.length > 0 && suggestions.every((s) => seenSuggestionNames.has(s.name))) {
        seenSuggestionNames.clear();
      }
      // Replace, don't merge — every suggestion here was just computed
      // against the current pantry. Splicing in the previous batch would
      // keep showing cards built from a pantry state that may no longer be
      // accurate (e.g. a matched ingredient the user has since removed).
      set({
        mealSuggestions: suggestions,
        isLoadingSuggestions: false,
      });
    } catch (error: any) {
      set({
        error: error.response?.data?.error || "Failed to get meal suggestions",
        isLoadingSuggestions: false,
      });
      throw error;
    }
  },

  viewPreviousMealSuggestions: () => {
    const { mealSuggestionHistory, mealSuggestionHistoryIndex } = get();
    const index = mealSuggestionHistoryIndex - 1;
    if (index < 0) return;
    set({ mealSuggestions: mealSuggestionHistory[index], mealSuggestionHistoryIndex: index });
  },

  viewNextMealSuggestions: () => {
    const { mealSuggestionHistory, mealSuggestionHistoryIndex } = get();
    const index = mealSuggestionHistoryIndex + 1;
    if (index >= mealSuggestionHistory.length) return;
    set({ mealSuggestions: mealSuggestionHistory[index], mealSuggestionHistoryIndex: index });
  },

  clearError: () => set({ error: null }),

  reset: () => {
    seenSuggestionNames.clear();
    set({
      items: [],
      mealSuggestions: [],
      mealSuggestionHistory: [],
      mealSuggestionHistoryIndex: -1,
      isLoading: false,
      isLoadingSuggestions: false,
      error: null,
    });
  },
}));
