import apiClient from "./client";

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

export interface MealSuggestion {
  name: string;
  description: string;
  matched_ingredients: string[];
  missing_ingredients: string[];
  difficulty: string;
  cooking_time: string;
  image_url?: string;
  region: string;
  full_recipe?: any;
  similarity_score?: number;
}

export const pantryApi = {
  getPantryItems: async (): Promise<PantryItem[]> => {
    const response = await apiClient.get<PantryItem[]>("/pantry");
    return response.data;
  },

  createPantryItem: async (data: CreatePantryItemData): Promise<PantryItem> => {
    const response = await apiClient.post<PantryItem>("/pantry", data);
    return response.data;
  },

  deletePantryItem: async (pantryId: string): Promise<void> => {
    await apiClient.delete(`/pantry/${pantryId}`);
  },

  getMealSuggestions: async (): Promise<MealSuggestion[]> => {
    const response = await apiClient.post<{ suggestions: MealSuggestion[] }>(
      "/meals/suggest",
      {},
      { timeout: 30000 },
    );
    return response.data.suggestions;
  },
};

export default pantryApi;
