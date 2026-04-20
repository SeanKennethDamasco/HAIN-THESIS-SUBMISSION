import React from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

export default function TermsAndPrivacyScreen() {
  const navigation = useNavigation();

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
          Terms and Privacy
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
      >
        <View className="px-4">
          {/* Documents */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Legal
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <View className="p-4 flex-row items-center justify-between border-b border-gray-100">
              <View className="flex-row items-center flex-1">
                <Ionicons name="document-text-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Terms of Service</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
            <View className="p-4 flex-row items-center justify-between border-b border-gray-100">
              <View className="flex-row items-center flex-1">
                <Ionicons name="shield-checkmark-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Privacy Policy</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
            <View className="p-4 flex-row items-center justify-between">
              <View className="flex-row items-center flex-1">
                <Ionicons name="newspaper-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Cookie Policy</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </View>
          </View>

          {/* Info */}
          <View className="bg-white rounded-xl overflow-hidden">
            <View className="p-4">
              <Text className="text-base text-gray-500 leading-6">
                By using HAIN, you agree to our Terms of Service and Privacy Policy. We use
                industry-standard encryption to keep your data safe and never sell your personal
                information to third parties.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
