import React, { useEffect, useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  Platform,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import {
  useFonts,
  Montserrat_400Regular,
  Montserrat_600SemiBold,
  Montserrat_700Bold,
  Montserrat_400Regular_Italic,
  Montserrat_700Bold_Italic,
} from "@expo-google-fonts/montserrat";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { isValidEmail, normalizeEmail } from "../../utils/validation";
import { googleSignin } from "../../utils/googleSignin";
import { getApiErrorMessage, getGoogleSignInErrorMessage } from "../../api/errorMessage";
import { isNetworkError } from "../../api/client";
import { hainAlert } from "../../components/hainAlert";
import AuthLoadingOverlay from "../../components/AuthLoadingOverlay";
import { getLoginPreference, saveLoginPreference } from "../../api/tokenStorage";

const ImprovedLoginScreen = () => {
  const navigation = useNavigation();
  const { login, loginWithGoogle, isLoading, clearAccountReactivated } =
    useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Off by default. The last choice is restored on the next visit; when it
  // was on, the email is filled in too. Unchecked sessions are never saved
  // to disk, so the next app launch asks for a login again.
  const [rememberMe, setRememberMe] = useState(false);
  useEffect(() => {
    let active = true;
    getLoginPreference().then((pref) => {
      if (!active) return;
      setRememberMe(pref.rememberMe);
      if (pref.email) setEmail((current) => current || pref.email);
    });
    return () => {
      active = false;
    };
  }, []);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  // True only while the email sign-in request runs (shows the loading card).
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [fontsLoaded] = useFonts({
    Montserrat_400Regular,
    Montserrat_600SemiBold,
    Montserrat_700Bold,
    Montserrat_700Bold_Italic,
    Montserrat_400Regular_Italic,
  });

  if (!fontsLoaded) return null;

  const handleLogin = async () => {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
      hainAlert("Error", "Please fill in all fields");
      return;
    }

    if (!isValidEmail(normalizedEmail)) {
      hainAlert("Error", "Enter a valid email address");
      return;
    }

    setIsSigningIn(true);
    try {
      await login({ email: normalizedEmail, password, rememberMe });
      await saveLoginPreference(rememberMe, normalizedEmail);
      if (useAuthStore.getState().accountReactivated) {
        clearAccountReactivated();
        hainAlert(
          "Welcome back!",
          "You logged in before your scheduled account deletion, so your account has been reactivated and your data is safe.",
        );
      }
    } catch (error: any) {
      if (isNetworkError(error)) {
        // Weak/no connection — not a credentials problem, so don't say so.
        hainAlert(
          "Connection Problem",
          `${getApiErrorMessage(error, "Can't connect right now.")}\n\nYour email and password were not rejected.`,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Retry Logging In", onPress: () => handleLogin() },
          ],
        );
        return;
      }
      const errorMessage = getApiErrorMessage(error, "Invalid credentials");
      
      // Handle account restriction errors with specific messages
      if (error?.response?.status === 403) {
        if (errorMessage.includes("banned")) {
          const reason = error?.response?.data?.reason;
          const bannedAt = error?.response?.data?.bannedAt;
          hainAlert(
            "Account Banned",
            `Your account has been banned.${reason ? `\n\nReason: ${reason}` : ''}${bannedAt ? `\n\nBanned at: ${new Date(bannedAt).toLocaleString()}` : ''}\n\nPlease contact support if you believe this is a mistake.`,
            [{ text: "Contact Support", style: "default" }],
          );
          return;
        }
        if (errorMessage.includes("suspended")) {
          const reason = error?.response?.data?.reason;
          const suspendedAt = error?.response?.data?.suspendedAt;
          hainAlert(
            "Account Suspended",
            `Your account has been temporarily suspended.${reason ? `\n\nReason: ${reason}` : ''}${suspendedAt ? `\n\nSuspended at: ${new Date(suspendedAt).toLocaleString()}` : ''}\n\nPlease contact support for more information.`,
            [{ text: "Contact Support", style: "default" }],
          );
          return;
        }
        if (errorMessage.includes("deactivated")) {
          hainAlert(
            "Account Deactivated",
            "Your account has been deactivated. Please contact support if you believe this is a mistake.",
            [{ text: "Contact Support", style: "default" }],
          );
          return;
        }
      }

      hainAlert(
        "Login Failed",
        errorMessage,
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!googleSignin) return;
    const { GoogleSignin, isErrorWithCode, statusCodes } = googleSignin;
    setIsGoogleLoading(true);
    try {
      await GoogleSignin.hasPlayServices();
      const { data } = await GoogleSignin.signIn();
      if (!data?.idToken) {
        throw new Error("Google did not return an ID token.");
      }
      await loginWithGoogle(data.idToken);
    } catch (error: any) {
      const cancelled =
        isErrorWithCode(error) &&
        (error.code === statusCodes.SIGN_IN_CANCELLED ||
          error.code === statusCodes.IN_PROGRESS);
      if (!cancelled) {
        console.log("[GoogleSignIn] error:", error?.code, error?.message, error);
        
        // Handle account restriction errors
        const errorMessage = error?.response?.data?.error;
        const status = error?.response?.status;
        
        if (status === 403 && errorMessage) {
          if (errorMessage.includes("banned")) {
            const reason = error?.response?.data?.reason;
            const bannedAt = error?.response?.data?.bannedAt;
            hainAlert(
              "Account Banned",
              `Your account has been banned.${reason ? `\n\nReason: ${reason}` : ''}${bannedAt ? `\n\nBanned at: ${new Date(bannedAt).toLocaleString()}` : ''}\n\nPlease contact support if you believe this is a mistake.`,
              [{ text: "Contact Support", style: "default" }],
            );
            return;
          }
          if (errorMessage.includes("suspended")) {
            const reason = error?.response?.data?.reason;
            const suspendedAt = error?.response?.data?.suspendedAt;
            hainAlert(
              "Account Suspended",
              `Your account has been temporarily suspended.${reason ? `\n\nReason: ${reason}` : ''}${suspendedAt ? `\n\nSuspended at: ${new Date(suspendedAt).toLocaleString()}` : ''}\n\nPlease contact support for more information.`,
              [{ text: "Contact Support", style: "default" }],
            );
            return;
          }
          if (errorMessage.includes("deactivated")) {
            hainAlert(
              "Account Deactivated",
              "Your account has been deactivated. Please contact support if you believe this is a mistake.",
              [{ text: "Contact Support", style: "default" }],
            );
            return;
          }
        }
        
        hainAlert(
          "Google Sign-In Failed",
          getGoogleSignInErrorMessage(
            error,
            "Couldn't sign in with Google. Please try again.",
          ),
        );
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFacebookSignIn = () => {
    hainAlert("Coming Soon", "Facebook sign-in will be available soon!");
  };

  return (
    <View className="flex-1 bg-primary-800">
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-primary-800"
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Green Header */}
        <View className=" pt-20 pb-5 items-center">
          <Image
            source={require("../../../assets/images/hain_logo_smile.png")}
            style={{ width: 168, height: 88, marginBottom: 12 }}
            resizeMode="contain"
          />
          <Text className=" text-white font-montserrat-bold-italic">
            Less preparation time, more family time!
          </Text>
          <Image
            source={require("../../../assets/images/hainBanner6.png")}
            className=" w-56"
            resizeMode="contain"
          />
        </View>

        {/* White Card Container */}
        <View className="flex-1 bg-white rounded-t-[32px] pt-7 px-6">
          <View className="flex-1 w-full max-w-[480px] self-center">
            <Text className="text-3xl font-montserrat-bold  text-gray-800 mb-2">
              Sign In
            </Text>
            <Text className="text-lg font-montserrat text-gray-500 mb-8">
              Hi welcome back you&apos;ve been missed!
            </Text>

            {/* Email Input */}
            <View className="mb-5">
              <Text className="text-lg font-montserrat-semibold text-gray-800 mb-2">
                Email
              </Text>
              <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
                <Ionicons
                  name="mail-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 font-montserrat h-14 text-base text-gray-800"
                  placeholder="Enter your email"
                  placeholderTextColor="#9ca3af"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType="username"
                  editable={!isLoading}
                />
              </View>
            </View>

            {/* Password Input */}
            <View className="mb-5">
              <Text className="text-lg font-montserrat-semibold text-gray-800 mb-2">
                Password
              </Text>
              <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
                <Ionicons
                  name="lock-closed-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 font-montserrat h-14 text-base text-gray-800"
                  placeholder="Enter your password"
                  placeholderTextColor="#9ca3af"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoComplete="current-password"
                  textContentType="password"
                  editable={!isLoading}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  className="p-1"
                >
                  <Ionicons
                    name={showPassword ? "eye-outline" : "eye-off-outline"}
                    size={20}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Remember Me & Forgot Password */}
            <View className="flex-row justify-between items-center mb-6">
              <TouchableOpacity
                className="flex-row items-center"
                onPress={() => setRememberMe(!rememberMe)}
              >
                <View
                  className={`w-5 h-5 rounded border-2 mr-2 justify-center items-center ${
                    rememberMe
                      ? "bg-secondary-500 border-secondary-500"
                      : "border-gray-300"
                  }`}
                >
                  {rememberMe && (
                    <Ionicons name="checkmark" size={14} color="#fff" />
                  )}
                </View>
                <Text className="text-sm font-montserrat text-gray-500">
                  Remember my email
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => navigation.navigate("ForgotPassword" as never)}
              >
                <Text className="text-sm font-montserrat-medium text-secondary-500 font-medium">
                  Forgot password?
                </Text>
              </TouchableOpacity>
            </View>

            {/* Sign In Button */}
            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 items-center mb-6 ${
                isLoading ? "opacity-60" : ""
              }`}
              onPress={handleLogin}
              disabled={isLoading}
            >
              {isSigningIn ? (
                <View className="flex-row items-center">
                  <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />
                  <Text className="text-white font-montserrat-medium text-base font-semibold">
                    Signing in…
                  </Text>
                </View>
              ) : (
                <Text className="text-white font-montserrat-medium text-base font-semibold">
                  Sign in
                </Text>
              )}
            </TouchableOpacity>

            {/* Divider */}
            <View className="flex-row items-center mb-6">
              <View className="flex-1 h-px bg-gray-200" />
              <Text className="px-4 font-montserrat-medium text-sm text-gray-400">
                Or sign in with
              </Text>
              <View className="flex-1 h-px bg-gray-200" />
            </View>

            {/* Social Login Buttons */}
            <View className="flex-row justify-center gap-4 mb-6">
              {googleSignin && (
                <TouchableOpacity
                  className="w-14 h-14 rounded-full bg-gray-100 border border-gray-200 justify-center items-center shadow-sm"
                  onPress={handleGoogleSignIn}
                  disabled={isGoogleLoading}
                >
                  {isGoogleLoading ? (
                    <ActivityIndicator size="small" color="#DB4437" />
                  ) : (
                    <Ionicons name="logo-google" size={24} color="#DB4437" />
                  )}
                </TouchableOpacity>
              )}

              <TouchableOpacity
                className="w-14 h-14 rounded-full bg-white border border-gray-200 justify-center items-center shadow-sm"
                onPress={handleFacebookSignIn}
              >
                <Ionicons name="logo-facebook" size={24} color="#4267B2" />
              </TouchableOpacity>
            </View>

            {/* Sign Up Link */}
            <View className="flex-row justify-center pb-8">
              <Text className="text-sm text-gray-800 font-montserrat-medium">
                Don&apos;t have an account?{" "}
              </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate("Register" as never)}
              >
                <Text className="text-sm font-montserrat-medium text-secondary-500 font-semibold">
                  Sign up
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    <AuthLoadingOverlay visible={isSigningIn} title="Signing you in…" />
    </View>
  );
};

export default ImprovedLoginScreen;
