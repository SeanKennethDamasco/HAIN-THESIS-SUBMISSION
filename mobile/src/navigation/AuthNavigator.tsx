import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { AuthStackParamList } from "./types";

// Import screens
import ImprovedLoginScreen from "../screens/Auth/ImprovedLoginScreen";
import ImprovedRegisterScreen from "../screens/Auth/ImprovedRegisterScreen";
import ForgotPasswordScreen from "../screens/Auth/ForgotPasswordScreen";
import ResetPasswordScreen from "../screens/Auth/ResetPasswordScreen";
import VerifyEmailScreen from "../screens/Auth/VerifyEmailScreen";
import OnboardingSuccessScreen from "../screens/AccountSetup/AccountSetupScreen";
import {
  TermsOfServiceScreen,
  PrivacyPolicyScreen,
} from "../screens/Profile/TermsAndPrivacyScreen";

const Stack = createNativeStackNavigator<AuthStackParamList>();

export const AuthNavigator = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen name="Login" component={ImprovedLoginScreen} />
      <Stack.Screen name="Register" component={ImprovedRegisterScreen} />
      <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
      <Stack.Screen name="OnBoarding" component={OnboardingSuccessScreen} />
      <Stack.Screen
        name="TermsOfServiceScreen"
        component={TermsOfServiceScreen}
        options={{ headerShown: false, presentation: "modal" }}
      />
      <Stack.Screen
        name="PrivacyPolicyScreen"
        component={PrivacyPolicyScreen}
        options={{ headerShown: false, presentation: "modal" }}
      />
    </Stack.Navigator>
  );
};

export default AuthNavigator;
