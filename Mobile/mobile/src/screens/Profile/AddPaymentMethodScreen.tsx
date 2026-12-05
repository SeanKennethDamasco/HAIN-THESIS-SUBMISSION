import React from "react";
import { View, TouchableOpacity, ScrollView } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ProfileStackParamList } from "../../navigation/types";

type Nav = NativeStackNavigationProp<ProfileStackParamList>;

export default function AddPaymentMethodScreen() {
  const navigation = useNavigation<Nav>();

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
          Add Payment Method
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
      >
        <View className="px-4">
          <Text className="text-sm text-gray-400 mb-4 leading-5">
            Choose how you want to pay for your HAIN subscription.
          </Text>

          {/* E-Wallet Section */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            E-Wallets
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            {/* GCash */}
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => navigation.navigate("Subscriptions", undefined)}
              className="p-4 flex-row items-center justify-between"
            >
              <View className="flex-row items-center flex-1">
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    backgroundColor: "#007DFF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: "#fff", fontWeight: "800", fontSize: 13 }}>G</Text>
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">GCash</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">Pay via GCash e-wallet</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#d1d5db" />
            </TouchableOpacity>
          </View>

          {/* Card Section */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Credit / Debit Card
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <TouchableOpacity
              activeOpacity={0.75}
              className="p-4 flex-row items-center justify-between"
            >
              <View className="flex-row items-center flex-1">
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    backgroundColor: "#F3F4F6",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Ionicons name="card-outline" size={22} color="#6b7280" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Visa / Mastercard</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">Coming soon</Text>
                </View>
              </View>
              <View className="bg-gray-100 px-2 py-1 rounded-full">
                <Text className="text-xs text-gray-400 font-medium">Soon</Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* Security note */}
          <View className="flex-row items-center justify-center gap-2 mt-2">
            <Ionicons name="lock-closed-outline" size={13} color="#9CA3AF" />
            <Text className="text-sm text-gray-400">Payments are encrypted and secure</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
