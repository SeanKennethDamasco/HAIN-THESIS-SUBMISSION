import ApiClient from "./client";
import { cached } from "../utils/apiCache";

/**
 * GET /meals/:id, cached on the device for 6 hours (recipes rarely change).
 * Shared by the Cook Now and Hain recipe screens, so opening a recipe you've
 * seen before is instant — even offline.
 */
export const getRecipeDetailCached = (id: string) =>
  cached(`recipes:detail:${id}`, async () => (await ApiClient.get<any>(`/meals/${id}`)).data, {
    ttlMs: 6 * 60 * 60 * 1000,
    persist: true,
  });

export interface BookmarkedRecipe {
  id: string;
  title: string;
  cuisine: string;
  region: string;
  image?: string;
  cookingTime: string;
  servings: string;
  bookmarkedAt: string;
  savedVia: "official" | "ai";
}

export interface Recipe {
  id: string;
  recipe_id?: string;
  recipeNo?: number;
  title: string;
  description: string;
  ingredients: Ingredient[];
  instructions: string[];
  prepTime: number;
  cookTime: number;
  cooking_time?: string | number;
  servings: number;
  cuisine?: string;
  region?: string;
  tags: string[];
  dietary_tags?: string[];
  allergens?: string[];
  substitution?: string[];
  ner?: string[];
  food_image?: string;
  food_category?: string[];
  course_type?: string[];
  meal_type?: string[];
  mealType?: string[];
  difficulty?: string;
  image?: string;
  /** Fits the user's Interests (set by /meals/browse with personalize=1). */
  forYou?: boolean;
  /** The user's allergens / disliked foods in it — only when Settings shows such dishes. */
  allergenWarning?: string[];
  dislikedWarning?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Ingredient {
  name: string;
  amount: number;
  unit: string;
  notes?: string;
}

export interface CreateRecipeData {
  title: string;
  description: string;
  ingredients: Ingredient[];
  instructions: string[];
  prepTime: number;
  cookTime: number;
  servings: number;
  cuisine?: string;
  region?: string;
  tags: string[];
  food_image?: string;
}

export interface RecipeFilters {
  search?: string;
  tags?: string[];
  cuisine?: string;
  region?: string;
  maxPrepTime?: number;
  limit?: number;
  offset?: number;
}

export const recipesApi = {
  /**
   * Get all recipes with optional filters
   */
  getRecipes: async (filters?: RecipeFilters): Promise<Recipe[]> => {
    // The recipe dataset is shared and rarely changes: cache results.
    // Searches stay in memory briefly; full browse lists also persist.
    const key = `recipes:list:${JSON.stringify(
      Object.entries(filters ?? {})
        .filter(([, v]) => v !== undefined && v !== "")
        .sort(([a], [b]) => a.localeCompare(b)),
    )}`;
    const isSearch = !!filters?.search?.trim();
    return cached(
      key,
      async () => (await ApiClient.get<Recipe[]>("/meals/browse", { params: filters })).data,
      { ttlMs: isSearch ? 5 * 60 * 1000 : 30 * 60 * 1000, persist: !isSearch },
    );
  },

  /**
   * Get a single recipe by ID
   */
  getRecipeById: async (id: string): Promise<Recipe> => {
    const d = await getRecipeDetailCached(id);
    // Server now returns ingredients from recipe_ingredients table with {name, amount, unit, preparation}
    return {
      ...d,
      food_image: d.food_image ?? d.image,
      cooking_time: d.cooking_time ?? d.cookingTime,
      ingredients: Array.isArray(d.ingredients) ? d.ingredients : [],
    } as Recipe;
  },

  /**
   * Create a new recipe
   */
  createRecipe: async (data: CreateRecipeData): Promise<Recipe> => {
    const response = await ApiClient.post<Recipe>("/recipes", data);
    return response.data;
  },

  /**
   * Update an existing recipe
   */
  updateRecipe: async (
    id: string,
    data: Partial<CreateRecipeData>,
  ): Promise<Recipe> => {
    const response = await ApiClient.put<Recipe>(`/recipes/${id}`, data);
    return response.data;
  },

  /**
   * Delete a recipe
   */
  deleteRecipe: async (id: string): Promise<void> => {
    await ApiClient.delete(`/recipes/${id}`);
  },

  /**
   * Get user's favorite recipes
   */
  getFavorites: async (): Promise<Recipe[]> => {
    const response = await ApiClient.get<Recipe[]>("/recipes/favorites");
    return response.data;
  },

  /**
   * Add recipe to favorites
   */
  addToFavorites: async (recipeId: string): Promise<void> => {
    await ApiClient.post(`/recipes/${recipeId}/favorite`);
  },

  /**
   * Remove recipe from favorites
   */
  removeFromFavorites: async (recipeId: string): Promise<void> => {
    await ApiClient.delete(`/recipes/${recipeId}/favorite`);
  },

  /**
   * Search recipes based on available pantry items
   */
  searchByPantry: async (): Promise<Recipe[]> => {
    const response = await ApiClient.get<Recipe[]>("/recipes/search/by-pantry");
    return response.data;
  },

  /**
   * Bookmark a recipe. `savedVia` records whether this was saved by
   * browsing the Hain library directly or off an AI/Ino suggestion, so the
   * Saved Recipes screen can split them into tabs.
   */
  bookmarkRecipe: async (recipeId: string, savedVia: "official" | "ai" = "official"): Promise<void> => {
    await ApiClient.post(`/feed/recipes/${recipeId}/bookmark`, { savedVia });
  },

  /**
   * Remove bookmark from a recipe
   */
  unbookmarkRecipe: async (recipeId: string): Promise<void> => {
    await ApiClient.delete(`/feed/recipes/${recipeId}/bookmark`);
  },

  /**
   * The current user's saved Hain library / AI-suggested recipes.
   */
  getBookmarkedRecipes: async (): Promise<BookmarkedRecipe[]> => {
    const response = await ApiClient.get<BookmarkedRecipe[]>("/feed/recipes/bookmarked");
    return response.data;
  },

  /**
   * Report an AI-suggested recipe/meal
   */
  reportRecipe: async (recipeId: string, reason: string, reasonText?: string, context?: string): Promise<void> => {
    await ApiClient.post(`/feed/recipes/${recipeId}/report`, {
      reason,
      reason_text: reasonText || null,
      report_context: context || null,
    });
  },
};

export default recipesApi;
