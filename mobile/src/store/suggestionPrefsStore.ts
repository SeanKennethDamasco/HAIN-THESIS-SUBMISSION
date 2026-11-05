import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Settings → Meal Suggestions, remembered on the phone. Both on by default.
 *   hideAllergenDishes — leave out dishes with the user's allergens
 *   hideDislikedDishes — leave out dishes with their "Not to my liking" foods
 * Off: those dishes are shown last, with a yellow warning ribbon on the card
 * (meal suggestions and meal plan lists). Generated meal plans always leave
 * them out.
 */
const ALLERGEN_KEY = "@hain_hide_allergen_dishes";
const DISLIKED_KEY = "@hain_hide_disliked_dishes";

interface SuggestionPrefsState {
  hideAllergenDishes: boolean;
  hideDislikedDishes: boolean;
  setHideAllergenDishes: (value: boolean) => void;
  setHideDislikedDishes: (value: boolean) => void;
  init: () => Promise<void>;
}

export const useSuggestionPrefsStore = create<SuggestionPrefsState>((set) => ({
  hideAllergenDishes: true,
  hideDislikedDishes: true,
  setHideAllergenDishes: (value) => {
    set({ hideAllergenDishes: value });
    AsyncStorage.setItem(ALLERGEN_KEY, value ? "1" : "0").catch(() => {});
  },
  setHideDislikedDishes: (value) => {
    set({ hideDislikedDishes: value });
    AsyncStorage.setItem(DISLIKED_KEY, value ? "1" : "0").catch(() => {});
  },
  init: async () => {
    try {
      const [allergens, disliked] = await Promise.all([
        AsyncStorage.getItem(ALLERGEN_KEY),
        AsyncStorage.getItem(DISLIKED_KEY),
      ]);
      if (allergens === "1" || allergens === "0") set({ hideAllergenDishes: allergens === "1" });
      if (disliked === "1" || disliked === "0") set({ hideDislikedDishes: disliked === "1" });
    } catch {}
  },
}));

/** What /meals/suggest needs to keep (and mark) such dishes. */
export const suggestionShowFlags = () => {
  const { hideAllergenDishes, hideDislikedDishes } = useSuggestionPrefsStore.getState();
  return { showAllergenDishes: !hideAllergenDishes, showDislikedDishes: !hideDislikedDishes };
};

/** The same for /meals/browse query params. */
export const browseShowParams = (): Record<string, string> => {
  const { showAllergenDishes, showDislikedDishes } = suggestionShowFlags();
  return {
    ...(showAllergenDishes ? { show_allergens: "1" } : {}),
    ...(showDislikedDishes ? { show_disliked: "1" } : {}),
  };
};
