import React, { useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import FryingPan from "../../../assets/images/frying_pan.png";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ProfileStackParamList } from "../../navigation/types";

type Nav = NativeStackNavigationProp<ProfileStackParamList>;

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
      <View
        className="flex-row items-center justify-between px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={onBack}>
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text className="font-bold text-[#194132]" style={{ fontSize: 21 }}>
          Freemium
        </Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 48, paddingTop: 16 }}
      >
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#EAF4EF] items-center justify-center mb-6">
            <Image source={FryingPan} className="w-16 h-16" resizeMode="contain" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Smart Cooking{"\n"}Starts Here
          </Text>
          <Text className="text-base text-gray-400 text-center leading-6">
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
              <Text className="flex-1 text-base text-gray-700 leading-6">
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

function BasicScreen({ onBack, isActive, navigation }: { onBack: () => void; isActive: boolean; navigation: Nav }) {
  const [billing, setBilling] = useState<BillingPeriod>("annual");

  const handleSubscribe = () => {
    const amount = billing === "monthly" ? 99 : 950;
    navigation.navigate("GCashPayment", { plan: "basic", billing, amount });
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center justify-between px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={onBack}>
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text className="font-bold text-[#194132]" style={{ fontSize: 21 }}>
          Basic
        </Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48, paddingTop: 16 }}>
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#FFF4EE] items-center justify-center mb-6">
            <Ionicons name="trending-up-outline" size={40} color="#E8763A" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Level Up Your{"\n"}Cooking
          </Text>
          <Text className="text-base text-gray-400 text-center leading-6">
            Elevate your Filipino cooking journey{"\n"}with exclusive Basic features.
          </Text>
        </View>

        {/* Features */}
        <View className="px-5">
          <Text className="text-sm font-bold text-[#2D7A4F] tracking-widest mb-5">
            EVERYTHING IN FREEMIUM, PLUS:
          </Text>
          <View className="gap-5">
            {BASIC_FEATURES.map((f, i) => (
              <View key={i} className="flex-row items-center">
                <View className="w-9 h-9 rounded-full bg-[#EAF4EF] items-center justify-center mr-4 shrink-0">
                  <Ionicons name={f.icon} size={18} color="#194132" />
                </View>
                <Text className="flex-1 text-base text-gray-700 leading-6">{f.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Pricing — hidden when already subscribed */}
        {isActive ? (
          <View className="mx-5 mt-8 bg-[#EAF4EF] rounded-2xl p-5 items-center">
            <Ionicons name="checkmark-circle" size={30} color="#194132" />
            <Text className="text-base font-semibold text-[#194132] mt-2">
              You are on the Basic Plan
            </Text>
            <Text className="text-sm text-gray-500 mt-1 text-center">
              You already enjoy all these features.
            </Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: 20, marginTop: 32, gap: 10 }}>

            {/* Monthly card */}
            <TouchableOpacity
              onPress={() => setBilling("monthly")}
              activeOpacity={0.85}
              style={{
                backgroundColor: billing === "monthly" ? "#F7FCF8" : "#FAFAFA",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: billing === "monthly" ? "#A8D5B5" : "#ECECEC",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View>
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#1B5E20" }}>
                  Monthly
                </Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginTop: 3 }}>
                  Essential HAIN access
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1B5E20" }}>₱99</Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginLeft: 2 }}>/mo</Text>
              </View>
            </TouchableOpacity>

            {/* Annual card */}
            <TouchableOpacity
              onPress={() => setBilling("annual")}
              activeOpacity={0.85}
              style={{
                backgroundColor: billing === "annual" ? "#F7FCF8" : "#FAFAFA",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: billing === "annual" ? "#A8D5B5" : "#ECECEC",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#1B5E20" }}>
                  Annual
                </Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginTop: 3 }}>
                  For the everyday home cook · Save ₱238
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1B5E20" }}>₱950</Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginLeft: 2 }}>/yr</Text>
              </View>
            </TouchableOpacity>

            {/* Go Premium button */}
            <TouchableOpacity
              onPress={handleSubscribe}
              activeOpacity={0.85}
              style={{
                backgroundColor: "#C8622A",
                borderRadius: 12,
                paddingVertical: 16,
                alignItems: "center",
                marginTop: 6,
              }}
            >
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>Go Premium</Text>
            </TouchableOpacity>

            {/* Footer */}
            <View style={{ alignItems: "center", marginTop: 4, gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons name="lock-closed-outline" size={13} color="#9CA3AF" />
                <Text style={{ fontSize: 14, color: "#9CA3AF" }}>Secure SSL Checkout</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 24 }}>
                <TouchableOpacity>
                  <Text style={{ fontSize: 14, color: "#9CA3AF" }}>Restore Purchase</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text style={{ fontSize: 14, color: "#9CA3AF" }}>Terms</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text style={{ fontSize: 14, color: "#9CA3AF" }}>Privacy</Text>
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

function ProScreen({ onBack, isActive, navigation }: { onBack: () => void; isActive: boolean; navigation: Nav }) {
  const [billing, setBilling] = useState<BillingPeriod>("annual");

  const handleSubscribe = () => {
    const amount = billing === "monthly" ? 149 : 1440;
    navigation.navigate("GCashPayment", { plan: "pro", billing, amount });
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center justify-between px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={onBack}>
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text className="font-bold text-[#194132]" style={{ fontSize: 21 }}>
          Pro
        </Text>
        <View style={{ width: 26 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48, paddingTop: 16 }}>
        {/* Icon + heading */}
        <View className="items-center px-6 mt-6 mb-8">
          <View className="w-20 h-20 rounded-full bg-[#FFF4EE] items-center justify-center mb-6">
            <Ionicons name="star-outline" size={38} color="#E8763A" />
          </View>
          <Text className="text-3xl font-extrabold text-gray-900 text-center leading-tight mb-3">
            Unlock Full Flavors
          </Text>
          <Text className="text-base text-gray-400 text-center leading-6">
            Elevate your Filipino cooking journey{"\n"}with exclusive Pro features.
          </Text>
        </View>

        {/* Features */}
        <View className="px-5">
          <Text className="text-sm font-bold text-[#2D7A4F] tracking-widest mb-5">
            EVERYTHING IN BASIC, PLUS:
          </Text>
          <View className="gap-5">
            {PRO_FEATURES.map((f, i) => (
              <View key={i} className="flex-row items-center">
                <View className="w-9 h-9 rounded-full bg-[#EAF4EF] items-center justify-center mr-4 shrink-0">
                  <Ionicons name={f.icon} size={18} color="#194132" />
                </View>
                <Text className="flex-1 text-base text-gray-700 leading-6">{f.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Pricing */}
        {isActive ? (
          <View className="mx-5 mt-8 bg-[#EAF4EF] rounded-2xl p-5 items-center">
            <Ionicons name="checkmark-circle" size={30} color="#194132" />
            <Text className="text-base font-semibold text-[#194132] mt-2">
              You are on the Pro Plan
            </Text>
            <Text className="text-sm text-gray-500 mt-1 text-center">
              You already enjoy all these features.
            </Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: 20, marginTop: 32, gap: 10 }}>
            {/* Monthly */}
            <TouchableOpacity
              onPress={() => setBilling("monthly")}
              activeOpacity={0.85}
              style={{
                backgroundColor: billing === "monthly" ? "#F7FCF8" : "#FAFAFA",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: billing === "monthly" ? "#A8D5B5" : "#ECECEC",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View>
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#1B5E20" }}>
                  Monthly
                </Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginTop: 3 }}>
                  Essential HAIN access
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1B5E20" }}>₱149</Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginLeft: 2 }}>/mo</Text>
              </View>
            </TouchableOpacity>

            {/* Annual */}
            <TouchableOpacity
              onPress={() => setBilling("annual")}
              activeOpacity={0.85}
              style={{
                backgroundColor: billing === "annual" ? "#F7FCF8" : "#FAFAFA",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: billing === "annual" ? "#A8D5B5" : "#ECECEC",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#1B5E20" }}>
                  Annual
                </Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginTop: 3 }}>
                  Unlimited cooking, all year long · Save ₱348
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1B5E20" }}>₱1440</Text>
                <Text style={{ fontSize: 14, color: "#2D7A4F", marginLeft: 2 }}>/yr</Text>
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
                <Text className="text-sm text-gray-400">Secure SSL Checkout</Text>
              </View>
              <View className="flex-row items-center gap-5">
                <TouchableOpacity>
                  <Text className="text-sm text-gray-400">Restore Purchase</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text className="text-sm text-gray-400">Terms</Text>
                </TouchableOpacity>
                <TouchableOpacity>
                  <Text className="text-sm text-gray-400">Privacy</Text>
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

export default function SubscriptionsScreen({ route }: { route?: any }) {
  const navigation = useNavigation<Nav>();
  const { user } = useAuthStore();
  const initialPlan = route?.params?.initialPlan;
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(
    initialPlan === "basic" ? "basic" : initialPlan === "pro" ? "pro" : "main",
  );

  const tier = user?.subscription_tier ?? "free";
  const isBasicActive = tier === "basic";
  // "Active until Oct 30, 2026" under the paid plan the user is on.
  const activeUntil = user?.subscription_expires_at
    ? `Active until ${new Date(user.subscription_expires_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`
    : null;
  const fromHainPlan = !!initialPlan;

  const handleBack = () => {
    if (fromHainPlan) {
      navigation.goBack();
    } else {
      setActiveScreen("main");
    }
  };

  if (activeScreen === "freemium") {
    return <FreemiumScreen onBack={() => setActiveScreen("main")} />;
  }
  if (activeScreen === "basic") {
    return <BasicScreen onBack={handleBack} isActive={isBasicActive} navigation={navigation} />;
  }
  if (activeScreen === "pro") {
    return <ProScreen onBack={handleBack} isActive={tier === "pro"} navigation={navigation} />;
  }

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
          Subscriptions
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <View className="px-4 mt-4">
          {/* Current Plan */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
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
                  <Ionicons name="gift-outline" size={22} color="#194132" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Free Plan</Text>
                  <Text className="text-base text-gray-400 mt-0.5">Basic features included</Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {(tier === "free" || tier === "freemium") && (
                  <View className="bg-[#EAF4EF] px-3 py-1 rounded-full">
                    <Text className="text-sm font-semibold text-[#194132]">Active</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
              </View>
            </TouchableOpacity>
          </View>

          {/* Upgrade */}
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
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
                <View className="w-10 h-10 rounded-full bg-[#FFF4EE] items-center justify-center">
                  <Ionicons name="rocket-outline" size={22} color="#E8763A" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">Basic Plan</Text>
                  <Text className="text-base text-gray-400 mt-0.5">
                    {isBasicActive && activeUntil ? activeUntil : "Enhanced features · ₱99/mo"}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {isBasicActive && (
                  <View className="bg-[#EAF4EF] px-3 py-1 rounded-full">
                    <Text className="text-sm font-semibold text-[#194132]">Active</Text>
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
                  <Ionicons name="diamond-outline" size={22} color="#E8763A" />
                </View>
                <View className="ml-4">
                  <Text className="text-base font-semibold text-gray-800">HAIN Pro</Text>
                  <Text className="text-base text-gray-400 mt-0.5">
                    {tier === "pro" && activeUntil
                      ? activeUntil
                      : "No ads, unlimited posting, and meal suggestion"}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-2">
                {tier === "pro" && (
                  <View className="bg-[#FFF4EE] px-3 py-1 rounded-full">
                    <Text className="text-sm font-semibold text-[#E8763A]">Active</Text>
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
