import React from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

export default function SubscriptionsScreen() {
  const navigation = useNavigation();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center px-4 pt-1 pb-3">
        <TouchableOpacity onPress={() => navigation.goBack()} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <Text className="text-lg font-bold text-gray-800 ml-2">Subscriptions</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <View className="px-4 mt-4">
          {/* Current Plan */}
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            Current Plan
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <View className="p-4 flex-row items-center justify-between border-b border-gray-100">
              <View className="flex-row items-center flex-1">
                <Ionicons name="ribbon-outline" size={24} color="#6b7280" />
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Free Plan</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">Basic features included</Text>
                </View>
              </View>
              <View className="bg-gray-100 px-3 py-1 rounded-full">
                <Text className="text-xs font-semibold text-gray-500">Active</Text>
              </View>
            </View>
          </View>

          {/* Upgrade */}
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            Upgrade
          </Text>
          <View className="bg-white rounded-xl overflow-hidden">
            <View className="p-4 flex-row items-center justify-between">
              <View className="flex-row items-center flex-1">
                <Ionicons name="star-outline" size={24} color="#6b7280" />
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">HAIN Pro</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">
                    No ads, unlimited posting, and meal suggestion
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
