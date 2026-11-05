import ApiCLient from "./client";
import { offlineRead, offlineWrite } from "../utils/offlineSync";
import { cached } from "../utils/apiCache";
import { suggestionShowFlags } from "../store/suggestionPrefsStore";

export interface PantryItem {
  pantry_id: string;
  ingredient_name: string;
  category: string;
  quantity: string | null;
  unit: string | null;
  expiry_date: string | null;
  purchase_date: string | null;
  notes: string | null;
  created_at: string;
}

export interface CreatePantryItemData {
  name: string;
  category?: string;
  quantity?: string;
  unit?: string;
  expiryDate?: string;
  notes?: string;
}

export interface MealSuggestionIngredient {
  name: string;
  amount: number | string;
  unit: string;
}

export interface MealSuggestion {
  recipe_id?: string;
  suggestion_id?: string;
  name: string;
  description: string;
  matched_ingredients: string[];
  missing_ingredients: string[];
  cooking_time: string;
  servings: number;
  food_image?: string;
  region: string;
  cuisine?: string | null;
  /** e.g. ["Breakfast", "Lunch"] — used by the Meals tab filter. */
  meal_type?: string[];
  similarity_score?: number;
  match_count?: number;
  match_percent?: number;
  ingredients: MealSuggestionIngredient[];
  instructions: string[];
  /** Diet tags of the recipe, e.g. ["Halal", "Gluten-Free"]. */
  dietary_tags?: string[];
  /** The user's allergens in this dish (only sent when Settings shows such dishes). */
  allergen_warning?: string[];
  /** The user's "Not to my liking" foods in this dish (same). */
  disliked_warning?: string[];
}

export interface GetMealSuggestionsOptions {
  source?: "pantry" | "grocery";
  /** Recipe names already shown this session — server excludes them so a refresh surfaces new dishes. */
  excludeNames?: string[];
}

export const pantryApi = {
  // Reads and writes below work offline too (see utils/offlineSync).
  getPantryItems: async (): Promise<PantryItem[]> =>
    offlineRead("pantry", async () => (await ApiCLient.get<PantryItem[]>("/pantry")).data),

  createPantryItem: async (data: CreatePantryItemData): Promise<PantryItem> =>
    offlineWrite({
      entity: "pantry",
      kind: "create",
      body: data as Record<string, any>,
      online: async (clientKey) =>
        (await ApiCLient.post<PantryItem>("/pantry", data, {
          headers: clientKey ? { "Idempotency-Key": clientKey } : undefined,
        })).data,
    }),

  updatePantryItem: async (
    pantryId: string,
    // `name` renames the item (fixing a typo).
    data: Omit<CreatePantryItemData, "name"> & { name?: string },
  ): Promise<PantryItem> =>
    offlineWrite({
      entity: "pantry",
      kind: "update",
      targetId: pantryId,
      body: data as Record<string, any>,
      online: async () => (await ApiCLient.put<PantryItem>(`/pantry/${pantryId}`, data)).data,
    }),

  deletePantryItem: async (pantryId: string): Promise<void> => {
    await offlineWrite({
      entity: "pantry",
      kind: "delete",
      targetId: pantryId,
      online: async () => {
        await ApiCLient.delete(`/pantry/${pantryId}`);
      },
    });
  },

  getMealSuggestions: async (options: GetMealSuggestionsOptions = {}): Promise<MealSuggestion[]> => {
    const { source = "pantry", excludeNames } = options;
    const response = await ApiCLient.post<{ suggestions: MealSuggestion[] }>(
      "/meals/suggest",
      // Settings → Meal Suggestions: keep (and mark) allergen / disliked dishes?
      { source, excludeNames, ...suggestionShowFlags() },
      { timeout: 45000 },
    );
    return response.data.suggestions;
  },

  /** Suggests recipes scoped to a specific ingredient list (e.g. one grocery folder). */
  suggestForIngredients: async (ingredientNames: string[]): Promise<MealSuggestion[]> => {
    const response = await ApiCLient.post<{ suggestions: MealSuggestion[] }>(
      "/meals/suggest",
      { ingredientNames, ...suggestionShowFlags() },
      { timeout: 45000 },
    );
    return response.data.suggestions;
  },

  /**
   * The food vocabulary used to check ingredient names as they're typed —
   * the same list the server checks against. Same for every user, so it's
   * cached on the phone (works offline once loaded).
   */
  getFoodWords: (): Promise<string[]> =>
    cached(
      // v2: the list now has fruits like "strawberry" (older phones cached one without).
      "pantry:food-words:v2",
      async () => (await ApiCLient.get<{ words: string[] }>("/pantry/food-words")).data.words,
      { ttlMs: 7 * 24 * 60 * 60 * 1000, persist: true },
    ),

  /**
   * Voice add (test): turns what the user said ("dalawang kilo ng manok at
   * tatlong itlog") into items for the Add to Pantry form. Nothing is saved.
   */
  voiceItems: async (
    text: string,
  ): Promise<{ items: { name: string; quantity: string; unit: string }[]; skipped: string[] }> =>
    (await ApiCLient.post("/pantry/voice-items", { text }, { timeout: 30000 })).data,

  /** Records that the user opened a specific AI suggestion's detail view. */
  acceptSuggestion: async (suggestionId: string): Promise<void> => {
    await ApiCLient.post(`/meals/suggestions/${suggestionId}/accept`);
  },
};

export default pantryApi;
