import ApiCLient from "./client";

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
  similarity_score?: number;
  match_count?: number;
  match_percent?: number;
  ingredients: MealSuggestionIngredient[];
  instructions: string[];
  disliked_warning?: string[]; // disliked/allergen ingredients found in this meal
}

export interface GetMealSuggestionsOptions {
  source?: "pantry" | "grocery";
  /** Recipe names already shown this session — server excludes them so a refresh surfaces new dishes. */
  excludeNames?: string[];
}

export const pantryApi = {
  getPantryItems: async (): Promise<PantryItem[]> => {
    const response = await ApiCLient.get<PantryItem[]>("/pantry");
    return response.data;
  },

  createPantryItem: async (data: CreatePantryItemData): Promise<PantryItem> => {
    const response = await ApiCLient.post<PantryItem>("/pantry", data);
    return response.data;
  },

  deletePantryItem: async (pantryId: string): Promise<void> => {
    await ApiCLient.delete(`/pantry/${pantryId}`);
  },

  getMealSuggestions: async (options: GetMealSuggestionsOptions = {}): Promise<MealSuggestion[]> => {
    const { source = "pantry", excludeNames } = options;
    const response = await ApiCLient.post<{ suggestions: MealSuggestion[] }>(
      "/meals/suggest",
      { source, excludeNames },
      { timeout: 45000 },
    );
    return response.data.suggestions;
  },

  /** Suggests recipes scoped to a specific ingredient list (e.g. one grocery folder). */
  suggestForIngredients: async (ingredientNames: string[]): Promise<MealSuggestion[]> => {
    const response = await ApiCLient.post<{ suggestions: MealSuggestion[] }>(
      "/meals/suggest",
      { ingredientNames },
      { timeout: 45000 },
    );
    return response.data.suggestions;
  },

  /** Records that the user opened a specific AI suggestion's detail view. */
  acceptSuggestion: async (suggestionId: string): Promise<void> => {
    await ApiCLient.post(`/meals/suggestions/${suggestionId}/accept`);
  },
};

export default pantryApi;
