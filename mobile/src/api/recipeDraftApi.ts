import ApiClient from "./client";

/** A structured recipe written by the AI recipe writer, ready to fill the form. */
export interface RecipeDraft {
  title: string;
  caption: string;
  cuisine: string;
  servings: number | null;
  cooking_time_minutes: number | null;
  meal_types: string[];
  courses: string[];
  food_categories: string[];
  allergens: string[];
  dietary_tags: string[];
  ingredients: { name: string; amount: string; unit: string; substitutions: string[] }[];
  steps: string[];
}

/**
 * Which part of the recipe to fill — one per step of the recipe journey.
 * "step" turns one thing the user said into exactly one cooking step.
 */
export type RecipeDraftSection = "full" | "general" | "ingredients" | "steps" | "step" | "details";

/** Language for the AI-written caption and steps: English or Tagalog. */
export type RecipeLanguage = "en" | "tl";

export const recipeDraftApi = {
  /** Turns the user's own description of how they cook a dish into a recipe draft. */
  createDraft: async (text: string): Promise<RecipeDraft> =>
    (await ApiClient.post<{ draft: RecipeDraft }>("/recipe-draft", { text }, { timeout: 60000 })).data.draft,

  /**
   * Fills one part of the recipe: "general" / "ingredients" / "steps" from what
   * the user said, or "details" (time, servings, classifications) from the
   * recipe built so far. `sessionId` makes one recipe count once toward the
   * weekly allowance, however many steps use AI.
   */
  draftSection: async (params: {
    section: RecipeDraftSection;
    text?: string;
    recipe?: {
      title: string;
      caption: string;
      cuisine: string;
      ingredients: { name: string; amount: string; unit: string }[];
      steps: string[];
    };
    sessionId: string;
    /** What the AI writes the caption and steps in. */
    language?: RecipeLanguage;
  }): Promise<RecipeDraft> =>
    (await ApiClient.post<{ draft: RecipeDraft }>("/recipe-draft", params, { timeout: 60000 })).data.draft,
};

export default recipeDraftApi;
