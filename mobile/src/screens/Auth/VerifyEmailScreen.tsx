import React, { useEffect, useState, useRef } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  Platform,
  ScrollView,
  ActivityIndicator,
  ImageBackground,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { getApiErrorMessage } from "../../api/errorMessage";
import { hainAlert } from "../../components/hainAlert";

function formatCountdown(targetIso: string | null) {
  if (!targetIso) {
    return null;
  }

  const msRemaining = new Date(targetIso).getTime() - Date.now();
  if (!Number.isFinite(msRemaining)) {
    return null;
  }

  if (msRemaining <= 0) {
    return "Expired";
  }

  const totalSeconds = Math.ceil(msRemaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export default function VerifyEmailScreen() {
  const inputRef = useRef<TextInput>(null);

  const navigation = useNavigation();
  const {
    user,
    verifyEmail,
    resendVerification,
    logout,
    isLoading,
    verificationExpiresAt,
    pendingVerificationEmail,
    pendingSignupToken,
  } = useAuthStore();
  const [code, setCode] = useState("");
  const [isResending, setIsResending] = useState(false);
  const [, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const countdown = formatCountdown(verificationExpiresAt);

  const handleVerify = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      hainAlert(
        "Invalid Code",
        "Enter the 6-digit verification code sent to your email.",
      );
      return;
    }

    try {
      const message = await verifyEmail(code.trim());
      hainAlert("Success", message);
    } catch (error: any) {
      hainAlert(
        "Verification Failed",
        getApiErrorMessage(error, "Failed to verify email."),
      );
    }
  };

  const handleResend = async () => {
    setIsResending(true);
    try {
      const message = await resendVerification();
      setCode("");
      hainAlert("Verification Sent", message);
    } catch (error: any) {
      hainAlert(
        "Error",
        getApiErrorMessage(error, "Failed to resend verification code."),
      );
    } finally {
      setIsResending(false);
    }
  };

  const handleExit = async () => {
    const hasPendingSignup = Boolean(pendingSignupToken);
    await logout();
    if (hasPendingSignup) {
      navigation.navigate("Register" as never);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#474646]">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="flex-1 bg-white rounded-b-[40px]">
            <View className="items-center mb-8">
              <ImageBackground
                source={require("../../../assets/images/detailes.png")}
                resizeMode="cover"
                className="w-full h-96 items-center justify-center"
              >
                <Image
                  source={require("../../../assets/images/otprobbot.png")}
                  className="w-80 h-96 mt-36"
                  resizeMode="contain"
                />
              </ImageBackground>

              <Text className="text-3xl font-bold mt-5 text-gray-800 mb-2">
                OTP Verification
              </Text>
              <Text className="text-sm text-gray-500 text-center leading-6 self-stretch">
                We've sent a 6-digit verification code to
              </Text>
              <Text
                className="text-sm font-semibold text-gray-700 text-center leading-6 self-stretch"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {pendingVerificationEmail || user?.email}
              </Text>
              <View className="mt-4 w-full rounded-2xl  px-4 py-3">
                <Text className="mt-1 text-center text-xs text-black-700">
                  {countdown && countdown !== "Expired"
                    ? `Expires in: ${countdown}`
                    : countdown === "Expired"
                      ? "This code has expired. Request a new one below."
                      : "Use the latest code only. Older codes stop working after resend."}
                </Text>
              </View>
            </View>

            <View className="mb-5 px-6">
              <Text className="text-sm font-semibold text-gray-800 mb-4">
                Verification Code
              </Text>

              <TouchableOpacity
                activeOpacity={1}
                onPress={() => inputRef.current?.focus()}
              >
                <View className="flex-row justify-between">
                  {[0, 1, 2, 3, 4, 5].map((index) => (
                    <View
                      key={index}
                      className={`w-14 h-14 rounded-xl border-2 items-center justify-center
            ${code.length === index ? "border-amber-500" : "border-gray-300"}`}
                    >
                      <Text className="text-2xl font-bold text-gray-800">
                        {code[index] || ""}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* Hidden Input */}
                <TextInput
                  ref={inputRef}
                  value={code}
                  onChangeText={(text) =>
                    setCode(text.replace(/[^\d]/g, "").slice(0, 6))
                  }
                  keyboardType="number-pad"
                  maxLength={6}
                  caretHidden
                  autoFocus
                  style={{
                    position: "absolute",
                    opacity: 0,
                    width: 1,
                    height: 1,
                  }}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 mx-10 items-center mb-4 ${
                isLoading ? "opacity-60" : ""
              }`}
              onPress={handleVerify}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text className="text-white text-base font-semibold">
                  Verify Email
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              className={`bg-gray-100 rounded-xl py-4 mx-10 items-center mb-4 ${
                isResending ? "opacity-60" : ""
              }`}
              onPress={handleResend}
              disabled={isResending}
            >
              {isResending ? (
                <ActivityIndicator color="#194132" />
              ) : (
                <Text className="text-[#194132] text-base font-semibold">
                  Resend Code
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <TouchableOpacity className="items-center py-10" onPress={handleExit}>
        <Text className="text-md text-white">
          Use a different email?{" "}
          <Text className="font-semibold text-secondary-500">
            {pendingSignupToken ? "Back to sign up" : "Log out"}
          </Text>
        </Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
}
