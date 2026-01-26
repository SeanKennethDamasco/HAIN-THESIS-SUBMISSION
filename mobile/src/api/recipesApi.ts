import apiClient from './client';

export interface Recipe {
  id: string;
  title: string;
  description: string;
  ingredients: Ingredient[];
  instructions: string[];
  prepTime: number;
  cookTime: number;
  servings: number;
  difficulty: 'easy' | 'medium' | 'hard';
  cuisine?: string;
  tags: string[];
  image?: string;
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
  difficulty: 'easy' | 'medium' | 'hard';
  cuisine?: string;
  tags: string[];
  image?: string;
}

export interface RecipeFilters {
  search?: string;
  tags?: string[];
  cuisine?: string;
  difficulty?: string;
  maxPrepTime?: number;
  limit?: number;
  offset?: number;
}

export const recipesApi = {
  /**
   * Get all recipes with optional filters
   */
  getRecipes: async (filters?: RecipeFilters): Promise<Recipe[]> => {
    const response = await apiClient.get<Recipe[]>('/recipes', {
      params: filters,
    });
    return response.data;
  },

  /**
   * Get a single recipe by ID
   */
  getRecipeById: async (id: string): Promise<Recipe> => {
    const response = await apiClient.get<Recipe>(`/recipes/${id}`);
    return response.data;
  },

  /**
   * Create a new recipe
   */
  createRecipe: async (data: CreateRecipeData): Promise<Recipe> => {
    const response = await apiClient.post<Recipe>('/recipes', data);
    return response.data;
  },

  /**
   * Update an existing recipe
   */
  updateRecipe: async (id: string, data: Partial<CreateRecipeData>): Promise<Recipe> => {
    const response = await apiClient.put<Recipe>(`/recipes/${id}`, data);
    return response.data;
  },

  /**
   * Delete a recipe
   */
  deleteRecipe: async (id: string): Promise<void> => {
    await apiClient.delete(`/recipes/${id}`);
  },

  /**
   * Get user's favorite recipes
   */
  getFavorites: async (): Promise<Recipe[]> => {
    const response = await apiClient.get<Recipe[]>('/recipes/favorites');
    return response.data;
  },

  /**
   * Add recipe to favorites
   */
  addToFavorites: async (recipeId: string): Promise<void> => {
    await apiClient.post(`/recipes/${recipeId}/favorite`);
  },

  /**
   * Remove recipe from favorites
   */
  removeFromFavorites: async (recipeId: string): Promise<void> => {
    await apiClient.delete(`/recipes/${recipeId}/favorite`);
  },

  /**
   * Search recipes based on available pantry items
   */
  searchByPantry: async (): Promise<Recipe[]> => {
    const response = await apiClient.get<Recipe[]>('/recipes/search/by-pantry');
    return response.data;
  },
};

export default recipesApi;
