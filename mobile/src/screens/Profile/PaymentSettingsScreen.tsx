import React from "react";
import { View, TouchableOpacity, ScrollView } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ProfileStackParamList } from "../../navigation/types";

type Nav = NativeStackNavigationProp<ProfileStackParamList>;

export default function PaymentSettingsScreen() {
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
          Payment Settings
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
      >
        <View className="px-4">
          {/* Payment Methods */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Payment Methods
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => navigation.navigate("AddPaymentMethod")}
              className="p-4 flex-row items-center justify-between border-b border-gray-100"
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="card-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Add Payment Method</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => navigation.navigate("BillingHistory")}
              className="p-4 flex-row items-center justify-between"
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="wallet-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Billing History</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
          </View>

          {/* Accepted Payments */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Accepted Payments
          </Text>
          <View className="bg-white rounded-xl overflow-hidden">
            <View className="p-4">
              <Text className="text-base text-gray-500 leading-6">
                We accept Visa, Mastercard, GCash, and PayMaya for HAIN Pro subscriptions.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
