import React, { useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  Modal,
  ActivityIndicator,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useUIStore } from "../../store/uiStore";
import { useAuthStore } from "../../store/authStore";
import { hainAlert } from "../../components/hainAlert";

const REASONS = [
  "I don't use it anymore",
  "Privacy concerns",
  "Too expensive",
  "Other",
];

export default function DeleteAccountScreen() {
  const navigation = useNavigation();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);
  const { user, deleteAccount, cancelDeletion, isLoading } = useAuthStore();

  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");

  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // Check if a deletion is already pending
  const isPending = !!user?.deletion_requested_at;
  const scheduledFor = user?.deletion_requested_at
    ? new Date(
        new Date(user.deletion_requested_at).getTime() + 30 * 24 * 60 * 60 * 1000,
      ).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : null;

  const handleDeleteRequest = () => {
    hainAlert(
      "Delete Account",
      "Are you sure you want to delete your account? You will have 30 days to cancel before your data is permanently removed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setPassword("");
            setPasswordError("");
            setShowPasswordModal(true);
          },
        },
      ],
    );
  };

  const handleConfirmWithPassword = async () => {
    if (!password) {
      setPasswordError("Enter your password to confirm.");
      return;
    }
    setPasswordError("");
    try {
      await deleteAccount(
        password,
        selectedReason ?? undefined,
        feedback.trim() || undefined,
      );
      setShowPasswordModal(false);
    } catch (error: any) {
      if (error?.response?.status === 400 || error?.response?.status === 401) {
        setPasswordError(error.response.data?.error || "Incorrect password.");
      } else {
        setShowPasswordModal(false);
        hainAlert(
          "Error",
          error.response?.data?.error || "Failed to submit deletion request. Please try again.",
        );
      }
    }
  };

  const handleCancelDeletion = () => {
    hainAlert(
      "Cancel Deletion",
      "Do you want to cancel your account deletion request and restore your account?",
      [
        { text: "No", style: "cancel" },
        {
          text: "Yes, Keep My Account",
          onPress: async () => {
            try {
              await cancelDeletion();
              hainAlert("Account Restored", "Your account deletion has been cancelled. Welcome back!", [
                { text: "OK", onPress: () => navigation.goBack() },
              ]);
            } catch (error: any) {
              hainAlert(
                "Error",
                error.response?.data?.error || "Failed to cancel deletion. Please try again.",
              );
            }
          },
        },
      ],
    );
  };

  // ── Pending deletion view ──────────────────────────────────────────────────
  if (isPending) {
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
            Delete Account
          </Text>
        </View>

        <View className="flex-1 px-4 pt-10 gap-5">
          {/* Status Card */}
          <View className="bg-white rounded-2xl p-5 border border-orange-100 shadow-sm">
            <View className="flex-row items-center gap-3 mb-3">
              <View className="w-10 h-10 rounded-full bg-orange-100 items-center justify-center">
                <Ionicons name="time-outline" size={20} color="#f97316" />
              </View>
              <Text className="text-base font-bold text-orange-500 flex-1">
                Deletion Pending
              </Text>
            </View>
            <Text className="text-base text-gray-500 leading-6">
              Your account is scheduled for permanent deletion on{" "}
              <Text className="font-semibold text-gray-700">{scheduledFor}</Text>.
              {"\n\n"}All your data including recipes, pantry items, and meal plans
              will be permanently removed on that date.
            </Text>
          </View>

          {/* Grace period info */}
          <View className="bg-white rounded-xl overflow-hidden border border-gray-100 shadow-sm">
            <View className="p-4 flex-row items-center gap-4 border-b border-gray-100">
              <Ionicons name="shield-checkmark-outline" size={22} color="#6b7280" />
              <View className="flex-1">
                <Text className="text-base font-semibold text-gray-700">30-day grace period</Text>
                <Text className="text-base text-gray-400 mt-0.5">
                  You can cancel at any time before {scheduledFor}
                </Text>
              </View>
            </View>
            <View className="p-4 flex-row items-center gap-4">
              <Ionicons name="mail-outline" size={22} color="#6b7280" />
              <View className="flex-1">
                <Text className="text-base font-semibold text-gray-700">Need help?</Text>
                <Text className="text-base text-gray-400 mt-0.5">
                  support@haintechnology.com
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Cancel Deletion Button */}
        <View className="px-4 pb-8 pt-4 border-t border-gray-100 bg-gray-50">
          <TouchableOpacity
            onPress={handleCancelDeletion}
            disabled={isLoading}
            className={`rounded-2xl py-4 items-center justify-center mb-3 ${
              isLoading ? "bg-[#194132] opacity-40" : "bg-[#194132]"
            }`}
            activeOpacity={0.85}
          >
            {isLoading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text className="text-white text-base font-bold">
                Cancel Deletion — Keep My Account
              </Text>
            )}
          </TouchableOpacity>
          <Text className="text-base text-gray-400 text-center leading-5">
            Cancelling will fully restore your account and all your data.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ── Delete request form ────────────────────────────────────────────────────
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
          Delete Account
        </Text>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 140 }}
        >
          <View className="px-4 mt-6 gap-5">

            {/* Warning Card */}
            <View className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm">
              <View className="flex-row items-center gap-3 mb-3">
                <View className="w-10 h-10 rounded-full bg-orange-100 items-center justify-center">
                  <Ionicons name="trash-outline" size={20} color="#E8763A" />
                </View>
                <Text className="text-base font-bold text-[#E8763A] flex-1">
                  We&apos;re sorry to see you go
                </Text>
              </View>
              <Text className="text-base text-gray-500 leading-6">
                Deleting your account is permanent. All your saved recipes,
                pantry data, and meal plans will be lost forever.
              </Text>
            </View>

            {/* Export My Data */}
            <TouchableOpacity className="flex-row items-center gap-2 self-start">
              <Ionicons name="download-outline" size={20} color="#194132" />
              <Text className="text-base font-semibold text-[#194132]">
                Export My Data
              </Text>
            </TouchableOpacity>

            {/* Why are you leaving */}
            <View>
              <View className="flex-row items-center gap-2 mb-3">
                <Text className="text-base font-bold text-gray-800">
                  Why are you leaving?
                </Text>
                <Text className="text-base text-gray-400">(Optional)</Text>
              </View>
              <View className="gap-3">
                {REASONS.map((reason) => {
                  const isSelected = selectedReason === reason;
                  return (
                    <TouchableOpacity
                      key={reason}
                      onPress={() => setSelectedReason(isSelected ? null : reason)}
                      className="bg-white rounded-xl p-4 flex-row items-center border border-gray-100 shadow-sm"
                      activeOpacity={0.7}
                    >
                      <View
                        className={`w-5 h-5 rounded-full border-2 mr-3 items-center justify-center ${
                          isSelected ? "border-[#194132] bg-[#194132]" : "border-gray-300"
                        }`}
                      >
                        {isSelected && (
                          <View className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </View>
                      <Text
                        className={`text-base flex-1 ${
                          isSelected ? "font-semibold text-gray-800" : "text-gray-600"
                        }`}
                      >
                        {reason}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Tell us more */}
            <View>
              <Text className="text-base font-bold text-gray-800 mb-3">
                Tell us more
              </Text>
              <View className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                <TextInput
                  value={feedback}
                  onChangeText={setFeedback}
                  placeholder="Please share your feedback..."
                  placeholderTextColor="#9ca3af"
                  multiline
                  numberOfLines={4}
                  className="text-base text-gray-700"
                  style={{ minHeight: 100, textAlignVertical: "top" }}
                />
              </View>
            </View>

          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Delete Button */}
      <View className="absolute bottom-0 left-0 right-0 px-4 pb-8 pt-4 bg-gray-50 border-t border-gray-100">
        <TouchableOpacity
          onPress={handleDeleteRequest}
          disabled={isLoading}
          className={`rounded-2xl py-4 items-center justify-center mb-3 ${
            isLoading ? "bg-[#E8763A] opacity-40" : "bg-[#E8763A]"
          }`}
          activeOpacity={0.85}
        >
          {isLoading ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text className="text-white text-base font-bold">
              Delete My Account
            </Text>
          )}
        </TouchableOpacity>
        <Text className="text-base text-gray-400 text-center leading-5">
          By clicking &quot;Delete My Account&quot;, you acknowledge that all data will be
          purged within 30 days and cannot be recovered.
        </Text>
      </View>

      {/* ── Password Confirmation Modal ── */}
      <Modal
        visible={showPasswordModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPasswordModal(false)}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <View style={{ backgroundColor: "#fff", borderRadius: 20, padding: 24, width: "85%", shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 16, elevation: 10 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#111827", marginBottom: 6 }}>
              Confirm your password
            </Text>
            <Text style={{ fontSize: 14, color: "#6b7280", marginBottom: 16 }}>
              For your security, enter your password to permanently delete your account.
            </Text>
            <TextInput
              value={password}
              onChangeText={(t) => { setPassword(t); setPasswordError(""); }}
              placeholder="Password"
              placeholderTextColor="#9ca3af"
              secureTextEntry
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleConfirmWithPassword}
              style={{
                backgroundColor: "#f9fafb", borderRadius: 10,
                borderWidth: 1, borderColor: passwordError ? "#ef4444" : "#e5e7eb",
                paddingHorizontal: 14, height: 46, fontSize: 15, color: "#111827",
              }}
            />
            {passwordError ? (
              <Text style={{ fontSize: 13, color: "#ef4444", marginTop: 6 }}>{passwordError}</Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
              <TouchableOpacity
                onPress={() => setShowPasswordModal(false)}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#f3f4f6", alignItems: "center" }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#6b7280" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmWithPassword}
                disabled={isLoading}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#ef4444", alignItems: "center", opacity: isLoading ? 0.6 : 1 }}
              >
                {isLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#ffffff" }}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
