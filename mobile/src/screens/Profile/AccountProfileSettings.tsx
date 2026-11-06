import React, { useLayoutEffect, useState } from "react";
import { View, ScrollView, Switch, TouchableOpacity } from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";
import { useTheme } from "../../hooks/useTheme";
import FryingPan from "../../../assets/images/frying_pan.png";
import { confirmLogout } from "../../utils/confirmLogout";
import MeasurementToggle from "../../components/MeasurementToggle";
import Constants from "expo-constants";
import { authApi } from "../../api/authApi";
import { hainAlert } from "../../components/hainAlert";
import { useSuggestionPrefsStore } from "../../store/suggestionPrefsStore";

// Shown under Logout. Comes from app.json ("version"), so bumping it there
// updates this line too.
const APP_VERSION = Constants.expoConfig?.version ?? "";

const AccountProfileSettings = () => {
  const navigation = useNavigation();
  const { user, logout } = useAuthStore();
  const { isDarkMode } = useUIStore();
  const theme = useTheme();

  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  // Share Anonymous Analytics (daily activity counts). Optional — no
  // feature depends on it.
  const [shareAnalytics, setShareAnalytics] = useState(
    user?.share_analytics !== false,
  );
  const [savingAnalytics, setSavingAnalytics] = useState(false);
  const toggleAnalytics = async (value: boolean) => {
    setShareAnalytics(value);
    setSavingAnalytics(true);
    try {
      await authApi.updatePrivacy(value);
      const current = useAuthStore.getState().user;
      if (current)
        useAuthStore.setState({ user: { ...current, share_analytics: value } });
    } catch {
      setShareAnalytics(!value);
      hainAlert(
        "Couldn't Save",
        "Your analytics setting wasn't changed. Please try again.",
      );
    } finally {
      setSavingAnalytics(false);
    }
  };

  // Meal Suggestions: hide dishes with the user's allergens / disliked
  // foods (on by default). Turning one off asks first, and a warning stays
  // under the switch while it's off.
  const hideAllergenDishes = useSuggestionPrefsStore(
    (st) => st.hideAllergenDishes,
  );
  const hideDislikedDishes = useSuggestionPrefsStore(
    (st) => st.hideDislikedDishes,
  );
  const setHideAllergenDishes = useSuggestionPrefsStore(
    (st) => st.setHideAllergenDishes,
  );
  const setHideDislikedDishes = useSuggestionPrefsStore(
    (st) => st.setHideDislikedDishes,
  );
  const toggleHideAllergens = (value: boolean) => {
    if (value) return setHideAllergenDishes(true);
    hainAlert(
      "Show dishes with your allergens?",
      "Meal suggestions and meal plan lists will include dishes with your allergens, marked with a yellow ALLERGEN ribbon. Always check the ingredients before cooking. Generated meal plans still leave them out.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Show them",
          style: "destructive",
          onPress: () => setHideAllergenDishes(false),
        },
      ],
    );
  };
  const toggleHideDisliked = (value: boolean) => {
    if (value) return setHideDislikedDishes(true);
    hainAlert(
      "Show dishes you dislike?",
      'Dishes with your "Not to my liking" foods will show, marked with a yellow DISLIKED ribbon. Generated meal plans still leave them out.',
      [
        { text: "Cancel", style: "cancel" },
        { text: "Show them", onPress: () => setHideDislikedDishes(false) },
      ],
    );
  };

  const accountSettings = [
    {
      icon: "person-outline" as const,
      title: "Update Profile",
      onPress: () => navigation.navigate("Update" as never),
    },
    {
      icon: "diamond-outline" as const,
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
      icon: "heart-outline" as const,
      title: "Interests",
      onPress: () => navigation.navigate("Interests" as never),
    },
    {
      icon: "warning-outline" as const,
      title: "Food Restrictions",
      onPress: () => navigation.navigate("FoodRestrictions" as never),
    },
    {
      icon: "restaurant-outline" as const,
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
  ];

  // Privacy rights (RA 10173 / GDPR / CCPA): access & portability, erasure.
  const privacy = [
    {
      icon: "download-outline" as const,
      title: "Download My Data",
      onPress: () => navigation.navigate("DataExport" as never),
    },
    {
      icon: "trash-bin-outline" as const,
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
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 16,
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: theme.borderSubtle,
      }}
      onPress={item.onPress}
    >
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: theme.bgSubtle,
            justifyContent: "center",
            alignItems: "center",
            marginRight: 12,
          }}
        >
          <Ionicons name={item.icon} size={20} color={theme.textMuted} />
        </View>
        <Text style={{ fontSize: 16, color: theme.text }}>{item.title}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={theme.textFaint} />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.bgSurface }}
      edges={["top", "bottom"]}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
          paddingVertical: 14,
          backgroundColor: theme.bgSurface,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ marginRight: 12 }}
        >
          <Ionicons name="arrow-back" size={26} color={theme.text} />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: theme.text }}>
          Account
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Profile */}
        <View
          style={{ alignItems: "center", paddingTop: 40, paddingBottom: 24 }}
        >
          <View
            style={{
              width: 96,
              height: 96,
              borderRadius: 48,
              backgroundColor: "#194132",
              justifyContent: "center",
              alignItems: "center",
              marginBottom: 16,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.2,
              shadowRadius: 8,
              elevation: 6,
            }}
          >
            {user?.profile_image_url ? (
              <Image
                source={{ uri: user.profile_image_url }}
                style={{ width: "100%", height: "100%", borderRadius: 48 }}
              />
            ) : (
              <Text style={{ fontSize: 36, fontWeight: "700", color: "#fff" }}>
                {user?.display_name?.charAt(0).toUpperCase() || "U"}
              </Text>
            )}
          </View>
          <Text style={{ fontSize: 20, fontWeight: "700", color: theme.text }}>
            {user?.display_name || "User Name"}
          </Text>
        </View>

        {/* Pro Card */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.08,
              shadowRadius: 4,
              elevation: 2,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: "700",
                  color: theme.text,
                  marginBottom: 4,
                }}
              >
                Try HAIN Pro
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  color: theme.textMuted,
                  marginBottom: 12,
                }}
              >
                No ads, unlimited posting,{"\n"}and meal suggestion
              </Text>
              <TouchableOpacity
                onPress={() =>
                  (navigation as any).navigate("Subscriptions", {
                    initialPlan: "pro",
                  })
                }
                style={{
                  backgroundColor: "#CD6C37",
                  borderRadius: 8,
                  paddingVertical: 8,
                  paddingHorizontal: 16,
                  alignSelf: "flex-start",
                }}
              >
                <Text style={{ color: "#fff", fontWeight: "600" }}>
                  Try Pro
                </Text>
              </TouchableOpacity>
            </View>
            <View style={{ width: 80, height: 80 }}>
              <Image
                source={FryingPan}
                style={{ width: "100%", height: "100%" }}
                resizeMode="contain"
              />
            </View>
          </View>
        </View>

        {/* Account Settings */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.text,
              marginBottom: 12,
            }}
          >
            Account Settings
          </Text>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              paddingHorizontal: 16,
            }}
          >
            {accountSettings.map((item, index) =>
              renderMenuItem(item, index, index === accountSettings.length - 1),
            )}
          </View>
        </View>

        {/* Preferences */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.text,
              marginBottom: 12,
            }}
          >
            Preferences
          </Text>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              paddingHorizontal: 16,
            }}
          >
            {preferences.map((item, index) =>
              renderMenuItem(item, index, false),
            )}
            {/* Measurements: decimals (0.5 cup) or fractions (½ cup), app-wide */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
              }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", flex: 1 }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: theme.bgSubtle,
                    justifyContent: "center",
                    alignItems: "center",
                    marginRight: 12,
                  }}
                >
                  <Ionicons
                    name="scale-outline"
                    size={20}
                    color={theme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, color: theme.text }}>
                    Measurements
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color: theme.textFaint,
                      marginTop: 1,
                    }}
                  >
                    Decimal or fraction
                  </Text>
                </View>
              </View>
              <MeasurementToggle />
            </View>
          </View>
        </View>

        {/* Meal Suggestions */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.text,
              marginBottom: 12,
            }}
          >
            Meal Suggestions
          </Text>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              paddingHorizontal: 16,
            }}
          >
            {[
              {
                icon: "warning-outline" as const,
                title: "Hide dishes with my allergens",
                value: hideAllergenDishes,
                onToggle: toggleHideAllergens,
                offWarning:
                  "Dishes with your allergens are shown, marked ALLERGEN. Check the ingredients before cooking.",
              },
              {
                icon: "thumbs-down-outline" as const,
                title: "Hide dishes I dislike",
                value: hideDislikedDishes,
                onToggle: toggleHideDisliked,
                offWarning:
                  "Dishes with foods you dislike are shown, marked DISLIKED.",
              },
            ].map((item, index) => (
              <View
                key={item.title}
                style={{
                  paddingVertical: 14,
                  borderBottomWidth: index === 0 ? 1 : 0,
                  borderBottomColor: theme.borderSubtle,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      flex: 1,
                      paddingRight: 12,
                    }}
                  >
                    <View
                      style={{
                        width: 40,
                        alignItems: "center",
                        marginRight: 12,
                      }}
                    >
                      <Ionicons
                        name={item.icon}
                        size={20}
                        color={theme.textMuted}
                      />
                    </View>
                    <Text style={{ fontSize: 16, color: theme.text, flex: 1 }}>
                      {item.title}
                    </Text>
                  </View>
                  <Switch
                    value={item.value}
                    onValueChange={item.onToggle}
                    trackColor={{ false: theme.bgMuted, true: "#194132" }}
                    thumbColor="#ffffff"
                    accessibilityLabel={item.title}
                  />
                </View>
                {!item.value && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "flex-start",
                      marginTop: 8,
                      marginLeft: 52,
                    }}
                  >
                    <Ionicons
                      name="alert-circle-outline"
                      size={15}
                      color="#d97706"
                      style={{ marginRight: 6, marginTop: 1 }}
                    />
                    <Text
                      style={{
                        fontSize: 12.5,
                        color: "#b45309",
                        flex: 1,
                        lineHeight: 17,
                      }}
                    >
                      {item.offWarning}
                    </Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        </View>

        {/* Privacy */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.text,
              marginBottom: 12,
            }}
          >
            Privacy
          </Text>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              paddingHorizontal: 16,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: theme.borderSubtle,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flex: 1,
                  paddingRight: 12,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: theme.bgSubtle,
                    justifyContent: "center",
                    alignItems: "center",
                    marginRight: 12,
                  }}
                >
                  <Ionicons
                    name="analytics-outline"
                    size={20}
                    color={theme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, color: theme.text }}>
                    Share Anonymous Analytics
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color: theme.textFaint,
                      marginTop: 1,
                    }}
                  >
                    Counts like daily active users help us improve HAIN. Turning
                    this off doesn't change any feature.
                  </Text>
                </View>
              </View>
              <Switch
                value={shareAnalytics}
                onValueChange={toggleAnalytics}
                disabled={savingAnalytics}
                trackColor={{ false: theme.bgMuted, true: "#194132" }}
                thumbColor="#ffffff"
                accessibilityLabel="Share anonymous analytics"
              />
            </View>
            {privacy.map((item, index) =>
              renderMenuItem(item, index, index === privacy.length - 1),
            )}
          </View>
        </View>

        {/* Help & Support */}
        <View style={{ marginHorizontal: 16, marginBottom: 24 }}>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: theme.text,
              marginBottom: 12,
            }}
          >
            Help & Support
          </Text>
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              paddingHorizontal: 16,
            }}
          >
            {helpSupport.map((item, index) =>
              renderMenuItem(item, index, index === helpSupport.length - 1),
            )}
          </View>
        </View>

        {/* Logout Button */}
        <View style={{ marginHorizontal: 16, marginBottom: 12 }}>
          <TouchableOpacity
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: isDarkMode ? "#3a1a1a" : "#fecaca",
            }}
            onPress={() => confirmLogout(logout)}
          >
            <Ionicons name="log-out-outline" size={24} color="#ef4444" />
            <Text
              style={{
                fontSize: 16,
                fontWeight: "600",
                color: "#ef4444",
                marginLeft: 8,
              }}
            >
              Logout
            </Text>
          </TouchableOpacity>
        </View>

        {/* App version */}
        {!!APP_VERSION && (
          <Text
            style={{
              textAlign: "center",
              fontSize: 12,
              color: "#9ca3af",
              marginBottom: 32,
            }}
            accessibilityLabel={`HAIN version ${APP_VERSION}`}
          >
            HAIN · Version {APP_VERSION}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default AccountProfileSettings;
