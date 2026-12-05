import React from "react";
import { View, TouchableOpacity, ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { hainAlert } from "../../components/hainAlert";

export default function AccountDeletionPendingScreen() {
  const { user, cancelDeletion, logout, isLoading } = useAuthStore();

  const scheduledFor = user?.deletion_requested_at
    ? new Date(
        new Date(user.deletion_requested_at).getTime() + 30 * 24 * 60 * 60 * 1000,
      ).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : null;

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
              hainAlert("Account Restored", "Your account deletion has been cancelled. Welcome back!");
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

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Account Scheduled for Deletion
        </Text>
      </View>

      <View className="flex-1 px-4 pt-10 gap-5">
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
            This account is scheduled for permanent deletion on{" "}
            <Text className="font-semibold text-gray-700">{scheduledFor}</Text>.
            {"\n\n"}You can restore it now, or log out and come back before that date.
          </Text>
        </View>
      </View>

      <View className="px-4 pb-8 pt-4 border-t border-gray-100 bg-gray-50 gap-3">
        <TouchableOpacity
          onPress={handleCancelDeletion}
          disabled={isLoading}
          className={`rounded-2xl py-4 items-center justify-center ${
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
        <TouchableOpacity
          onPress={() => logout()}
          disabled={isLoading}
          className="rounded-2xl py-4 items-center justify-center border border-gray-200"
          activeOpacity={0.85}
        >
          <Text className="text-gray-600 text-base font-semibold">Log Out</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
