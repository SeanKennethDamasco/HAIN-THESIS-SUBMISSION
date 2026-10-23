import ApiClient from "./client";
import { Recipe } from "./recipesApi";

export interface CustomMeal {
  label: string;
  recipe?: Recipe;
}

export interface MealPlanDay {
  date: string;
  breakfast?: Recipe[];
  lunch?: Recipe[];
  dinner?: Recipe[];
  snacks?: Recipe[];
  customMeals?: CustomMeal[];
}

export interface MealPlan {
  id: string;
  userId: string;
  title: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  days: MealPlanDay[];
  createdAt: string;
  updatedAt: string;
}

export interface GenerateMealPlanRequest {
  startDate: string;
  days: number;
  preferences?: {
    dietaryRestrictions?: string[];
    cuisines?: string[];
    maxPrepTime?: number;
    servings?: number;
  };
  usePantryItems?: boolean;
}

export interface GenerateMealPlanDraftRequest {
  title: string;
  startDate: string;
  endDate: string;
  mealTypes: string[];
  usePantry: boolean;
}

export interface GeneratedMealPlanDraftEntry {
  scheduled_date: string;
  meal_type: string;
  recipe_id: string;
  recipe_title: string;
  recipe_image?: string | null;
  recipe_time?: number | null;
}

export interface GenerateMealPlanDraftResponse {
  entries: GeneratedMealPlanDraftEntry[];
}

export interface GenerateMealPlanResponse {
  mealPlan: MealPlan;
  shoppingList?: ShoppingListItem[];
}

export interface ShoppingListItem {
  name: string;
  quantity: number;
  unit: string;
  category: string;
  inPantry: boolean;
}

export const mealPlanApi = {
  /**
   * Generate AI-powered meal plan
   */
  generateMealPlan: async (
    request: GenerateMealPlanRequest,
  ): Promise<GenerateMealPlanResponse> => {
    const response = await ApiClient.post<GenerateMealPlanResponse>(
      "/meal-plan/generate",
      request,
    );
    return response.data;
  },

  /**
   * Get current (upcoming) meal plan
   */
  getCurrentMealPlan: async (): Promise<MealPlan | null> => {
    const response = await ApiClient.get<MealPlan | null>("/meals/plan");
    return response.data;
  },

  /**
   * Save a manually created meal plan
   */
  saveMealPlan: async (
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
    meta?: { title?: string; startDate?: string; endDate?: string; usePantry?: boolean },
  ): Promise<{ saved: number; groupId: string }> => {
    const response = await ApiClient.post<{ saved: number; groupId: string }>("/meals/plan", {
      entries,
      ...meta,
    });
    return response.data;
  },

  generateMealPlanDraft: async (
    request: GenerateMealPlanDraftRequest,
  ): Promise<GenerateMealPlanDraftResponse> => {
    const response = await ApiClient.post<GenerateMealPlanDraftResponse>(
      "/meal-plan/generate",
      request,
    );
    return response.data;
  },

  /**
   * Replace an existing meal plan
   */
  updateMealPlan: async (
    id: string,
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
    meta: { title: string; startDate: string; endDate: string; usePantry?: boolean },
  ): Promise<MealPlan> => {
    const response = await ApiClient.put<MealPlan>(`/meal-plan/${id}`, {
      entries,
      ...meta,
    });
    return response.data;
  },

  /**
   * Add dishes to an existing plan (keeps everything already in it).
   */
  addMealsToPlan: async (
    id: string,
    entries: { scheduled_date: string; meal_type: string; recipe_id: string; servings?: number }[],
  ): Promise<MealPlan> => {
    const response = await ApiClient.post<MealPlan>(`/meal-plan/${id}/items`, { entries });
    return response.data;
  },

  /**
   * Remove one dish from a day's meal slot (keeps the rest of the plan).
   */
  removeMealFromPlan: async (
    id: string,
    entry: { scheduled_date: string; meal_type: string; recipe_id: string },
  ): Promise<void> => {
    await ApiClient.post(`/meal-plan/${id}/items/remove`, entry);
  },

  /**
   * Get meal plan by ID
   */
  getMealPlanById: async (id: string): Promise<MealPlan> => {
    const response = await ApiClient.get<MealPlan>(`/meal-plan/${id}`);
    return response.data;
  },

  /**
   * Get all meal plans (history)
   */
  getMealPlans: async (): Promise<MealPlan[]> => {
    const response = await ApiClient.get<MealPlan[]>("/meal-plan");
    return response.data;
  },

  /**
   * Update a specific meal in the plan
   */
  updateMeal: async (
    mealPlanId: string,
    date: string,
    mealType: "breakfast" | "lunch" | "dinner" | "snacks",
    recipeId: string,
  ): Promise<MealPlan> => {
    const response = await ApiClient.put<MealPlan>(
      `/meal-plan/${mealPlanId}/meal`,
      {
        date,
        mealType,
        recipeId,
      },
    );
    return response.data;
  },

  /**
   * Delete meal plan
   */
  deleteMealPlan: async (id: string): Promise<void> => {
    await ApiClient.delete(`/meal-plan/${id}`);
  },

  /** Make this the account's one active plan (server side, all devices). */
  activateMealPlan: async (id: string): Promise<void> => {
    await ApiClient.post(`/meal-plan/${id}/activate`);
  },

  /** No active plan: Schedule shows nothing and no meal reminders are sent. */
  deactivateMealPlans: async (): Promise<void> => {
    await ApiClient.post("/meal-plan/deactivate");
  },

  /**
   * Reuse an existing meal plan on new dates. With an end date the plan's
   * days repeat to fill the range (or are cut off if it's shorter).
   */
  reuseMealPlan: async (
    id: string,
    newStartDate: string,
    newEndDate?: string,
  ): Promise<MealPlan> => {
    const response = await ApiClient.post<MealPlan>(`/meal-plan/${id}/reuse`, {
      new_start_date: newStartDate,
      ...(newEndDate ? { new_end_date: newEndDate } : {}),
    });
    return response.data;
  },

  /**
   * Mark a meal item as completed or uncompleted.
   * Calls PATCH /meal-plan/{planId}/items/{itemId}/complete
   * (is_completed field on meal_plan_items table)
   */
  markMealCompleted: async (
    planId: string,
    scheduledDate: string,
    mealType: string,
    recipeId: string,
    isCompleted: boolean,
  ): Promise<void> => {
    await ApiClient.patch(`/meal-plan/${planId}/items/complete`, {
      scheduled_date: scheduledDate,
      meal_type: mealType,
      recipe_id: recipeId,
      is_completed: isCompleted,
    });
  },

  /**
   * Generate shopping list from meal plan
   */
  generateShoppingList: async (
    mealPlanId: string,
  ): Promise<ShoppingListItem[]> => {
    const response = await ApiClient.get<ShoppingListItem[]>(
      `/meal-plan/${mealPlanId}/shopping-list`,
    );
    return response.data;
  },
};

export default mealPlanApi;
