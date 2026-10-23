/**
 * HAIN subscription limits (Table 2 "HAIN Subscription Limits").
 *
 * The server enforces every limit it can see (server/src/utils/
 * subscriptionLimits.js — keep the two in step). This copy is for what only
 * the app knows about: grocery folders, substitutions, newsfeed ads, and
 * showing a limit before the user runs into it.
 *
 * `Infinity` means unlimited.
 */

export type PlanTier = "free" | "basic" | "pro";

export type PlanLimits = {
  showAds: boolean;
  pantryItems: number;
  aiSuggestionsPerWeek: number;
  recipeSearchResults: number;
  substitutionsPerRecipe: number;
  groceryFolders: number;
  groceryItems: number;
  cookingAssistantPerWeek: number;
  /** Ino chat + voice prompts per day (Freemium 5). */
  cookingAssistantPerDay: number;
  aiMealPlansPerWeek: number;
  mealSlotDishes: number;
  foodLogEntriesPerDay: number;
};

export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  free: {
    showAds: true,
    pantryItems: 30,
    aiSuggestionsPerWeek: 10,
    recipeSearchResults: 20,
    substitutionsPerRecipe: 3,
    groceryFolders: 5,
    groceryItems: 50,
    cookingAssistantPerWeek: Infinity,
    cookingAssistantPerDay: 5,
    aiMealPlansPerWeek: 3,
    mealSlotDishes: 1,
    foodLogEntriesPerDay: 5,
  },
  basic: {
    showAds: false,
    pantryItems: 75,
    aiSuggestionsPerWeek: 50,
    recipeSearchResults: Infinity,
    substitutionsPerRecipe: 10,
    groceryFolders: 20,
    groceryItems: Infinity,
    cookingAssistantPerWeek: 100,
    cookingAssistantPerDay: Infinity,
    aiMealPlansPerWeek: Infinity,
    mealSlotDishes: 7,
    foodLogEntriesPerDay: 15,
  },
  pro: {
    showAds: false,
    pantryItems: Infinity,
    aiSuggestionsPerWeek: Infinity,
    recipeSearchResults: Infinity,
    substitutionsPerRecipe: Infinity,
    groceryFolders: Infinity,
    groceryItems: Infinity,
    cookingAssistantPerWeek: Infinity,
    cookingAssistantPerDay: Infinity,
    aiMealPlansPerWeek: Infinity,
    mealSlotDishes: Infinity,
    foodLogEntriesPerDay: Infinity,
  },
};

/** "premium" is the older name for Pro; anything unknown is Freemium. */
export function planTier(tier: string | null | undefined): PlanTier {
  if (tier === "pro" || tier === "premium") return "pro";
  if (tier === "basic") return "basic";
  return "free";
}

export const planLimits = (tier: string | null | undefined): PlanLimits =>
  PLAN_LIMITS[planTier(tier)];

export const PLAN_NAMES: Record<PlanTier, string> = { free: "Freemium", basic: "Basic", pro: "Pro" };

/** The plan to suggest when a limit is hit. */
export const upgradePlanFor = (tier: string | null | undefined): PlanTier =>
  planTier(tier) === "free" ? "basic" : "pro";
