import React, { useState } from "react";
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
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { authApi } from "../../api/authApi";
import { googleSignin } from "../../utils/googleSignin";
import { getApiErrorMessage, getGoogleSignInErrorMessage } from "../../api/errorMessage";
import {
  PASSWORD_POLICY,
  containsEmoji,
  getPasswordValidationErrors,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  stripEmoji,
} from "../../utils/validation";
import {
  AGE_LIMIT_MESSAGE,
  formatBirthdate,
  isOldEnough,
  toISODate,
} from "../../utils/age";
import { hainAlert } from "../../components/hainAlert";
import AuthLoadingOverlay from "../../components/AuthLoadingOverlay";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
interface PasswordRule {
  label: string;
  test: (password: string) => boolean;
  hint?: (password: string) => boolean;
}

const PASSWORD_RULES: PasswordRule[] = [
  {
    label: `${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters`,
    test: (pw) =>
      pw.length >= PASSWORD_POLICY.minLength &&
      pw.length <= PASSWORD_POLICY.maxLength,
    hint: (pw) => pw.length > 0,
  },
  {
    label: "1 uppercase, 1 lowercase, 1 number",
    test: (pw) => /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw),
    hint: (pw) => /[A-Z]/.test(pw) || /[a-z]/.test(pw) || /\d/.test(pw),
  },
  {
    label: "1 special character, no spaces",
    test: (pw) =>
      /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw) && !/\s/.test(pw),
    hint: (pw) =>
      /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw) || /\s/.test(pw),
  },
  {
    label: "No emojis",
    test: (pw) => !containsEmoji(pw),
    hint: (pw) => pw.length > 0,
  },
];

