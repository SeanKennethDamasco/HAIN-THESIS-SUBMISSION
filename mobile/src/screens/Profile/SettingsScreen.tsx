import React, { useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert } from "react-native";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";

const SettingsScreen = () => {
  const navigation = useNavigation();
  const { logout } = useAuthStore();
  const { isDarkMode, toggleDarkMode } = useUIStore();

  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [emailNotifications, setEmailNotifications] = useState(true);

  // Dark mode theme colors
  const bg        = isDarkMode ? "#0f0f0f" : "#f9fafb";
  const cardBg    = isDarkMode ? "#1c1c1e" : "#ffffff";
  const labelColor = isDarkMode ? "#8e8e93" : "#6b7280";
  const textColor = isDarkMode ? "#f2f2f7" : "#1f2937";
  const borderColor = isDarkMode ? "#2c2c2e" : "#f3f4f6";
  const iconColor = isDarkMode ? "#8e8e93" : "#6b7280";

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
          value: isDarkMode,
          onToggle: toggleDarkMode,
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
    <ScrollView style={{ flex: 1, backgroundColor: bg }}>
      {settingsSections.map((section, sectionIndex) => (
        <View key={sectionIndex} style={{ marginTop: 24, paddingHorizontal: 16 }}>
          <Text style={{
            fontSize: 12, fontWeight: "600", color: labelColor,
            textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10,
          }}>
            {section.title}
          </Text>
          <View style={{ backgroundColor: cardBg, borderRadius: 12, overflow: "hidden" }}>
            {section.items.map((item, itemIndex) => (
              <View
                key={itemIndex}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: 16,
                  borderBottomWidth: itemIndex < section.items.length - 1 ? 1 : 0,
                  borderBottomColor: borderColor,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
                  <Ionicons name={item.icon} size={22} color={iconColor} />
                  <Text style={{ fontSize: 16, color: textColor, marginLeft: 14 }}>
                    {item.title}
                  </Text>
                </View>
                {item.type === "switch" && (
                  <Switch
                    value={item.value}
                    onValueChange={item.onToggle}
                    trackColor={{ false: isDarkMode ? "#3a3a3c" : "#d1d5db", true: "#4d856d" }}
                    thumbColor={item.value ? "#194132" : isDarkMode ? "#636366" : "#f3f4f6"}
                  />
                )}
                {item.type === "navigation" && (
                  <TouchableOpacity onPress={item.onPress}>
                    <Ionicons name="chevron-forward" size={20} color={isDarkMode ? "#48484a" : "#d1d5db"} />
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        </View>
      ))}

      <View style={{ marginTop: 24, paddingHorizontal: 16, marginBottom: 48 }}>
        <TouchableOpacity
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 144,
            backgroundColor: cardBg,
            borderRadius: 12,
            padding: 16,
            borderWidth: 1,
            borderColor: isDarkMode ? "#3a1a1a" : "#fecaca",
          }}
          onPress={handleLogout}
        >
          <Ionicons name="log-out-outline" size={22} color="#ef4444" />
          <Text style={{ fontSize: 16, fontWeight: "600", color: "#ef4444", marginLeft: 10 }}>
            Logout
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

export default SettingsScreen;
