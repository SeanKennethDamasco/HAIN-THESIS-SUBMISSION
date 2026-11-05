import React, { useEffect, useMemo, useState, useRef } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  Platform,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuthStore } from "../../store/authStore";
import { getApiErrorMessage } from "../../api/errorMessage";
import { hainAlert } from "../../components/hainAlert";

const CODE_LENGTH = 6;
const ACCENT = "#46A759";
const ACTIVE_BORDER = "#8FD19C";
const BOX_BORDER = "#E5E7EB";

function msUntil(targetIso: string | null) {
  if (!targetIso) return null;
  const ms = new Date(targetIso).getTime() - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

function formatMs(ms: number) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Small ring that empties as the code's time runs out. */
function TimerRing({ progress }: { progress: number }) {
  const size = 18;
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={BOX_BORDER} strokeWidth={stroke} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={ACCENT}
        strokeWidth={stroke}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={circumference * (1 - progress)}
      />
    </Svg>
  );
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
  const [isFocused, setIsFocused] = useState(true);
  const [, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Full time for the ring = time left when this code arrived (or was resent).
  const totalMs = useMemo(() => msUntil(verificationExpiresAt), [verificationExpiresAt]);
  const remainingMs = msUntil(verificationExpiresAt);
  const isExpired = remainingMs === 0;
  const progress = totalMs && remainingMs !== null ? remainingMs / totalMs : 0;

  const handleVerify = async (value = code) => {
    if (isLoading) return;
    if (!/^\d{6}$/.test(value.trim())) {
      hainAlert(
        "Invalid Code",
        "Enter the 6-digit verification code sent to your email.",
      );
      return;
    }

    try {
      const message = await verifyEmail(value.trim());
      hainAlert("Success", message);
    } catch (error: any) {
      hainAlert(
        "Verification Failed",
        getApiErrorMessage(error, "Failed to verify email."),
      );
    }
  };

  // Typing the 6th digit verifies right away — no extra tap needed.
  const handleCodeChange = (text: string) => {
    const digits = text.replace(/[^\d]/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    if (digits.length === CODE_LENGTH && code.length < CODE_LENGTH) handleVerify(digits);
  };

  const handleResend = async () => {
    if (isResending) return;
    setIsResending(true);
    try {
      const message = await resendVerification();
      setCode("");
      inputRef.current?.focus();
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

  // Back = leave verification (back to sign up, or log out).
  const handleExit = async () => {
    const hasPendingSignup = Boolean(pendingSignupToken);
    await logout();
    if (hasPendingSignup) {
      navigation.navigate("Register" as never);
    }
  };

  const email = pendingVerificationEmail || user?.email;
  const canConfirm = code.length === CODE_LENGTH && !isLoading;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-1 w-full max-w-[480px] self-center">
            <TouchableOpacity
              onPress={handleExit}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={pendingSignupToken ? "Back to sign up" : "Log out"}
              className="self-start mt-4 mb-8"
            >
              <Ionicons name="arrow-back" size={24} color="#111827" />
            </TouchableOpacity>

            <Text className="text-2xl font-montserrat-bold text-gray-900 mb-3">
              Enter OTP
            </Text>
            <Text className="text-base font-montserrat text-gray-500 leading-6">
              Enter the 6-digit OTP code that we sent to
            </Text>
            <Text
              className="text-base font-montserrat-semibold text-gray-900 leading-6 mb-8"
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {email}
            </Text>

            {/* Code boxes */}
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => inputRef.current?.focus()}
              accessibilityLabel="Verification code"
            >
              <View className="flex-row justify-between">
                {Array.from({ length: CODE_LENGTH }, (_, index) => {
                  const digit = code[index];
                  const isActive =
                    isFocused &&
                    (code.length === index || (index === CODE_LENGTH - 1 && code.length === CODE_LENGTH));
                  return (
                    <View
                      key={index}
                      style={{
                        width: "14.5%",
                        height: 54,
                        borderRadius: 12,
                        borderWidth: isActive ? 1.5 : 1,
                        borderColor: isActive ? ACTIVE_BORDER : BOX_BORDER,
                        backgroundColor: "#fff",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {digit ? (
                        <Text className="text-lg font-montserrat-medium text-gray-900">{digit}</Text>
                      ) : isActive ? (
                        <View style={{ width: 1.5, height: 20, backgroundColor: "#111827" }} />
                      ) : (
                        <Text className="text-lg font-montserrat text-gray-400">-</Text>
                      )}
                    </View>
                  );
                })}
              </View>

              {/* Hidden input that receives the digits */}
              <TextInput
                ref={inputRef}
                value={code}
                onChangeText={handleCodeChange}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                maxLength={CODE_LENGTH}
                caretHidden
                autoFocus
                style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
              />
            </TouchableOpacity>

            {/* Timer + resend */}
            <View className="flex-row items-center justify-between mt-5">
              <View className="flex-row items-center">
                {remainingMs !== null && (
                  <>
                    <TimerRing progress={progress} />
                    <Text
                      className={`ml-2 text-sm font-montserrat-medium ${isExpired ? "text-red-600" : "text-gray-800"}`}
                    >
                      {isExpired ? "Code expired" : formatMs(remainingMs)}
                    </Text>
                  </>
                )}
              </View>
              <TouchableOpacity onPress={handleResend} disabled={isResending} hitSlop={8}>
                {isResending ? (
                  <ActivityIndicator size="small" color={ACCENT} />
                ) : (
                  <Text className="text-sm font-montserrat-semibold" style={{ color: ACCENT }}>
                    Resend code
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            <View className="flex-1" />

            <TouchableOpacity
              onPress={() => handleVerify()}
              disabled={!canConfirm}
              activeOpacity={0.85}
              className="rounded-xl py-4 items-center mt-8 mb-6"
              style={{ backgroundColor: ACCENT, opacity: canConfirm || isLoading ? 1 : 0.5 }}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text className="text-white text-base font-montserrat-semibold">Confirm</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
