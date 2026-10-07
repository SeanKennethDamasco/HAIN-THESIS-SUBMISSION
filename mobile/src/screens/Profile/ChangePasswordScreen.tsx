import React, { useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  ScrollView,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { authApi } from "../../api/authApi";
import { isValidPassword } from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";

interface Rule {
  label: string;
  test: (pw: string) => boolean;
}

const RULES: Rule[] = [
  {
    label: "8-64 characters",
    test: (pw) => pw.length >= 8 && pw.length <= 64,
  },
  {
    label: "1 uppercase, 1 lowercase, 1 number",
    test: (pw) => /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw),
  },
  {
    label: "1 special character, no spaces",
    test: (pw) => /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw) && !/\s/.test(pw),
  },
];

export default function ChangePasswordScreen() {
  const navigation = useNavigation();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const allRulesPassed = RULES.every((r) => r.test(newPassword)) && isValidPassword(newPassword);
  const passwordsMatch = newPassword === confirmPassword && confirmPassword.length > 0;
  const canSubmit =
    currentPassword.length > 0 && allRulesPassed && passwordsMatch && !isLoading;

  const handleSubmit = async () => {
    if (!canSubmit) return;

    setIsLoading(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);
      hainAlert("Success", "Your password has been changed successfully.", [
        { text: "OK", onPress: () => navigation.goBack() },
      ]);
    } catch (error: any) {
      hainAlert(
        "Error",
        error.response?.data?.error || "Failed to change password. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Change Password
        </Text>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 40, paddingTop: 16 }}
        >
          <View className="px-5 pt-4 flex-1">
            {/* Current Password */}
            <View className="mb-5">
              <Text className="text-base font-semibold text-gray-700 mb-2">
                Current Password
              </Text>
              <View className="flex-row items-center bg-white rounded-xl border border-gray-200 px-4 h-14">
                <TextInput
                  className="flex-1 text-base text-gray-800"
                  placeholder="Enter current password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry={!showCurrent}
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  editable={!isLoading}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowCurrent((v) => !v)} className="p-1">
                  <Ionicons
                    name={showCurrent ? "eye-outline" : "eye-off-outline"}
                    size={22}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* New Password */}
            <View className="mb-5">
              <Text className="text-base font-semibold text-gray-700 mb-2">
                Password
              </Text>
              <View className="flex-row items-center bg-white rounded-xl border border-gray-200 px-4 h-14">
                <TextInput
                  className="flex-1 text-base text-gray-800"
                  placeholder="Enter new password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry={!showNew}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  editable={!isLoading}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowNew((v) => !v)} className="p-1">
                  <Ionicons
                    name={showNew ? "eye-outline" : "eye-off-outline"}
                    size={22}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Confirm Password */}
            <View className="mb-8">
              <Text className="text-base font-semibold text-gray-700 mb-2">
                Confirm Password
              </Text>
              <View
                className={`flex-row items-center bg-white rounded-xl border px-4 h-14 ${
                  confirmPassword.length > 0 && !passwordsMatch
                    ? "border-red-400"
                    : "border-gray-200"
                }`}
              >
                <TextInput
                  className="flex-1 text-base text-gray-800"
                  placeholder="Re-enter new password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry={!showConfirm}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  editable={!isLoading}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowConfirm((v) => !v)} className="p-1">
                  <Ionicons
                    name={showConfirm ? "eye-outline" : "eye-off-outline"}
                    size={22}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
              {confirmPassword.length > 0 && !passwordsMatch && (
                <Text className="text-base text-red-500 mt-1 ml-1">
                  Passwords do not match
                </Text>
              )}
            </View>

            {/* Validation Rules */}
            <View className="gap-3 mb-10">
              {RULES.map((rule) => {
                const passed = newPassword.length > 0 && rule.test(newPassword);
                return (
                  <View key={rule.label} className="flex-row items-center gap-3">
                    {passed ? (
                      <Ionicons name="checkmark-circle" size={22} color="#194132" />
                    ) : (
                      <View className="w-[22px] h-[22px] rounded-full border-2 border-gray-300" />
                    )}
                    <Text
                      className={`text-base flex-1 ${
                        passed ? "text-[#194132] font-medium" : "text-gray-400"
                      }`}
                    >
                      {rule.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Submit Button */}
          <View className="px-5 pb-6">
            <TouchableOpacity
              onPress={handleSubmit}
              disabled={!canSubmit}
              className={`rounded-2xl py-4 items-center ${
                canSubmit ? "bg-[#194132]" : "bg-[#194132] opacity-40"
              }`}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text className="text-white text-base font-semibold">
                  Create New Password
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
