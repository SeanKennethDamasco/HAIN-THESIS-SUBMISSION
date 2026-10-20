import { NavigatorScreenParams } from "@react-navigation/native";
import { FeedPost } from "../api/feedApi";

// Auth Stack Params
export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
  ResetPassword: { email: string };
  VerifyEmail: undefined;
  OnBoarding: undefined;
  TermsOfServiceScreen: undefined;
  PrivacyPolicyScreen: undefined;
};

export type VerificationStackParamList = {
  VerifyEmail: undefined;
};

export type MealPlanStackParamList = {
  MealPlanHome: undefined;
  MealPlanPlanner: undefined;
  MealPlanAssign: undefined;
  MealPlanCalendar: undefined;
  MealPlanPlans: undefined;
  MealPlanPlanDetail: { planId: string };
  FoodLog: { initialDate?: string } | undefined;
  FoodLogHistory: { selectedDate?: string } | undefined;
  FoodLogRecord: { dateKey: string };
  BrowseRecipe: undefined;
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

// Feed Stack Params
export type FeedStackParamList = {
  Feed: undefined;
  Search: undefined;
  Notifications: undefined;
  CreatePost: { resubmitPostId?: string; post?: FeedPost } | undefined;
  UserProfile: { userId: string };
  FollowersFollowing: { initialTab: "followers" | "following"; userId?: string; userName?: string };
  PostFeed: {
    postId: string;
    query?: string;
    openComments?: boolean;
    commentId?: string;
    parentCommentId?: string | null;
    commentAncestorIds?: string[];
    focusCommentInput?: boolean;
    hideTabBar?: boolean;
    fromNotification?: boolean;
    deletedCommentMessage?: string | null;
    singlePostOnly?: boolean;
    directLoad?: boolean;
    moderationType?: "POST_UNDER_REVIEW" | "POST_ACCEPTED" | "POST_REJECTED" | "POST_NEEDS_REVISION";
    postStatus?: "pending" | "approved" | "rejected" | "revision";
    adminRemarks?: string | null;
  };
  OfficialRecipeDetail: { recipeId: string; title?: string };
  CookingAssistant: {
    name: string;
    instructions: string[];
    food_image?: string;
    matched_ingredients: string[];
    missing_ingredients: string[];
    ingredients?: Array<{ name: string; amount: number | string; unit: string }>;
    servings?: number;
  };
  SearchAllPosts: { query: string; tab?: "all" | "people" | "posts" | "recipes" };
  SearchAllHain:  { query: string };
  RecipeDetail: {
    postId: string;
    openComments?: boolean;
    commentId?: string;
    parentCommentId?: string | null;
    commentAncestorIds?: string[];
    focusCommentInput?: boolean;
    hideTabBar?: boolean;
    fromNotification?: boolean;
    deletedCommentMessage?: string | null;
    directLoad?: boolean;
    moderationType?: "POST_UNDER_REVIEW" | "POST_ACCEPTED" | "POST_REJECTED" | "POST_NEEDS_REVISION";
    postStatus?: "pending" | "approved" | "rejected" | "revision";
    adminRemarks?: string | null;
  };
};

// Main Tab Params
export type MainTabParamList = {
  FeedTab: NavigatorScreenParams<FeedStackParamList>;
  RecipesTab: NavigatorScreenParams<RecipesStackParamList>;
  MealPlanTab: NavigatorScreenParams<MealPlanStackParamList>;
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
  RecipeDetail: {
    postId: string;
    directLoad?: boolean;
    moderationType?: "POST_UNDER_REVIEW" | "POST_ACCEPTED" | "POST_REJECTED" | "POST_NEEDS_REVISION";
    postStatus?: "pending" | "approved" | "rejected" | "revision";
    adminRemarks?: string | null;
  };
  CreatePost: { resubmitPostId?: string; post?: FeedPost } | undefined;
  Settings: undefined;
  Update: undefined;
  Interests: undefined;
  FoodRestrictions: undefined;
  AllergensScreen: undefined;
  DislikedFoodsScreen: undefined;
  AccountProfile: undefined;
  ChangePassword: undefined;
  DeleteAccount: undefined;
  DietaryChoices: undefined;
  HelpSupport: undefined;
  PaymentSettings: undefined;
  BillingHistory: undefined;
  DataExport: undefined;
  Subscriptions: { initialPlan?: string } | undefined;
  HainPlan: undefined;
  AddPaymentMethod: undefined;
  GCashPayment: { plan: "basic" | "pro"; billing: "monthly" | "annual"; amount: number };
  TermsAndPrivacy: undefined;
  TermsOfServiceScreen: undefined;
  PrivacyPolicyScreen: undefined;
  FollowersFollowing: { initialTab: "followers" | "following"; userId?: string; userName?: string };
  UserProfile: { userId: string };
};

export type SuggestionDetailParams = {
  recipeId?: string;
  /** Set only when opened from an AI-generated suggestion — used to record accept/cook feedback. */
  suggestionId?: string;
  name: string;
  description: string;
  food_image?: string;
  cooking_time: string;
  servings: number;
  region: string;
  matched_ingredients: string[];
  missing_ingredients: string[];
  similarity_score?: number;
  ingredients: Array<{ name: string; amount: number | string; unit: string }>;
  instructions: string[];
};

// Root Stack Params
export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Auth: NavigatorScreenParams<AuthStackParamList>;
  AccountSetup: NavigatorScreenParams<AccountSetupStackParamList>;
  OnboardingSuccess: undefined;
  Main: NavigatorScreenParams<MainTabParamList>;
  Add: undefined;
  VerifyEmail: undefined;
  AccountDeletionPending: undefined;
  PantryItem: { itemId?: string };
  GroceryList: undefined;
  GroceryItem: {
    folderId: string;
    folderName: string;
    folderCategory: string;
  };
  GenerateMealPlan: undefined;
  /** Food preference shortcuts from the Meals filter (see RootNavigator). */
  MealPrefAllergens: undefined;
  MealPrefDislikedFoods: undefined;
  MealPrefDietaryChoices: undefined;
  SavedRecipes: undefined;
  MediaViewer: undefined;
  SuggestionDetail: SuggestionDetailParams;
  CookingAssistant: {
    name: string;
    instructions: string[];
    food_image?: string;
    matched_ingredients: string[];
    missing_ingredients: string[];
    ingredients?: Array<{ name: string; amount: number | string; unit: string }>;
    servings?: number;
  };
  InoAssistant: {
    name: string;
    food_image?: string;
    currentStep: number;
    instructions: string[];
    matched_ingredients: string[];
    missing_ingredients?: string[];
    ingredients?: Array<{ name: string; amount: number | string; unit: string }>;
    servings?: number;
  };
  RecipesTab: undefined | { screen: string; id?: string };
  CookTutorial: {
    meal: {
      name?: string;
      image_url?: string;
      full_recipe?: {
        title?: string;
        instructions?: string;
      };
    };
  };
};

// Navigation Props Helper Types
declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
