import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import FryingPan from "../../../assets/images/frying_pan.png";

type ActiveScreen = "main" | "freemium" | "basic" | "pro";
type BillingPeriod = "monthly" | "annual";

// ─── Freemium features ────────────────────────────────────────────────────────

const FREEMIUM_FEATURES = [
  {
    icon: "search-outline" as const,
    text: "Browse and discover unlimited community recipes",
  },
  {
    icon: "heart-outline" as const,
    text: "Post, like, comment, and interact with the community",
  },
  {
    icon: "file-tray-outline" as const,
    text: "Store up to 30 pantry ingredients",
  },
  {
    icon: "flash-outline" as const,
    text: "Get AI recipe suggestions (10x per week)",
  },
  {
    icon: "document-text-outline" as const,
    text: "View cooking instructions for up to 5 recipes",
  },
  {
    icon: "swap-horizontal-outline" as const,
    text: "Suggest ingredient substitutions (3 per recipe)",
  },
  {
    icon: "cart-outline" as const,
    text: "Manage your grocery list (up to 50 items across 5 folders)",
  },
  {
    icon: "chatbubble-ellipses-outline" as const,
    text: "Chat with your cooking assistant (30 queries per week)",
  },
  {
    icon: "calendar-outline" as const,
    text: "Plan your meals manually (no limits)",
  },
  {
    icon: "calendar-clear-outline" as const,
    text: "Generate AI-based meal plans (3 per month)",
  },
  {
    icon: "restaurant-outline" as const,
    text: "Assign 1 dish per meal slot",
  },
  {
    icon: "bookmark-outline" as const,
    text: "Save up to 15 recipes across 5 folders",
  },
  {
    icon: "shield-checkmark-outline" as const,
    text: "Set unlimited allergen and dietary preferences",
  },
];

const BASIC_FEATURES = [
  { icon: "file-tray-outline" as const,           text: "Store up to 75 pantry ingredients" },
  { icon: "flash-outline" as const,               text: "Get AI recipe suggestions (50x per week)" },
  { icon: "document-text-outline" as const,       text: "View unlimited cooking instructions" },
  { icon: "swap-horizontal-outline" as const,     text: "Suggest ingredient substitutions (10 per recipe)" },
  { icon: "cart-outline" as const,                text: "Manage unlimited grocery items across 20 folders" },
  { icon: "chatbubble-ellipses-outline" as const, text: "Chat with your cooking assistant (100 queries per week)" },
  { icon: "calendar-outline" as const,            text: "Plan meals manually or with AI (both unlimited)" },
  { icon: "restaurant-outline" as const,          text: "Assign up to 3 dishes per meal slot with rearranging" },
  { icon: "bookmark-outline" as const,            text: "Save up to 75 recipes across 20 folders" },
];

const PRO_FEATURES = [
  { icon: "file-tray-outline" as const,           text: "Unlimited pantry storage" },
  { icon: "flash-outline" as const,               text: "Unlimited AI recipe suggestions" },
  { icon: "swap-horizontal-outline" as const,     text: "Unlimited ingredient substitutions" },
  { icon: "cart-outline" as const,                text: "Unlimited grocery items and folders" },
  { icon: "chatbubble-ellipses-outline" as const, text: "Unlimited cooking assistant queries" },
  { icon: "restaurant-outline" as const,          text: "Assign up to 7 dishes per meal slot with rearranging" },
  { icon: "bookmark-outline" as const,            text: "Save unlimited recipes across unlimited folders" },
  { icon: "ban-outline" as const,                 text: "Enjoy a fully ad-free experience" },
];

// ─── Freemium full screen ─────────────────────────────────────────────────────

