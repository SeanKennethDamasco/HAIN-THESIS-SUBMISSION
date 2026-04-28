import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";

export default function VerifyEmailScreen() {
  const { user, verifyEmail, resendVerification, logout, isLoading, verificationDebugCode } = useAuthStore();
  const [code, setCode] = useState("");
  const [isResending, setIsResending] = useState(false);

  const handleVerify = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      Alert.alert("Invalid Code", "Enter the 6-digit verification code sent to your email.");
      return;
    }

    try {
      const message = await verifyEmail(code.trim());
      Alert.alert("Success", message);
    } catch (error: any) {
      Alert.alert("Verification Failed", error.response?.data?.error || "Failed to verify email.");
    }
  };

  const handleResend = async () => {
    setIsResending(true);
    try {
      const message = await resendVerification();
      Alert.alert("Verification Sent", message);
    } catch (error: any) {
      Alert.alert("Error", error.response?.data?.error || "Failed to resend verification code.");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-primary-800">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
          <View className="pt-16 pb-8 px-6 items-center">
            <Text className="text-5xl font-bold text-white tracking-widest mb-2">HAIN</Text>
            <Text className="text-sm text-primary-100 italic">
              Verify your email to continue
            </Text>
          </View>

          <View className="flex-1 bg-white rounded-t-[32px] pt-8 px-6">
            <View className="items-center mb-8">
              <View className="w-16 h-16 rounded-full bg-amber-100 items-center justify-center mb-4">
                <Ionicons name="mail-open-outline" size={30} color="#d97706" />
              </View>
              <Text className="text-3xl font-bold text-gray-800 mb-2">Check Your Email</Text>
              <Text className="text-sm text-gray-500 text-center leading-6">
                We sent a 6-digit verification code to{" "}
                <Text className="font-semibold text-gray-700">{user?.email}</Text>.
              </Text>
              {__DEV__ && verificationDebugCode ? (
                <Text className="text-xs text-amber-700 text-center leading-5 mt-3">
                  Debug verification code: {verificationDebugCode}
                </Text>
              ) : null}
            </View>

            <View className="mb-5">
              <Text className="text-sm font-semibold text-gray-800 mb-2">Verification Code</Text>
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

            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 items-center mb-4 ${
                isLoading ? "opacity-60" : ""
              }`}
              onPress={handleVerify}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text className="text-white text-base font-semibold">Verify Email</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              className={`bg-gray-100 rounded-xl py-4 items-center mb-4 ${
                isResending ? "opacity-60" : ""
              }`}
              onPress={handleResend}
              disabled={isResending}
            >
              {isResending ? (
                <ActivityIndicator color="#194132" />
              ) : (
                <Text className="text-[#194132] text-base font-semibold">Resend Code</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity className="items-center pb-10" onPress={logout}>
              <Text className="text-sm text-gray-500">
                Use a different email? <Text className="font-semibold text-secondary-500">Log out</Text>
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
