import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * "Cooked" marks for planned dishes, shared by the Schedule tab and the Food
 * Log tab. Stored per plan + day: @hain_cooked_<planId>_<yyyy-MM-dd>.
 * `version` bumps on every change so the Schedule tab reloads its marks.
 */
export const cookedKey = (planId: string, dateKey: string) => `@hain_cooked_${planId}_${dateKey}`;

export async function getCookedIds(planId: string, dateKey: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(cookedKey(planId, dateKey));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

interface CookedMealsState {
  version: number;
  markCooked: (planId: string, dateKey: string, recipeId: string) => Promise<void>;
}

export const useCookedMealsStore = create<CookedMealsState>((set) => ({
  version: 0,
  markCooked: async (planId, dateKey, recipeId) => {
    const ids = await getCookedIds(planId, dateKey);
    ids.add(recipeId);
    await AsyncStorage.setItem(cookedKey(planId, dateKey), JSON.stringify([...ids])).catch(() => {});
    set((s) => ({ version: s.version + 1 }));
  },
}));