function FreemiumScreen({ onBack }: { onBack: () => void }) {
  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-3">
        <TouchableOpacity onPress={onBack} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <Text className="text-base font-extrabold tracking-widest text-[#194132]">
          FREEMIUM
        </Text>
        <View className="w-10" />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 48 }}
      >
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#EAF4EF] items-center justify-center mb-6">
            <Image source={FryingPan} className="w-12 h-12" resizeMode="contain" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Smart Cooking{"\n"}Starts Here
          </Text>
          <Text className="text-sm text-gray-400 text-center leading-6">
            Start discovering recipes, planning{"\n"}meals, and building your pantry
          </Text>
        </View>

        {/* Feature list */}
        <View className="px-5 gap-5">
          {FREEMIUM_FEATURES.map((feature, i) => (
            <View key={i} className="flex-row items-center">
              <View className="w-9 h-9 rounded-full bg-[#EAF4EF] items-center justify-center mr-4 shrink-0">
                <Ionicons name={feature.icon} size={18} color="#194132" />
              </View>
              <Text className="flex-1 text-sm text-gray-700 leading-5">
                {feature.text}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Basic full screen ────────────────────────────────────────────────────────

function BasicScreen({ onBack, isActive }: { onBack: () => void; isActive: boolean }) {
  const [billing, setBilling] = useState<BillingPeriod>("annual");

  const handleSubscribe = () => {
    Alert.alert(
      "Subscribe to Basic",
      `You selected the ${billing === "monthly" ? "Monthly — ₱99/mo" : "Annual — ₱950/yr"} plan.`,
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-3">
        <TouchableOpacity onPress={onBack} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <Text className="text-base font-extrabold tracking-widest text-[#194132]">
          BASIC
        </Text>
        <View className="w-10" />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48 }}>
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#EAF4EF] items-center justify-center mb-6">
            <Ionicons name="medal-outline" size={38} color="#194132" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Level Up Your{"\n"}Cooking
          </Text>
          <Text className="text-sm text-gray-400 text-center leading-6">
            Elevate your Filipino cooking journey{"\n"}with exclusive Basic features.
          </Text>
        </View>

        {/* Features */}
        <View className="px-5">
          <Text className="text-xs font-bold text-[#2D7A4F] tracking-widest mb-5">
            EVERYTHING IN FREEMIUM, PLUS:
          </Text>
          <View className="gap-5">
            {BASIC_FEATURES.map((f, i) => (
              <View key={i} className="flex-row items-center">
                <View className="w-9 h-9 rounded-full bg-[#EAF4EF] items-center justify-center mr-4 shrink-0">
                  <Ionicons name={f.icon} size={18} color="#194132" />
                </View>
                <Text className="flex-1 text-sm text-gray-700 leading-5">{f.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Pricing — hidden when already subscribed */}
        {isActive ? (
          <View className="mx-5 mt-8 bg-[#EAF4EF] rounded-2xl p-5 items-center">
            <Ionicons name="checkmark-circle" size={30} color="#194132" />
            <Text className="text-sm font-semibold text-[#194132] mt-2">
              You are on the Basic Plan
            </Text>
            <Text className="text-xs text-gray-500 mt-1 text-center">
              You already enjoy all these features.
            </Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: 20, marginTop: 32 }}>
            {/* Monthly */}
            <TouchableOpacity
              onPress={() => setBilling("monthly")}
              activeOpacity={0.8}
              style={{
                backgroundColor: "#fff",
                borderRadius: 12,
                borderWidth: billing === "monthly" ? 2 : 1,
                borderColor: billing === "monthly" ? "#194132" : "#E5E7EB",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
                marginBottom: 12,
              }}
            >
              <View>
                <Text style={{ fontSize: 14, fontWeight: "600", color: billing === "monthly" ? "#194132" : "#111827" }}>
                  Monthly
                </Text>
                <Text style={{ fontSize: 12, marginTop: 3, color: billing === "monthly" ? "#194132" : "#9CA3AF" }}>
                  Essential HAIN access
                </Text>
              </View>
              <Text style={{ fontSize: 16, fontWeight: "700", color: billing === "monthly" ? "#194132" : "#111827" }}>
                ₱99{" "}
                <Text style={{ fontSize: 13, fontWeight: "400", color: billing === "monthly" ? "#194132" : "#9CA3AF" }}>
                  /mo
                </Text>
              </Text>
            </TouchableOpacity>

            {/* Annual */}
            <TouchableOpacity
              onPress={() => setBilling("annual")}
              activeOpacity={0.8}
              style={{
                backgroundColor: "#fff",
                borderRadius: 12,
                borderWidth: billing === "annual" ? 2 : 1,
                borderColor: billing === "annual" ? "#194132" : "#E5E7EB",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
                marginBottom: 16,
              }}
            >
              <View>
                <Text style={{ fontSize: 14, fontWeight: "600", color: billing === "annual" ? "#194132" : "#111827" }}>
                  Annual
                </Text>
                <Text style={{ fontSize: 12, marginTop: 3, color: billing === "annual" ? "#194132" : "#9CA3AF" }}>
                  For the everyday home cook · Save ₱238
                </Text>
              </View>
              <Text style={{ fontSize: 16, fontWeight: "700", color: billing === "annual" ? "#194132" : "#111827" }}>
                ₱950{" "}
                <Text style={{ fontSize: 13, fontWeight: "400", color: billing === "annual" ? "#194132" : "#9CA3AF" }}>
                  /yr
                </Text>
              </Text>
            </TouchableOpacity>

            {/* CTA */}
            <TouchableOpacity
              onPress={handleSubscribe}
              activeOpacity={0.85}
              style={{
                backgroundColor: "#E8763A",
                borderRadius: 16,
                paddingVertical: 16,
                alignItems: "center",
                marginBottom: 16,
              }}
            >
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>Go Premium</Text>
            </TouchableOpacity>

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
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Pro full screen ──────────────────────────────────────────────────────────

function ProScreen({ onBack, isActive }: { onBack: () => void; isActive: boolean }) {
  const [billing, setBilling] = useState<BillingPeriod>("annual");

  const handleSubscribe = () => {
    Alert.alert(
      "Subscribe to Pro",
      `You selected the ${billing === "monthly" ? "Monthly — ₱149/mo" : "Annual — ₱1440/yr"} plan.`,
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-3">
        <TouchableOpacity onPress={onBack} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <Text className="text-base font-extrabold tracking-widest text-[#194132]">
          PRO
        </Text>
        <View className="w-10" />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48 }}>
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#EAF4EF] items-center justify-center mb-6">
            <Ionicons name="star-outline" size={38} color="#194132" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Unlock Full Flavors
          </Text>
          <Text className="text-sm text-gray-400 text-center leading-6">
            Elevate your Filipino cooking journey{"\n"}with exclusive Pro features.
          </Text>
        </View>

        {/* Features */}
        <View className="px-5">
          <Text className="text-xs font-bold text-[#2D7A4F] tracking-widest mb-5">
            EVERYTHING IN BASIC, PLUS:
          </Text>
          <View className="gap-5">
            {PRO_FEATURES.map((f, i) => (
              <View key={i} className="flex-row items-center">
                <View className="w-9 h-9 rounded-full bg-[#EAF4EF] items-center justify-center mr-4 shrink-0">
                  <Ionicons name={f.icon} size={18} color="#194132" />
                </View>
                <Text className="flex-1 text-sm text-gray-700 leading-5">{f.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Pricing */}
        {isActive ? (
          <View className="mx-5 mt-8 bg-[#EAF4EF] rounded-2xl p-5 items-center">
            <Ionicons name="checkmark-circle" size={30} color="#194132" />
            <Text className="text-sm font-semibold text-[#194132] mt-2">
              You are on the Pro Plan
            </Text>
            <Text className="text-xs text-gray-500 mt-1 text-center">
              You already enjoy all these features.
            </Text>
          </View>
        ) : (
          <View className="px-5 mt-8 gap-3">
            {/* Monthly */}
            <TouchableOpacity
              onPress={() => setBilling("monthly")}
              activeOpacity={0.8}
              style={{
                backgroundColor: "#fff",
                borderRadius: 16,
                borderWidth: billing === "monthly" ? 2 : 1,
                borderColor: billing === "monthly" ? "#194132" : "#E5E7EB",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View>
                <Text style={{ fontSize: 14, fontWeight: "600", color: billing === "monthly" ? "#194132" : "#1F2937" }}>
                  Monthly
                </Text>
                <Text style={{ fontSize: 12, marginTop: 2, color: billing === "monthly" ? "#194132" : "#9CA3AF" }}>
                  Essential HAIN access
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: billing === "monthly" ? "#194132" : "#111827", marginBottom: 1 }}>₱</Text>
                <Text style={{ fontSize: 22, fontWeight: "800", color: billing === "monthly" ? "#194132" : "#111827" }}>149</Text>
                <Text style={{ fontSize: 12, color: billing === "monthly" ? "#194132" : "#9CA3AF", marginBottom: 2 }}> /mo</Text>
              </View>
            </TouchableOpacity>

            {/* Annual */}
            <TouchableOpacity
              onPress={() => setBilling("annual")}
              activeOpacity={0.8}
              style={{
                backgroundColor: "#fff",
                borderRadius: 16,
                borderWidth: billing === "annual" ? 2 : 1,
                borderColor: billing === "annual" ? "#194132" : "#E5E7EB",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View>
                <Text style={{ fontSize: 14, fontWeight: "600", color: billing === "annual" ? "#194132" : "#1F2937" }}>
                  Annual
                </Text>
                <Text style={{ fontSize: 12, marginTop: 2, color: billing === "annual" ? "#194132" : "#9CA3AF" }}>
                  Unlimited cooking, all year long · Save ₱348
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: billing === "annual" ? "#194132" : "#111827", marginBottom: 1 }}>₱</Text>
                <Text style={{ fontSize: 22, fontWeight: "800", color: billing === "annual" ? "#194132" : "#111827" }}>1440</Text>
                <Text style={{ fontSize: 12, color: billing === "annual" ? "#194132" : "#9CA3AF", marginBottom: 2 }}> /yr</Text>
              </View>
            </TouchableOpacity>

            {/* CTA */}
            <TouchableOpacity
              onPress={handleSubscribe}
              activeOpacity={0.85}
              className="mt-2 bg-[#E8763A] rounded-2xl py-4 items-center"
            >
              <Text className="text-white text-base font-bold">Go Premium</Text>
            </TouchableOpacity>

            {/* Footer */}
            <View className="items-center mt-3 gap-3">
              <View className="flex-row items-center gap-1.5">
                <Ionicons name="lock-closed-outline" size={13} color="#9CA3AF" />
                <Text className="text-xs text-gray-400">Secure SSL Checkout</Text>
              </View>
              <View className="flex-row items-center gap-5">
                <TouchableOpacity>
                  <Text className="text-xs text-gray-400">Restore Purchase</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text className="text-xs text-gray-400">Terms</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text className="text-xs text-gray-400">Privacy</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function SubscriptionsScreen() {
  const navigation = useNavigation();
  const { user } = useAuthStore();
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>("main");

  const tier = user?.subscription_tier ?? "free";
  const isBasicActive = tier === "basic";

  if (activeScreen === "freemium") {
    return <FreemiumScreen onBack={() => setActiveScreen("main")} />;
  }
  if (activeScreen === "basic") {
    return <BasicScreen onBack={() => setActiveScreen("main")} isActive={isBasicActive} />;
  }
  if (activeScreen === "pro") {
    return <ProScreen onBack={() => setActiveScreen("main")} isActive={tier === "pro"} />;
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center px-4 py-3">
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
            <TouchableOpacity
              onPress={() => setActiveScreen("freemium")}
              activeOpacity={0.75}
              className="p-4 flex-row items-center justify-between"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-10 h-10 rounded-full bg-[#EAF4EF] items-center justify-center">
                  <Ionicons name="ribbon-outline" size={22} color="#194132" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Free Plan</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">Basic features included</Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {(tier === "free" || tier === "freemium") && (
                  <View className="bg-[#EAF4EF] px-3 py-1 rounded-full">
                    <Text className="text-xs font-semibold text-[#194132]">Active</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
              </View>
            </TouchableOpacity>
          </View>

          {/* Upgrade */}
          <Text className="text-sm font-semibold text-gray-500 uppercase mb-3">
            Upgrade
          </Text>
          <View className="bg-white rounded-xl overflow-hidden">
            {/* Basic Plan */}
            <TouchableOpacity
              onPress={() => setActiveScreen("basic")}
              activeOpacity={0.75}
              className="p-4 flex-row items-center justify-between border-b border-gray-100"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-10 h-10 rounded-full bg-[#EAF4EF] items-center justify-center">
                  <Ionicons name="medal-outline" size={22} color="#194132" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Basic Plan</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">Enhanced features · ₱99/mo</Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {isBasicActive && (
                  <View className="bg-[#EAF4EF] px-3 py-1 rounded-full">
                    <Text className="text-xs font-semibold text-[#194132]">Active</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
              </View>
            </TouchableOpacity>

            {/* HAIN Pro */}
            <TouchableOpacity
              onPress={() => setActiveScreen("pro")}
              activeOpacity={0.75}
              className="p-4 flex-row items-center justify-between"
            >
              <View className="flex-row items-center flex-1">
                <View className="w-10 h-10 rounded-full bg-[#FFF4EE] items-center justify-center">
                  <Ionicons name="star-outline" size={22} color="#E8763A" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">HAIN Pro</Text>
                  <Text className="text-sm text-gray-400 mt-0.5">
                    No ads, unlimited posting, and meal suggestion
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {tier === "pro" && (
                  <View className="bg-[#FFF4EE] px-3 py-1 rounded-full">
                    <Text className="text-xs font-semibold text-[#E8763A]">Active</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={20} color="#d1d5db" />
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
