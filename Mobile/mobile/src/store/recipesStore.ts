import { create } from 'zustand';
import { recipesApi, Recipe, CreateRecipeData, RecipeFilters } from '../api/recipesApi';

interface RecipesState {
  recipes: Recipe[];
  favorites: Recipe[];
  isLoading: boolean;
  error: string | null;

  // Actions
  fetchRecipes: (filters?: RecipeFilters) => Promise<void>;
  getRecipeById: (id: string) => Promise<Recipe>;
  createRecipe: (data: CreateRecipeData) => Promise<void>;
  updateRecipe: (id: string, data: Partial<CreateRecipeData>) => Promise<void>;
  deleteRecipe: (id: string) => Promise<void>;
  fetchFavorites: () => Promise<void>;
  addToFavorites: (recipeId: string) => Promise<void>;
  removeFromFavorites: (recipeId: string) => Promise<void>;
  searchByPantry: () => Promise<Recipe[]>;
  clearError: () => void;
}

export const useRecipesStore = create<RecipesState>((set, get) => ({
  recipes: [],
  favorites: [],
  isLoading: false,
  error: null,

  fetchRecipes: async (filters) => {
    set({ isLoading: true, error: null });
    try {
      const recipes = await recipesApi.getRecipes(filters);
      set({ recipes, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to fetch recipes',
        isLoading: false,
      });
    }
  },

  getRecipeById: async (id: string) => {
    try {
      return await recipesApi.getRecipeById(id);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch recipe' });
      throw error;
    }
  },

  createRecipe: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const newRecipe = await recipesApi.createRecipe(data);
      set((state) => ({
        recipes: [newRecipe, ...state.recipes],
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to create recipe',
        isLoading: false,
      });
      throw error;
    }
  },

  updateRecipe: async (id, data) => {
    set({ isLoading: true, error: null });
    try {
      const updatedRecipe = await recipesApi.updateRecipe(id, data);
      set((state) => ({
        recipes: state.recipes.map((recipe) =>
          recipe.id === id ? updatedRecipe : recipe
        ),
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to update recipe',
        isLoading: false,
      });
      throw error;
    }
  },

  deleteRecipe: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await recipesApi.deleteRecipe(id);
      set((state) => ({
        recipes: state.recipes.filter((recipe) => recipe.id !== id),
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to delete recipe',
        isLoading: false,
      });
      throw error;
    }
  },

  fetchFavorites: async () => {
    set({ isLoading: true, error: null });
    try {
      const favorites = await recipesApi.getFavorites();
      set({ favorites, isLoading: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || 'Failed to fetch favorites',
        isLoading: false,
      });
    }
  },

  addToFavorites: async (recipeId) => {
    try {
      await recipesApi.addToFavorites(recipeId);
      // Optionally refetch favorites
      await get().fetchFavorites();
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to add to favorites' });
      throw error;
    }
  },

  removeFromFavorites: async (recipeId) => {
    try {
      await recipesApi.removeFromFavorites(recipeId);
      set((state) => ({
        favorites: state.favorites.filter((recipe) => recipe.id !== recipeId),
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to remove from favorites' });
      throw error;
    }
  },

  searchByPantry: async () => {
    try {
      return await recipesApi.searchByPantry();
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to search recipes' });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
