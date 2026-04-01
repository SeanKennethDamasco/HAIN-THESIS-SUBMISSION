import { NavigatorScreenParams } from "@react-navigation/native";

// Auth Stack Params
export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

// Account Setup Stack Params
export type AccountSetupStackParamList = {
  SetupProfile: undefined;
  SelectLanguage: undefined;
  TellAboutYourself: undefined;
  YourInterests: undefined;
  FoodPreferences: undefined;
  CompleteProfile: undefined;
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
  FoodPreference: undefined;
  AccountProfile: undefined;
  ChangePassword: undefined;
  DeleteAccount: undefined;
  DietaryChoices: undefined;
  HelpSupport: undefined;
  PaymentSettings: undefined;
  Subscriptions: undefined;
  TermsAndPrivacy: undefined;
};

// Root Stack Params
export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Auth: NavigatorScreenParams<AuthStackParamList>;
  AccountSetup: NavigatorScreenParams<AccountSetupStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  PantryItem: { itemId?: string };
  GroceryList: undefined;
  GroceryItem: { itemId?: string };
  GenerateMealPlan: undefined;
  CookingAssistant: undefined;
  RecipesTab: undefined | { screen: string; id?: string };
};

// Navigation Props Helper Types
declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
