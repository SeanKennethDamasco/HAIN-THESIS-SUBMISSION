import React, { useState, useEffect } from "react";
import { createNavigationContainerRef, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { RootStackParamList } from "./types";
import { useAuthStore } from "../store/authStore";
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
import OnboardingSuccessScreen from "../screens/AccountSetup/OnboardingSuccessScreen";
import { getProfileCompletionBypass } from "../utils/profileCompletionBypass";

// Import modal screens
import EditPantryItemScreen from "../screens/Pantry/EditPantryItemScreen";
import GroceryListScreen from "../screens/Grocery/GroceryListScreen";
import EditGroceryItemScreen from "../screens/Grocery/EditGroceryItemScreen";
import GenerateMealPlanScreen from "../screens/MealPlan/GenerateMealPlanScreen";
import CookingAssistantScreen from "../screens/AI/CookingAssistantScreen";
import InoAssistantScreen from "../screens/AI/InoAssistantScreen";
import SuggestionDetailScreen from "../screens/Pantry/SuggestionDetailScreen";
import CookTutorialScreen from "../screens/Recipes/CookTutorialScreen";

const ONBOARDING_KEY = "@hain_has_seen_onboarding";
const Stack = createNativeStackNavigator<RootStackParamList>();
export const rootNavigationRef = createNavigationContainerRef<RootStackParamList>();

export const RootNavigator = () => {
  const { isAuthenticated, profileCompleted, user, showOnboardingSuccess } = useAuthStore();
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
    <NavigationContainer ref={rootNavigationRef}>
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
                options={{ title: "Grocery List", headerShown: true }}
              />
              <Stack.Screen
                name="GroceryItem"
                component={EditGroceryItemScreen}
                options={{ title: "Edit Grocery Item", headerShown: true }}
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
                name="CookTutorial"
                component={CookTutorialScreen}
                options={{ headerShown: false }}
              />
            </Stack.Group>
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default RootNavigator;
