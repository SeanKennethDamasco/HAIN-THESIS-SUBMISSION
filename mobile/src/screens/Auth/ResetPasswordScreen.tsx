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
import Text from "../../components/Text";
import Image from "../../components/CachedImage";
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { AuthStackParamList } from "../../navigation/types";
import { authApi } from "../../api/authApi";
import { PASSWORD_POLICY, isValidPassword } from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";

type ResetPasswordRouteProp = RouteProp<AuthStackParamList, "ResetPassword">;

type PasswordRule = {
  label: string;
  test: (password: string) => boolean;
  hint?: (password: string) => boolean;
};

const PASSWORD_RULES: PasswordRule[] = [
  {
    label: `${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters`,
    test: (pw) => pw.length >= PASSWORD_POLICY.minLength && pw.length <= PASSWORD_POLICY.maxLength,
    hint: (pw) => pw.length > 0,
  },
  {
    label: "1 uppercase, 1 lowercase, 1 number",
    test: (pw) => /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw),
    hint: (pw) => /[A-Z]/.test(pw) || /[a-z]/.test(pw) || /\d/.test(pw),
  },
  {
    label: "1 special character, no spaces",
    test: (pw) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw) && !/\s/.test(pw),
    hint: (pw) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw) || /\s/.test(pw),
  },
];

export default function ResetPasswordScreen() {
  const navigation = useNavigation();
  const route = useRoute<ResetPasswordRouteProp>();
  const { email } = route.params;

  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const passwordTouched = newPassword.length > 0;
  const confirmTouched = confirmPassword.length > 0;
  const passwordsMatch = newPassword === confirmPassword && confirmTouched;
  const passwordStrengthColor = !passwordTouched
    ? "border-gray-200"
    : isValidPassword(newPassword)
      ? "border-green-500"
      : newPassword.length >= 6
        ? "border-amber-400"
        : "border-red-400";
  const confirmPasswordColor = !confirmTouched
    ? "border-gray-200"
    : passwordsMatch
      ? "border-green-500"
      : "border-red-400";

  const getRuleState = (rule: PasswordRule) => {
    if (!passwordTouched) {
      return {
        icon: <View className="w-[18px] h-[18px] rounded-full border-2 border-gray-300" />,
        textClassName: "text-gray-400",
      };
    }

    if (rule.test(newPassword)) {
      return {
        icon: <Ionicons name="checkmark-circle" size={18} color="#15803d" />,
        textClassName: "text-green-700 font-medium",
      };
    }

    if (rule.hint?.(newPassword)) {
      return {
        icon: <Ionicons name="alert-circle" size={18} color="#d97706" />,
        textClassName: "text-amber-700 font-medium",
      };
    }

    return {
      icon: <Ionicons name="close-circle" size={18} color="#dc2626" />,
      textClassName: "text-red-600 font-medium",
    };
  };

  const handleReset = async () => {
    if (!/^\d{6}$/.test(code)) {
      hainAlert("Invalid Code", "Enter the 6-digit reset code.");
      return;
    }
    if (!isValidPassword(newPassword)) {
      hainAlert("Invalid Password", "Your new password does not meet the required rules.");
      return;
    }
    if (!passwordsMatch) {
      hainAlert("Password Mismatch", "Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const response = await authApi.resetPassword(email, code, newPassword);
      hainAlert("Password Reset", response.message, [
        { text: "Back to Sign In", onPress: () => navigation.navigate("Login" as never) },
      ]);
    } catch (error: any) {
      hainAlert(
        "Reset Failed",
        error.response?.data?.error || "Failed to reset password.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-primary-800"
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
        <View className="pt-16 pb-8 px-6 items-center">
          <Image
            source={require("../../../assets/images/hain_logo_smile.png")}
            style={{ width: 168, height: 88, marginBottom: 12 }}
            resizeMode="contain"
          />
          <Text className="text-sm text-primary-100 italic">
            Create a new password
          </Text>
        </View>

        <View className="flex-1 bg-white rounded-t-[32px] pt-8 px-6">
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            className="flex-row items-center self-start mb-6"
          >
            <Ionicons name="arrow-back" size={20} color="#194132" />
            <Text className="text-[#194132] font-medium ml-2">Back</Text>
          </TouchableOpacity>

          <Text className="text-3xl font-bold text-gray-800 mb-2">Reset Password</Text>
          <Text className="text-sm text-gray-500 mb-8 leading-6">
            Enter the reset code sent to <Text className="font-semibold text-gray-700">{email}</Text> and choose a new password.
          </Text>

          <View className="mb-4">
            <Text className="text-sm font-semibold text-gray-800 mb-2">Reset Code</Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
              <Ionicons
                name="key-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800 tracking-[6px]"
                placeholder="000000"
                placeholderTextColor="#9ca3af"
                value={code}
                onChangeText={(text) => setCode(text.replace(/[^\d]/g, "").slice(0, 6))}
                keyboardType="number-pad"
                editable={!isLoading}
                maxLength={6}
              />
            </View>
          </View>

          <View className="mb-4">
            <Text className="text-sm font-semibold text-gray-800 mb-2">New Password</Text>
            <View className={`flex-row items-center bg-gray-50 rounded-xl border px-4 ${passwordStrengthColor}`}>
              <Ionicons
                name="lock-closed-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
                placeholder="Enter your new password"
                placeholderTextColor="#9ca3af"
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry={!showNewPassword}
                editable={!isLoading}
              />
              <TouchableOpacity onPress={() => setShowNewPassword((v) => !v)} className="p-1">
                <Ionicons
                  name={showNewPassword ? "eye-outline" : "eye-off-outline"}
                  size={20}
                  color="#9ca3af"
                />
              </TouchableOpacity>
            </View>
            <View className="mt-3 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-3">
              <Text className="text-xs font-semibold text-gray-500 mb-2">Password Requirements</Text>
              <View className="gap-2">
                {PASSWORD_RULES.map((rule) => {
                  const state = getRuleState(rule);
                  return (
                    <View key={rule.label} className="flex-row items-center gap-2">
                      {state.icon}
                      <Text className={`text-xs flex-1 ${state.textClassName}`}>{rule.label}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          </View>

          <View className="mb-6">
            <Text className="text-sm font-semibold text-gray-800 mb-2">Confirm New Password</Text>
            <View className={`flex-row items-center bg-gray-50 rounded-xl border px-4 ${confirmPasswordColor}`}>
              <Ionicons
                name="lock-closed-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
                placeholder="Confirm your new password"
                placeholderTextColor="#9ca3af"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry={!showConfirmPassword}
                editable={!isLoading}
              />
              <TouchableOpacity onPress={() => setShowConfirmPassword((v) => !v)} className="p-1">
                <Ionicons
                  name={showConfirmPassword ? "eye-outline" : "eye-off-outline"}
                  size={20}
                  color="#9ca3af"
                />
              </TouchableOpacity>
            </View>
            {confirmTouched && !passwordsMatch && (
              <Text className="text-xs text-red-500 mt-2">Passwords do not match.</Text>
            )}
            {passwordsMatch && (
              <Text className="text-xs text-green-600 mt-2">Passwords match.</Text>
            )}
          </View>

          <TouchableOpacity
            className={`bg-amber-500 rounded-xl py-4 items-center ${isLoading ? "opacity-60" : ""}`}
            onPress={handleReset}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-white text-base font-semibold">Reset Password</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
