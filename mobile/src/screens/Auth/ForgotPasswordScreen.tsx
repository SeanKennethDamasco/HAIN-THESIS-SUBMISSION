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
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { authApi } from "../../api/authApi";
import { AuthStackParamList } from "../../navigation/types";
import { isValidEmail, normalizeEmail } from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";

type ForgotPasswordNavigationProp = NativeStackNavigationProp<
  AuthStackParamList,
  "ForgotPassword"
>;

export default function ForgotPasswordScreen() {
  const navigation = useNavigation<ForgotPasswordNavigationProp>();
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleContinue = async () => {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      hainAlert("Invalid Email", "Enter a valid email address.");
      return;
    }

    setIsLoading(true);
    try {
      const response = await authApi.forgotPassword(normalizedEmail);
      hainAlert("Check Your Email", response.message, [
        {
          text: "Continue",
          onPress: () => navigation.navigate("ResetPassword", { email: normalizedEmail }),
        },
      ]);
    } catch (error: any) {
      hainAlert(
        "Error",
        error.response?.data?.error || "Failed to send password reset code.",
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
            source={require("../../../assets/images/hain_logov2.png")}
            className="w-16 h-16 rounded-2xl mb-2"
            resizeMode="contain"
          />
          <Text
            className="text-5xl font-bold text-white tracking-widest mb-2"
            style={{
              textShadowColor: "rgba(0,0,0,0.35)",
              textShadowOffset: { width: 0, height: 2 },
              textShadowRadius: 8,
            }}
          >
            HAIN
          </Text>
          <Text className="text-sm text-primary-100 italic text-center px-6">
            Reset your password to get back into your account
          </Text>
        </View>

        <View className="flex-1 bg-white rounded-t-[32px] pt-8 px-6">
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            className="flex-row items-center self-start mb-6"
          >
            <Ionicons name="arrow-back" size={20} color="#194132" />
            <Text className="text-[#194132] font-medium ml-2">Back to sign in</Text>
          </TouchableOpacity>

          <Text className="text-3xl font-bold text-gray-800 mb-2">Forgot Password</Text>
          <Text className="text-sm text-gray-500 mb-8 leading-6">
            Enter your email address and we&apos;ll send a 6-digit reset code.
          </Text>

          <View className="mb-6">
            <Text className="text-sm font-semibold text-gray-800 mb-2">Email</Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
              <Ionicons
                name="mail-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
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

          <TouchableOpacity
            className={`bg-amber-500 rounded-xl py-4 items-center ${isLoading ? "opacity-60" : ""}`}
            onPress={handleContinue}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-white text-base font-semibold">Send Reset Code</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
