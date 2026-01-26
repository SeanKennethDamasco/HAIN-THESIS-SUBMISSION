import { NavigatorScreenParams } from "@react-navigation/native";

// Auth Stack Params
export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

// Main Tab Params
export type MainTabParamList = {
  FeedTab: undefined;
  RecipesTab: NavigatorScreenParams<RecipesStackParamList>;
  AddTab: undefined;
  MealPlanTab: undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList>;
};

// Home Stack Params
export type HomeStackParamList = {
  Home: undefined;
  Feed: undefined;
};

// Recipes Stack Params
export type RecipesStackParamList = {
  RecipeList: undefined;
  RecipeDetail: { recipeId: string };
  NewRecipe: undefined;
};

// Profile Stack Params
export type ProfileStackParamList = {
  Profile: undefined;
  Settings: undefined;
  Update: undefined;
};

// Root Stack Params
export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  PantryItem: { itemId?: string };
  GroceryList: undefined;
  GroceryItem: { itemId?: string };
  GenerateMealPlan: undefined;
  CookingAssistant: undefined;
};

// Navigation Props Helper Types
declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
