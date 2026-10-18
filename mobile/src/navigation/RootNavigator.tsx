import React, { useState, useEffect } from "react";
import { createNavigationContainerRef, NavigationContainer, DarkTheme, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { RootStackParamList } from "./types";
import { useAuthStore } from "../store/authStore";
import { useUIStore } from "../store/uiStore";
import { View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Import onboarding screens
import SplashScreen from "../screens/Onboarding/SplashScreen";
import OnboardingScreen from "../screens/Onboarding/OnboardingScreen";

// Import navigators
import Auth_Navigator from "./AuthNavigator";
import Account_SetupNavigator from "./AccountSetupNavigator";
import Main_Navigator from "./MainNavigator";
import VerifyEmailScreen from "../screens/Auth/VerifyEmailScreen";
import AccountDeletionPendingScreen from "../screens/Auth/AccountDeletionPendingScreen";
import OnboardingSuccessScreen from "../screens/AccountSetup/OnboardingSuccessScreen";
import { getProfileCompletionBypass } from "../utils/profileCompletionBypass";

// Import modal screens
import EditPantryItemScreen from "../screens/Pantry/EditPantryItemScreen";
import AllergensScreen from "../screens/Profile/AllergensScreen";
import DislikedFoodsScreen from "../screens/Profile/DislikedFoodsScreen";
import DietaryChoicesScreen from "../screens/Profile/DietaryChoicesScreen";
import GroceryListScreen from "../screens/Grocery/GroceryListScreen";
import EditGroceryItemScreen from "../screens/Grocery/EditGroceryItemScreen";
import GenerateMealPlanScreen from "../screens/MealPlan/GenerateMealPlanScreen";
import CookingAssistantScreen from "../screens/AI/CookingAssistantScreen";
import InoAssistantScreen from "../screens/AI/InoAssistantScreen";
import SuggestionDetailScreen from "../screens/Pantry/SuggestionDetailScreen";
import SavedRecipesScreen from "../screens/Pantry/SavedRecipesScreen";
import { MediaViewerScreen } from "../components/MediaViewerModal";
import CookTutorialScreen from "../screens/Recipes/CookTutorialScreen";
import AddScreen from "../screens/Add/AddScreen";

const ONBOARDING_KEY = "@hain_has_seen_onboarding";
const Stack = createNativeStackNavigator<RootStackParamList>();
export const rootNavigationRef = createNavigationContainerRef<RootStackParamList>();

const HAINDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: "#0f0f0f",
    card: "#1c1c1e",
    text: "#f2f2f7",
    border: "#2c2c2e",
    primary: "#4d856d",
  },
};

const HAINLightTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: "#ffffff",
    card: "#ffffff",
    text: "#111827",
    border: "#e5e7eb",
    primary: "#194132",
  },
};

export const RootNavigator = () => {
  const { isAuthenticated, profileCompleted, user, showOnboardingSuccess } = useAuthStore();
  const isDarkMode = useUIStore((s) => s.isDarkMode);
  const [showSplash, setShowSplash] = useState(true);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState<boolean | null>(
    null,
  );
  const [hasTemporaryProfileCompletion, setHasTemporaryProfileCompletion] = useState<boolean | null>(null);

  useEffect(() => {
    checkOnboardingStatus();
  }, []);

  useEffect(() => {
    let active = true;

    const loadTemporaryProfileCompletion = async () => {
      if (!isAuthenticated || !user?.user_id || profileCompleted) {
        if (active) {
          setHasTemporaryProfileCompletion(false);
        }
        return;
      }

      const hasBypass = await getProfileCompletionBypass(user.user_id);
      if (active) {
        setHasTemporaryProfileCompletion(hasBypass);
      }
    };

    loadTemporaryProfileCompletion();

    return () => {
      active = false;
    };
  }, [isAuthenticated, profileCompleted, user?.user_id]);

  const checkOnboardingStatus = async () => {
    try {
      const value = await AsyncStorage.getItem(ONBOARDING_KEY);
      setHasSeenOnboarding(value === "true");
    } catch (error) {
      setHasSeenOnboarding(false);
      console.error(error);
    }
  };

  const completeOnboarding = async () => {
    try {
      await AsyncStorage.setItem(ONBOARDING_KEY, "true");
      setHasSeenOnboarding(true);
    } catch (error) {
      console.error("Error saving onboarding status:", error);
    }
  };

  // Show splash screen while loading
  if (
    showSplash ||
    hasSeenOnboarding === null ||
    (isAuthenticated && user?.is_verified && !profileCompleted && hasTemporaryProfileCompletion === null)
  ) {
    return (
      <View style={{ flex: 1 }}>
        <SplashScreen onFinish={() => setShowSplash(false)} />
      </View>
    );
  }

  return (
    <>
    <NavigationContainer ref={rootNavigationRef} theme={isDarkMode ? HAINDarkTheme : HAINLightTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
        }}
      >
        {!isAuthenticated ? (
          <>
            {!hasSeenOnboarding && (
              <Stack.Screen name="Onboarding">
                {(props) => (
                  <OnboardingScreen
                    {...props}
                    onComplete={completeOnboarding}
                  />
                )}
              </Stack.Screen>
            )}
            <Stack.Screen name="Auth" component={Auth_Navigator} />
          </>
        ) : user && !user.is_verified ? (
          <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} />
        ) : user?.deletion_requested_at ? (
          <Stack.Screen name="AccountDeletionPending" component={AccountDeletionPendingScreen} />
        ) : !(profileCompleted || hasTemporaryProfileCompletion) ? (
          <Stack.Screen
            name="AccountSetup"
            component={Account_SetupNavigator}
          />
        ) : showOnboardingSuccess ? (
          <Stack.Screen
            name="OnboardingSuccess"
            component={OnboardingSuccessScreen}
          />
        ) : (
          <>
            <Stack.Screen name="Main" component={Main_Navigator} />

            {/* Food preference shortcuts from the Meals filter. The same
                screens as Settings → Food Restrictions / Dietary Choices,
                opened here so Back returns to Meals, not the Profile tab. */}
            <Stack.Screen name="MealPrefAllergens" component={AllergensScreen} options={{ headerShown: false }} />
            <Stack.Screen name="MealPrefDislikedFoods" component={DislikedFoodsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="MealPrefDietaryChoices" component={DietaryChoicesScreen} options={{ headerShown: false }} />

            {/* Modal screens */}
            <Stack.Group screenOptions={{ presentation: "modal" }}>
              <Stack.Screen
                name="PantryItem"
                component={EditPantryItemScreen}
                options={{ title: "Edit Pantry Item", headerShown: true }}
              />
              <Stack.Screen
                name="GroceryList"
                component={GroceryListScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="GroceryItem"
                component={EditGroceryItemScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="GenerateMealPlan"
                component={GenerateMealPlanScreen}
                options={{ title: "Generate Meal Plan", headerShown: true }}
              />
              <Stack.Screen
                name="SuggestionDetail"
                component={SuggestionDetailScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="SavedRecipes"
                component={SavedRecipesScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="CookingAssistant"
                component={CookingAssistantScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="InoAssistant"
                component={InoAssistantScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="Add"
                component={AddScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen
                name="CookTutorial"
                component={CookTutorialScreen}
                options={{ headerShown: false }}
              />
              {/* Android full-screen photo/video viewer (see MediaViewerModal) */}
              <Stack.Screen
                name="MediaViewer"
                component={MediaViewerScreen}
                options={{ headerShown: false, animation: "fade" }}
              />
            </Stack.Group>
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
    </>
  );
};

export default RootNavigator;
