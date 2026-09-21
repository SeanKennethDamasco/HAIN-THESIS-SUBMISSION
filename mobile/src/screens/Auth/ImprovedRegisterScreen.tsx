import React, { useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  Image,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { GoogleSignin, isErrorWithCode, statusCodes } from "@react-native-google-signin/google-signin";
import { useAuthStore } from "../../store/authStore";
import { getApiErrorMessage } from "../../api/errorMessage";
import {
  PASSWORD_POLICY,
  getPasswordValidationErrors,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
} from "../../utils/validation";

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
];

GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
});

const ImprovedRegisterScreen = () => {
  const navigation = useNavigation();
  const { register, loginWithGoogle, isLoading } = useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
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
      Alert.alert("Error", "Please fill in all fields");
      return;
    }

    if (!agreedToTerms) {
      Alert.alert(
        "Error",
        "Please agree to the Terms & Conditions and Privacy Policy",
      );
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert("Error", "Passwords do not match");
      return;
    }

    if (!isValidEmail(normalizedEmail)) {
      Alert.alert("Error", "Enter a valid email address");
      return;
    }

    if (!isValidPassword(password)) {
      Alert.alert(
        "Error",
        getPasswordValidationErrors(password)[0] ||
          "Password does not meet the required rules",
      );
      return;
    }

    try {
      await register({
        email: normalizedEmail,
        password,
      });
      navigation.navigate("VerifyEmail" as never);
    } catch (error: any) {
      Alert.alert(
        "Registration Failed",
        getApiErrorMessage(error, "Please try again"),
      );
    }
  };

  const handleGoogleSignUp = async () => {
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
        (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS);
      if (!cancelled) {
        Alert.alert(
          "Google Sign-Up Failed",
          getApiErrorMessage(error, "Couldn't sign up with Google. Please try again."),
        );
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleFacebookSignUp = () => {
    Alert.alert("Coming Soon", "Facebook sign-up will be available soon!");
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-primary-800"
    >
      {/* Green Header */}
      <View className=" pt-16 pb-5 items-center">
        <Image
          source={require("../../../assets/images/hain_logov2.png")}
          className="w-20 h-20 rounded-2xl"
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
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        className="rounded-t-[32px]"
      >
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
                  onChangeText={setPassword}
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
                  onChangeText={setConfirmPassword}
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
            <TouchableOpacity
              className="flex-row items-center mb-4 mt-2"
              onPress={() => setAgreedToTerms(!agreedToTerms)}
              activeOpacity={0.7}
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
              <Text className="text-sm font-montserrat text-gray-600 flex-1 flex-wrap">
                I agree with{" "}
                <Text className="text-secondary-500 font-montserrat-semibold">
                  Terms & Conditions
                </Text>{" "}
                and{" "}
                <Text className="text-secondary-500 font-montserrat-semibold">
                  Privacy Policy
                </Text>
                .
              </Text>
            </TouchableOpacity>

            {/* Sign Up Button */}
            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 items-center mt-2 mb-6 ${
                !canSubmit ? "opacity-60" : ""
              }`}
              onPress={handleRegister}
              disabled={!canSubmit}
            >
              <Text className="text-white text-base font-montserrat-semibold">
                {isLoading ? "Creating account..." : "Sign Up"}
              </Text>
            </TouchableOpacity>

            {/* Divider */}
            <View className="flex-row items-center mb-6">
              <View className="flex-1 h-px bg-gray-200" />
              <Text className="px-4 text-sm font-montserrat text-gray-400">
                Or sign in with
              </Text>
              <View className="flex-1 h-px bg-gray-200" />
            </View>

            {/* Social Sign Up Buttons */}
            <View className="flex-row justify-center gap-4 mb-6">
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

              <TouchableOpacity
                onPress={() => navigation.navigate("OnBoarding" as never)}
              >
                <Text className="text-sm ms-2 text-secondary-500 font-semibold">
                  TEST
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default ImprovedRegisterScreen;
