import React, { useState } from "react";
import { View, TouchableOpacity, ScrollView } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { ProfileStackParamList } from "../../navigation/types";

type Plan = "basic" | "pro";

const BASIC_FEATURES: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "ban-outline",                   text: "Browse an ad-free newsfeed" },
  { icon: "file-tray-outline",             text: "Store up to 75 pantry ingredients" },
  { icon: "flash-outline",                 text: "Get AI recipe suggestions (50x per week)" },
  { icon: "search-outline",                text: "Search and browse every recipe (unlimited results)" },
  { icon: "swap-horizontal-outline",       text: "Suggest ingredient substitutions (10 per recipe)" },
  { icon: "cart-outline",                  text: "Manage unlimited grocery items across 20 folders" },
  { icon: "chatbubble-ellipses-outline",   text: "Chat with your cooking assistant (100 queries per week)" },
  { icon: "calendar-outline",              text: "Plan meals manually or with AI (both unlimited)" },
  { icon: "restaurant-outline",            text: "Assign up to 7 dishes per meal slot with rearranging" },
  { icon: "journal-outline",               text: "Log up to 15 food entries per day" },
  { icon: "bookmark-outline",              text: "Save up to 75 recipes across 20 folders" },
];

const PRO_FEATURES: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "file-tray-outline",             text: "Unlimited pantry storage" },
  { icon: "flash-outline",                 text: "Unlimited AI recipe suggestions" },
  { icon: "swap-horizontal-outline",       text: "Unlimited ingredient substitutions" },
  { icon: "cart-outline",                  text: "Unlimited grocery items and folders" },
  { icon: "chatbubble-ellipses-outline",   text: "Unlimited cooking assistant queries" },
  { icon: "restaurant-outline",            text: "Assign unlimited dishes per meal slot with rearranging" },
  { icon: "journal-outline",               text: "Unlimited food log entries" },
  { icon: "bookmark-outline",              text: "Save unlimited recipes across unlimited folders" },
  { icon: "ban-outline",                   text: "Enjoy a fully ad-free experience" },
];

const PLAN_CONFIG: Record<Plan, {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  label: string;
  features: { icon: keyof typeof Ionicons.glyphMap; text: string }[];
}> = {
  basic: {
    icon: "trending-up-outline",
    title: "Level Up Your Cooking",
    subtitle: "Elevate your Filipino cooking journey\nwith exclusive Basic features.",
    label: "EVERYTHING IN FREEMIUM, PLUS:",
    features: BASIC_FEATURES,
  },
  pro: {
    icon: "ribbon-outline",
    title: "Unlock Full Flavors",
    subtitle: "Elevate your Filipino cooking journey\nwith exclusive Pro features.",
    label: "EVERYTHING IN BASIC, PLUS:",
    features: PRO_FEATURES,
  },
};

export default function HainPlanScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ProfileStackParamList>>();
  const [selectedPlan, setSelectedPlan] = useState<Plan>("pro");

  const config = PLAN_CONFIG[selectedPlan];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#F9FAFB" }} edges={["top", "bottom"]}>
      {/* Back button */}
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 }}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: "#FFFFFF",
              borderWidth: 1,
              borderColor: "#E5E7EB",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="chevron-back" size={22} color="#374151" />
          </View>
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 48 }}
      >
        {/* Icon + heading */}
        <View style={{ alignItems: "center", paddingHorizontal: 20, marginTop: 12, marginBottom: 20 }}>
          <View
            style={{
              width: 76,
              height: 76,
              borderRadius: 38,
              backgroundColor: "#EAF4EF",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 16,
            }}
          >
            <Ionicons name={config.icon} size={38} color="#194132" />
          </View>
          <Text style={{ fontSize: 28, fontWeight: "800", color: "#111827", textAlign: "center", marginBottom: 8 }}>
            {config.title}
          </Text>
          <Text style={{ fontSize: 14, color: "#9CA3AF", textAlign: "center", lineHeight: 22 }}>
            {config.subtitle}
          </Text>
        </View>

        {/* Features — same design as SubscriptionsScreen */}
        <View style={{ paddingHorizontal: 20, marginBottom: 28 }}>
          <Text style={{ fontSize: 11, fontWeight: "700", color: "#2D7A4F", letterSpacing: 1.2, marginBottom: 20 }}>
            {config.label}
          </Text>
          <View style={{ gap: 20 }}>
            {config.features.map((f, i) => (
              <View key={i} style={{ flexDirection: "row", alignItems: "center" }}>
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: "#EAF4EF",
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: 16,
                    flexShrink: 0,
                  }}
                >
                  <Ionicons name={f.icon} size={18} color="#194132" />
                </View>
                <Text style={{ flex: 1, fontSize: 14, color: "#374151", lineHeight: 20 }}>
                  {f.text}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Plan cards */}
        <View style={{ paddingHorizontal: 20, gap: 10, marginBottom: 20 }}>
          {/* Basic */}
          <TouchableOpacity
            onPress={() => setSelectedPlan("basic")}
            activeOpacity={0.85}
            style={{
              backgroundColor: selectedPlan === "basic" ? "#F7FCF8" : "#FAFAFA",
              borderRadius: 12,
              borderWidth: 1,
              borderColor: selectedPlan === "basic" ? "#A8D5B5" : "#ECECEC",
              paddingHorizontal: 16,
              paddingVertical: 14,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#1B5E20" }}>Basic</Text>
            <Text style={{ fontSize: 12, color: "#2D7A4F", marginTop: 3 }}>
              Essential HAIN access
            </Text>
          </TouchableOpacity>

          {/* Pro */}
          <TouchableOpacity
            onPress={() => setSelectedPlan("pro")}
            activeOpacity={0.85}
            style={{
              backgroundColor: selectedPlan === "pro" ? "#F7FCF8" : "#FAFAFA",
              borderRadius: 12,
              borderWidth: 1,
              borderColor: selectedPlan === "pro" ? "#A8D5B5" : "#ECECEC",
              paddingHorizontal: 16,
              paddingVertical: 14,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#1B5E20" }}>Pro</Text>
            <Text style={{ fontSize: 12, color: "#2D7A4F", marginTop: 3 }}>
              For the ultimate home chef
            </Text>
          </TouchableOpacity>
        </View>

        {/* Get HAIN Plan button */}
        <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
          <TouchableOpacity
            onPress={() =>
              navigation.navigate("Subscriptions", { initialPlan: selectedPlan })
            }
            activeOpacity={0.85}
            style={{
              backgroundColor: "#C8622A",
              borderRadius: 12,
              paddingVertical: 16,
              alignItems: "center",
            }}
          >
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>Get HAIN Plan</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View style={{ alignItems: "center", gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons name="lock-closed-outline" size={13} color="#9CA3AF" />
            <Text style={{ fontSize: 12, color: "#9CA3AF" }}>Secure SSL Checkout</Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}>
            <TouchableOpacity>
              <Text style={{ fontSize: 12, color: "#9CA3AF" }}>Restore Purchase</Text>
            </TouchableOpacity>
            <TouchableOpacity>
              <Text style={{ fontSize: 12, color: "#9CA3AF" }}>Terms</Text>
            </TouchableOpacity>
            <TouchableOpacity>
              <Text style={{ fontSize: 12, color: "#9CA3AF" }}>Privacy</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
