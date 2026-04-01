import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useAuthStore } from "../../store/authStore";

const SettingsScreen = () => {
  const navigation = useNavigation();
  const { logout } = useAuthStore();

  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [darkModeEnabled, setDarkModeEnabled] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(true);

  const handleLogout = () => {
    Alert.alert("Logout", "Are you sure you want to logout?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Logout",
        style: "destructive",
        onPress: async () => {
          await logout();
        },
      },
    ]);
  };

  const settingsSections = [
    {
      title: "Preferences",
      items: [
        {
          icon: "notifications-outline" as const,
          title: "Push Notifications",
          type: "switch" as const,
          value: notificationsEnabled,
          onToggle: setNotificationsEnabled,
        },
        {
          icon: "moon-outline" as const,
          title: "Dark Mode",
          type: "switch" as const,
          value: darkModeEnabled,
          onToggle: setDarkModeEnabled,
        },
        {
          icon: "mail-outline" as const,
          title: "Email Notifications",
          type: "switch" as const,
          value: emailNotifications,
          onToggle: setEmailNotifications,
        },
      ],
    },
    {
      title: "Account",
      items: [
        {
          icon: "person-outline" as const,
          title: "Edit Profile",
          type: "navigation" as const,
          onPress: () => navigation.navigate("Update" as never),
        },
        {
          icon: "key-outline" as const,
          title: "Change Password",
          type: "navigation" as const,
          onPress: () => navigation.navigate("ChangePassword" as never),
        },
      ],
    },
    {
      title: "About",
      items: [
        {
          icon: "document-text-outline" as const,
          title: "Terms of Service",
          type: "navigation" as const,
          onPress: () => navigation.navigate("TermsAndPrivacy" as never),
        },
        {
          icon: "shield-outline" as const,
          title: "Privacy Policy",
          type: "navigation" as const,
          onPress: () => navigation.navigate("TermsAndPrivacy" as never),
        },
        {
          icon: "information-circle-outline" as const,
          title: "About App",
          type: "navigation" as const,
          onPress: () => navigation.navigate("HelpSupport" as never),
        },
      ],
    },
  ];

  return (
    <ScrollView className="flex-1 bg-gray-50">
      {settingsSections.map((section, sectionIndex) => (
        <View key={sectionIndex} className="mt-6 px-4">
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            {section.title}
          </Text>
          <View className="bg-white rounded-xl overflow-hidden">
            {section.items.map((item, itemIndex) => (
              <View
                key={itemIndex}
                className={`flex-row items-center justify-between p-4 ${
                  itemIndex < section.items.length - 1
                    ? "border-b border-gray-100"
                    : ""
                }`}
              >
                <View className="flex-row items-center flex-1">
                  <Ionicons name={item.icon} size={24} color="#6b7280" />
                  <Text className="text-base text-gray-800 ml-4">
                    {item.title}
                  </Text>
                </View>
                {item.type === "switch" && (
                  <Switch
                    value={item.value}
                    onValueChange={item.onToggle}
                    trackColor={{ false: "#d1d5db", true: "#4d856d" }}
                    thumbColor={item.value ? "#194132" : "#f3f4f6"}
                  />
                )}
                {item.type === "navigation" && (
                  <TouchableOpacity onPress={item.onPress}>
                    <Ionicons
                      name="chevron-forward"
                      size={24}
                      color="#d1d5db"
                    />
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        </View>
      ))}

      <View className="mt-6 px-4 mb-8">
        <TouchableOpacity
          className="flex-row items-center justify-center mb-36 bg-white rounded-xl p-4 border border-red-100"
          onPress={handleLogout}
        >
          <Ionicons name="log-out-outline" size={24} color="#ef4444" />
          <Text className="text-base font-semibold text-red-500 ml-3">
            Logout
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

export default SettingsScreen;
