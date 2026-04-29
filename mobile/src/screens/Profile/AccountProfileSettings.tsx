import React, { useLayoutEffect } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import FryingPan from "../../../assets/images/frying_pan.png";


const AccountProfileSettings = () => {
  const navigation = useNavigation();
  const { user, logout } = useAuthStore();
  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  const accountSettings = [
    {
      icon: "person-outline" as const,
      title: "Update Profile",
      onPress: () => navigation.navigate("Update" as never),
    },
    {
      icon: "star-outline" as const,
      title: "Subscriptions",
      onPress: () => navigation.navigate("Subscriptions" as never),
    },
    {
      icon: "card-outline" as const,
      title: "Payment Settings",
      onPress: () => navigation.navigate("PaymentSettings" as never),
    },
    {
      icon: "lock-closed-outline" as const,
      title: "Account Password",
      onPress: () => navigation.navigate("ChangePassword" as never),
    },
  ];

  const preferences = [
    {
      icon: "sparkles-outline" as const,
      title: "Interests",
      onPress: () => navigation.navigate("Interests" as never),
    },
    {
      icon: "nutrition-outline" as const,
      title: "Food Restrictions",
      onPress: () => navigation.navigate("FoodRestrictions" as never),
    },
    {
      icon: "leaf-outline" as const,
      title: "Dietary Choices",
      onPress: () => navigation.navigate("DietaryChoices" as never),
    },
  ];

  const helpSupport = [
    {
      icon: "help-circle-outline" as const,
      title: "Help & Support",
      onPress: () => navigation.navigate("HelpSupport" as never),
    },
    {
      icon: "document-text-outline" as const,
      title: "Terms and Privacy",
      onPress: () => navigation.navigate("TermsAndPrivacy" as never),
    },
    {
      icon: "trash-outline" as const,
      title: "Delete Account",
      onPress: () => navigation.navigate("DeleteAccount" as never),
    },
  ];

  const renderMenuItem = (
    item: {
      icon: keyof typeof Ionicons.glyphMap;
      title: string;
      onPress: () => void;
    },
    index: number,
    isLast: boolean,
  ) => (
    <TouchableOpacity
      key={index}
      className={`flex-row items-center justify-between py-4 ${
        !isLast ? "border-b border-gray-100" : ""
      }`}
      onPress={item.onPress}
    >
      <View className="flex-row items-center">
        <View className="w-10 h-10 rounded-full bg-gray-100 justify-center items-center mr-3">
          <Ionicons name={item.icon} size={20} color="#6b7280" />
        </View>
        <Text className="text-base text-gray-800">{item.title}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#d1d5db" />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={["top", "bottom"]}>
      {/* Header */}
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: "#e5e7eb",
        }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Account
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Profile */}
        <View className="items-center pt-10 pb-6">
          <View className="w-24 h-24 rounded-full bg-primary-500 justify-center items-center mb-4 shadow-lg">
            {user?.profile_image_url ? (
              <Image
                source={{ uri: user.profile_image_url }}
                className="w-full h-full rounded-full"
              />
            ) : (
              <Text className="text-4xl font-bold text-white">
                {user?.display_name?.charAt(0).toUpperCase() || "U"}
              </Text>
            )}
          </View>
          <Text className="text-xl font-bold text-gray-800">
            {user?.display_name || "User Name"}
          </Text>
        </View>

        {/* Pro Card */}
        <View className="mx-4 mb-6">
          <View className="bg-white rounded-2xl p-4 shadow-sm flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="text-lg font-bold text-gray-800 mb-1">
                Try HAIN Pro
              </Text>
              <Text className="text-base text-gray-500 mb-3">
                No ads, unlimited posting,{"\n"}and meal suggestion
              </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate("HainPlan" as never)}
                className="bg-secondary-500 rounded-lg py-2 px-4 self-start"
              >
                <Text className="text-white font-semibold">Try Pro</Text>
              </TouchableOpacity>
            </View>
            <View className="w-20 h-20">
              <Image
                source={FryingPan}
                className="w-full h-full"
                resizeMode="contain"
              />
            </View>
          </View>
        </View>

        {/* Account Settings */}
        <View className="mx-4 mb-6">
          <Text className="text-lg font-bold text-gray-800 mb-3">
            Account Settings
          </Text>
          <View className="bg-white rounded-2xl px-4">
            {accountSettings.map((item, index) =>
              renderMenuItem(item, index, index === accountSettings.length - 1),
            )}
          </View>
        </View>

        {/* Preferences */}
        <View className="mx-4 mb-6">
          <Text className="text-lg font-bold text-gray-800 mb-3">
            Preferences
          </Text>
          <View className="bg-white rounded-2xl px-4">
            {preferences.map((item, index) =>
              renderMenuItem(item, index, index === preferences.length - 1),
            )}
          </View>
        </View>

        {/* Help & Support */}
        <View className="mx-4 mb-6">
          <Text className="text-lg font-bold text-gray-800 mb-3">
            Help & Support
          </Text>
          <View className="bg-white rounded-2xl px-4">
            {helpSupport.map((item, index) =>
              renderMenuItem(item, index, index === helpSupport.length - 1),
            )}
          </View>
        </View>

        {/* Logout Button */}
        <View className="mx-4 mb-8">
          <TouchableOpacity
            className="bg-white rounded-2xl p-4 flex-row items-center justify-center"
            onPress={logout}
          >
            <Ionicons name="log-out-outline" size={24} color="#ef4444" />
            <Text className="text-base font-semibold text-red-500 ml-2">
              Logout
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

    </SafeAreaView>
  );
};

export default AccountProfileSettings;
