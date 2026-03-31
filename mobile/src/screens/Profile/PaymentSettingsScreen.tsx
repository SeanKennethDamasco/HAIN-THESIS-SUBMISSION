import React from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

export default function PaymentSettingsScreen() {
  const navigation = useNavigation();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center px-4 pt-1 pb-3">
        <TouchableOpacity onPress={() => navigation.goBack()} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <Text className="text-lg font-bold text-gray-800 ml-2">Payment Settings</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <View className="px-4 mt-4">
          {/* Payment Methods */}
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            Payment Methods
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <View className="p-4 flex-row items-center justify-between border-b border-gray-100">
              <View className="flex-row items-center flex-1">
                <Ionicons name="card-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Add Payment Method</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
            <View className="p-4 flex-row items-center justify-between">
              <View className="flex-row items-center flex-1">
                <Ionicons name="wallet-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Billing History</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
          </View>

          {/* Accepted Payments */}
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            Accepted Payments
          </Text>
          <View className="bg-white rounded-xl overflow-hidden">
            <View className="p-4">
              <Text className="text-sm text-gray-500 leading-6">
                We accept Visa, Mastercard, GCash, and PayMaya for HAIN Pro subscriptions.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
