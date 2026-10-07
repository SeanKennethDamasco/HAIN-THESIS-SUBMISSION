import { create } from "zustand";

/** Which section of the Pantry tab is showing — the center button's icon follows it. */
export type PantrySection = "pantry" | "meals" | "shoplist";
/** Which tab of Meal Plan is showing (Food Log turns the button into "new label"). */
export type MealPlanSection = "schedule" | "foodlog" | "plans";

interface FabState {
  trigger: number;
  activeTab: string | null;
  pantrySection: PantrySection;
  mealPlanSection: MealPlanSection;
  setMealPlanSection: (section: MealPlanSection) => void;
  fire: (tab: string) => void;
  reset: () => void;
  setPantrySection: (section: PantrySection) => void;
}

export const useFabStore = create<FabState>((set) => ({
  trigger: 0,
  activeTab: null,
  pantrySection: "pantry",
  mealPlanSection: "schedule",
  setMealPlanSection: (section) => set({ mealPlanSection: section }),
  fire: (tab: string) => set((s) => ({ trigger: s.trigger + 1, activeTab: tab })),
  reset: () => set({ activeTab: null }),
  setPantrySection: (section) => set({ pantrySection: section }),
}));