const ImprovedRegisterScreen = () => {
  const navigation = useNavigation();
  const { register, loginWithGoogle, isLoading } = useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [birthdate, setBirthdate] = useState<Date | null>(null);
  const [showBirthdatePicker, setShowBirthdatePicker] = useState(false);
  // Flag under-18 right away, before the rest of the form is filled in.
  const isUnderAge = !!birthdate && !isOldEnough(birthdate);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  // True only while the sign-up request runs (shows the loading card).
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [isVerifyingGoogleAccount, setIsVerifyingGoogleAccount] = useState(false);
  const passwordTouched = password.length > 0;
  const confirmTouched = confirmPassword.length > 0;
  const passwordsMatch = password === confirmPassword && confirmTouched;
  const passwordRulesPassed = PASSWORD_RULES.every((rule) =>
    rule.test(password),
  );
  const passwordStrengthColor = !passwordTouched
    ? "border-gray-200"
    : isValidPassword(password)
      ? "border-green-500"
      : password.length >= 6
        ? "border-amber-400"
        : "border-red-400";
  const confirmPasswordColor = !confirmTouched
    ? "border-gray-200"
    : passwordsMatch
      ? "border-green-500"
      : "border-red-400";
  const canSubmit =
    !isLoading &&
    agreedToTerms &&
    !!email.trim() &&
    !!birthdate &&
    !isUnderAge &&
    !!password &&
    !!confirmPassword &&
    passwordRulesPassed &&
    isValidPassword(password) &&
    passwordsMatch;

  const getRuleState = (rule: PasswordRule) => {
    if (!passwordTouched) {
      return {
        icon: (
          <View className="w-[18px] h-[18px] rounded-full border-2 border-gray-300" />
        ),
        textClassName: "text-gray-400",
        bgClassName: "bg-gray-50 border-gray-200",
      };
    }

    if (rule.test(password)) {
      return {
        icon: <Ionicons name="checkmark-circle" size={18} color="#15803d" />,
        textClassName: "text-green-700 font-medium",
        bgClassName: "bg-green-50 border-green-200",
      };
    }

    if (rule.hint?.(password)) {
      return {
        icon: <Ionicons name="alert-circle" size={18} color="#d97706" />,
        textClassName: "text-amber-700 font-medium",
        bgClassName: "bg-amber-50 border-amber-200",
      };
    }

    return {
      icon: <Ionicons name="close-circle" size={18} color="#dc2626" />,
      textClassName: "text-red-600 font-medium",
      bgClassName: "bg-red-50 border-red-200",
    };
  };

  const handleRegister = async () => {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password || !confirmPassword) {
      hainAlert("Error", "Please fill in all fields");
      return;
    }

    if (!birthdate) {
      hainAlert("Error", "Please enter your birthdate");
      return;
    }

    if (isUnderAge) {
      hainAlert("Age Requirement", AGE_LIMIT_MESSAGE);
      return;
    }

    if (!agreedToTerms) {
      hainAlert(
        "Error",
        "Please agree to the Terms & Conditions and Privacy Policy",
      );
      return;
    }

    if (password !== confirmPassword) {
      hainAlert("Error", "Passwords do not match");
      return;
    }

    if (!isValidEmail(normalizedEmail)) {
      hainAlert("Error", "Enter a valid email address");
      return;
    }

    if (!isValidPassword(password)) {
      hainAlert(
        "Error",
        getPasswordValidationErrors(password)[0] ||
          "Password does not meet the required rules",
      );
      return;
    }

    setIsSigningUp(true);
    try {
      await register({
        email: normalizedEmail,
        password,
        dateOfBirth: toISODate(birthdate),
      });
      setIsSigningUp(false);
      navigation.navigate("VerifyEmail" as never);
    } catch (error: any) {
      setIsSigningUp(false);
      hainAlert(
        "Registration Failed",
        getApiErrorMessage(error, "Please try again"),
      );
    }
  };

  const handleGoogleSignUp = async () => {
    if (!googleSignin) return;
    const { GoogleSignin, isErrorWithCode, statusCodes } = googleSignin;
    setIsGoogleLoading(true);
    try {
      await GoogleSignin.hasPlayServices();
      const { data } = await GoogleSignin.signIn();
      if (!data?.idToken) {
        throw new Error("Google did not return an ID token.");
      }

      // Check first, without creating a session either way, so an
      // "already registered" account never has to be logged into and then
      // immediately back out of — the user just stays on this screen.
      setIsGoogleLoading(false);
      setIsVerifyingGoogleAccount(true);
      const { exists } = await authApi.checkGoogleAccount(data.idToken);
      setIsVerifyingGoogleAccount(false);

      if (exists) {
        hainAlert(
          "Account Already Exists",
          "An account with this Google account already exists. Please sign in instead.",
        );
        return;
      }

      setIsGoogleLoading(true);
      await loginWithGoogle(data.idToken);
      // New account — RootNavigator will route straight to profile
      // completion since profile_completed is false for a fresh signup.
    } catch (error: any) {
      const cancelled =
        isErrorWithCode(error) &&
        (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS);
      if (!cancelled) {
        console.log("[GoogleSignIn] error:", error?.code, error?.message, error);
        hainAlert(
          "Google Sign-Up Failed",
          getGoogleSignInErrorMessage(error, "Couldn't sign up with Google. Please try again."),
        );
      }
    } finally {
      setIsGoogleLoading(false);
      setIsVerifyingGoogleAccount(false);
    }
  };

  const handleFacebookSignUp = () => {
    hainAlert("Coming Soon", "Facebook sign-up will be available soon!");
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
        className="rounded-t-[32px]"
      >
        {/* Green Header — lives inside the ScrollView (matching Sign In and
            Forgot Password) so it scrolls away with the form instead of
            staying pinned at a fixed height while the keyboard resizes the
            container underneath it, which caused the layout to jump. */}
        <View className=" pt-16 pb-5 items-center">
          <Image
            source={require("../../../assets/images/hain_logo_smile.png")}
            style={{ width: 168, height: 88, marginBottom: 12 }}
            resizeMode="contain"
          />
          <Text className=" text-white font-montserrat-bold-italic">
            Time to create something{" "}
            <Text className="  text-[#CB6A36]">delicious</Text>!
          </Text>
          <Image
            source={require("../../../assets/images/hainBanner6.png")}
            className=" w-56"
            resizeMode="contain"
          />
        </View>
        {/* White Card Container */}
        <View className="flex-1 bg-white rounded-t-[32px] pt-8 px-6">
          <View className="flex-1 w-full max-w-[480px] self-center">
            <Text className="text-3xl font-montserrat-bold text-gray-800 mb-2">
              Create Account
            </Text>
            <Text className="text-sm font-montserrat-medium text-gray-500 mb-6">
              Fill your information or register with your social account
            </Text>

            {/* Email Input */}
            <View className="mb-4">
              <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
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
                  className="flex-1 h-14 font-montserrat-medium text-base text-gray-800"
                  placeholder="Enter your email"
                  placeholderTextColor="#9ca3af"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  editable={!isLoading}
                />
              </View>
            </View>

            {/* Birthdate Input — HAIN is 18+ only */}
            <View className="mb-4">
              <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
                Birthdate
              </Text>
              <TouchableOpacity
                className={`flex-row items-center bg-gray-50 rounded-xl border px-4 h-14 ${
                  isUnderAge ? "border-red-400" : birthdate ? "border-green-500" : "border-gray-200"
                }`}
                onPress={() => setShowBirthdatePicker(true)}
                disabled={isLoading}
                activeOpacity={0.7}
              >
                <Ionicons
                  name="calendar-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <Text
                  className={`flex-1 font-montserrat-medium text-base ${
                    birthdate ? "text-gray-800" : "text-gray-400"
                  }`}
                >
                  {birthdate ? formatBirthdate(birthdate) : "MM/DD/YYYY"}
                </Text>
              </TouchableOpacity>
              {isUnderAge && (
                <View className="flex-row items-start mt-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
                  <Ionicons name="alert-circle" size={18} color="#dc2626" style={{ marginRight: 8, marginTop: 1 }} />
                  <Text className="flex-1 text-sm font-montserrat-medium text-red-600">
                    {AGE_LIMIT_MESSAGE} We can't proceed with creating your account.
                  </Text>
                </View>
              )}
              {showBirthdatePicker && Platform.OS === "android" && (
                <DateTimePicker
                  value={birthdate || new Date(2000, 0, 1)}
                  mode="date"
                  display="default"
                  maximumDate={new Date()}
                  onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                    setShowBirthdatePicker(false);
                    if (selectedDate) setBirthdate(selectedDate);
                  }}
                />
              )}
              {showBirthdatePicker && Platform.OS === "ios" && (
                <SheetModal transparent animationType="slide" onRequestClose={() => setShowBirthdatePicker(false)}>
                  <TouchableOpacity
                    className="flex-1 bg-black/65"
                    activeOpacity={1}
                    onPress={() => setShowBirthdatePicker(false)}
                  />
                  <SheetSlide className="bg-white items-center" style={{ paddingBottom: 40 }}>
                    <View className="flex-row justify-end w-full px-4 pt-3 pb-1 border-b border-gray-200">
                      <TouchableOpacity
                        onPress={() => {
                          if (!birthdate) setBirthdate(new Date(2000, 0, 1));
                          setShowBirthdatePicker(false);
                        }}
                        className="py-2 px-4"
                      >
                        <Text className="text-amber-500 text-base font-semibold">Done</Text>
                      </TouchableOpacity>
                    </View>
                    <DateTimePicker
                      value={birthdate || new Date(2000, 0, 1)}
                      mode="date"
                      display="spinner"
                      maximumDate={new Date()}
                      style={{ height: 200, alignSelf: "center", width: "100%" }}
                      textColor="#000000"
                      themeVariant="light"
                      onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                        if (selectedDate) setBirthdate(selectedDate);
                      }}
                    />
                  </SheetSlide>
                </SheetModal>
              )}
            </View>

            {/* Password Input */}
            <View className="mb-4">
              <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
                Password
              </Text>
              <View
                className={`flex-row items-center bg-gray-50 rounded-xl border px-4 ${passwordStrengthColor}`}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 h-14 font-montserrat-medium text-base text-gray-800"
                  placeholder="Enter your password"
                  placeholderTextColor="#9ca3af"
                  value={password}
                  onChangeText={(text) => setPassword(stripEmoji(text))}
                  secureTextEntry={!showPassword}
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
              <View className="mt-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
                <Text className="text-xs font-montserrat-semibold text-gray-500 mb-2">
                  Password Requirements
                </Text>
                <View className="gap-2">
                  {PASSWORD_RULES.map((rule) => {
                    const state = getRuleState(rule);
                    return (
                      <View
                        key={rule.label}
                        className="flex-row items-center gap-2"
                      >
                        {state.icon}
                        <Text
                          className={`text-xs font-montserrat-medium flex-1 ${state.textClassName}`}
                        >
                          {rule.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* Confirm Password Input */}
            <View className="mb-4">
              <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
                Confirm Password
              </Text>
              <View
                className={`flex-row items-center bg-gray-50 rounded-xl border px-4 ${confirmPasswordColor}`}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 h-14 text-base font-montserrat-medium text-gray-800"
                  placeholder="Confirm your password"
                  placeholderTextColor="#9ca3af"
                  value={confirmPassword}
                  onChangeText={(text) => setConfirmPassword(stripEmoji(text))}
                  secureTextEntry={!showConfirmPassword}
                  editable={!isLoading}
                />
                <TouchableOpacity
                  onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="p-1"
                >
                  <Ionicons
                    name={
                      showConfirmPassword ? "eye-outline" : "eye-off-outline"
                    }
                    size={20}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
              {confirmTouched && !passwordsMatch && (
                <Text className="text-xs text-red-500 mt-2">
                  Passwords do not match.
                </Text>
              )}
              {passwordsMatch && (
                <Text className="text-xs text-green-600 mt-2">
                  Passwords match.
                </Text>
              )}
            </View>

            {/* Terms & Conditions Checkbox */}
            <View className="flex-row items-start mb-4 mt-2">
              <TouchableOpacity
                onPress={() => setAgreedToTerms(!agreedToTerms)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <View
                  className={`w-6 h-6 rounded-md border-2 mr-3 items-center justify-center ${
                    agreedToTerms
                      ? "bg-[#04331d] border-#04331d]"
                      : "border-gray-300 bg-white"
                  }`}
                >
                  {agreedToTerms && (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                </View>
              </TouchableOpacity>
              <Text
                className="text-sm font-montserrat text-gray-600 flex-1 flex-wrap"
                onPress={() => setAgreedToTerms(!agreedToTerms)}
              >
                I agree with{" "}
                <Text
                  className="text-secondary-500 font-montserrat-semibold"
                  onPress={() => navigation.navigate("TermsOfServiceScreen" as never)}
                >
                  Terms & Conditions
                </Text>{" "}
                and{" "}
                <Text
                  className="text-secondary-500 font-montserrat-semibold"
                  onPress={() => navigation.navigate("PrivacyPolicyScreen" as never)}
                >
                  Privacy Policy
                </Text>
                .
              </Text>
            </View>

            {/* Sign Up Button */}
            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 items-center mt-2 mb-6 ${
                !canSubmit ? "opacity-60" : ""
              }`}
              onPress={handleRegister}
              disabled={!canSubmit}
            >
              {isSigningUp ? (
                <View className="flex-row items-center">
                  <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />
                  <Text className="text-white text-base font-montserrat-semibold">Creating account…</Text>
                </View>
              ) : (
                <Text className="text-white text-base font-montserrat-semibold">Sign Up</Text>
              )}
            </TouchableOpacity>

            {/* Divider */}
            <View className="flex-row items-center mb-6">
              <View className="flex-1 h-px bg-gray-200" />
              <Text className="px-4 text-sm font-montserrat text-gray-400">
                Or sign up with
              </Text>
              <View className="flex-1 h-px bg-gray-200" />
            </View>

            {/* Social Sign Up Buttons */}
            <View className="flex-row justify-center gap-4 mb-6">
              {googleSignin && (
                <TouchableOpacity
                  className="w-14 h-14 rounded-full bg-gray-100 border border-gray-200 justify-center items-center shadow-sm"
                  onPress={handleGoogleSignUp}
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
                onPress={handleFacebookSignUp}
              >
                <Ionicons name="logo-facebook" size={24} color="#4267B2" />
              </TouchableOpacity>
            </View>

            {/* Sign In Link */}
            <View className="flex-row justify-center pb-8">
              <Text className="text-sm font-montserrat text-gray-800">
                Already have an account?{" "}
              </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate("Login" as never)}
              >
                <Text className="text-sm text-secondary-500 font-montserrat-semibold">
                  Sign in
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>

    <AuthLoadingOverlay visible={isSigningUp} title="Creating your account…" />
    {/* While checking whether this Google account already has a HAIN
        account, before deciding whether to sign them up. */}
    <AuthLoadingOverlay visible={isVerifyingGoogleAccount} title="Verifying your Google account…" />
    </View>
  );
};

export default ImprovedRegisterScreen;
