import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  View,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ProfileStackParamList } from "../../navigation/types";

type Nav = NativeStackNavigationProp<ProfileStackParamList>;

type PlanKey = "free" | "basic" | "pro";
type BillingPeriod = "monthly" | "annual";

// ─── Freemium features ────────────────────────────────────────────────────────

const FREEMIUM_FEATURES = [
  { icon: "newspaper-outline" as const,           text: "Post, browse and interact on the newsfeed (with ads)" },
  { icon: "file-tray-outline" as const,           text: "Store up to 30 pantry ingredients" },
  { icon: "flash-outline" as const,               text: "Get AI recipe suggestions (10x per week)" },
  { icon: "search-outline" as const,              text: "Search and browse recipes (top 20 results)" },
  { icon: "document-text-outline" as const,       text: "View unlimited cooking instructions" },
  { icon: "swap-horizontal-outline" as const,     text: "Suggest ingredient substitutions (3 per recipe)" },
  { icon: "cart-outline" as const,                text: "Manage your grocery list (up to 50 items across 5 folders)" },
  { icon: "chatbubble-ellipses-outline" as const, text: "Talk or chat with Ino, your cooking assistant (5 prompts per day)" },
  { icon: "calendar-outline" as const,            text: "Plan your meals manually (no limits)" },
  { icon: "calendar-clear-outline" as const,      text: "Generate AI-based meal plans (3 per week)" },
  { icon: "restaurant-outline" as const,          text: "Assign 1 dish per meal slot" },
  { icon: "journal-outline" as const,             text: "Log up to 5 food entries per day" },
  { icon: "bookmark-outline" as const,            text: "Save up to 15 recipes across 5 folders" },
  { icon: "shield-checkmark-outline" as const,    text: "Set unlimited allergen and dietary preferences" },
];

const BASIC_FEATURES = [
  { icon: "ban-outline" as const,                 text: "Browse an ad-free newsfeed" },
  { icon: "file-tray-outline" as const,           text: "Store up to 75 pantry ingredients" },
  { icon: "flash-outline" as const,               text: "Get AI recipe suggestions (50x per week)" },
  { icon: "search-outline" as const,              text: "Search and browse every recipe (unlimited results)" },
  { icon: "swap-horizontal-outline" as const,     text: "Suggest ingredient substitutions (10 per recipe)" },
  { icon: "cart-outline" as const,                text: "Manage unlimited grocery items across 20 folders" },
  { icon: "chatbubble-ellipses-outline" as const, text: "Chat with your cooking assistant (100 queries per week)" },
  { icon: "calendar-outline" as const,            text: "Plan meals manually or with AI (both unlimited)" },
  { icon: "restaurant-outline" as const,          text: "Assign up to 7 dishes per meal slot with rearranging" },
  { icon: "journal-outline" as const,             text: "Log up to 15 food entries per day" },
  { icon: "bookmark-outline" as const,            text: "Save up to 75 recipes across 20 folders" },
];

const PRO_FEATURES = [
  { icon: "file-tray-outline" as const,           text: "Unlimited pantry storage" },
  { icon: "flash-outline" as const,               text: "Unlimited AI recipe suggestions" },
  { icon: "swap-horizontal-outline" as const,     text: "Unlimited ingredient substitutions" },
  { icon: "cart-outline" as const,                text: "Unlimited grocery items and folders" },
  { icon: "chatbubble-ellipses-outline" as const, text: "Unlimited cooking assistant queries" },
  { icon: "restaurant-outline" as const,          text: "Assign unlimited dishes per meal slot with rearranging" },
  { icon: "journal-outline" as const,             text: "Unlimited food log entries" },
  { icon: "bookmark-outline" as const,            text: "Save unlimited recipes across unlimited folders" },
];

// ─── Plans ────────────────────────────────────────────────────────────────────

const PLANS: {
  key: PlanKey;
  name: string;
  blurb: string;
  monthly: number;
  annual: number;
  listTitle: string;
  features: { text: string }[];
}[] = [
  {
    key: "free",
    name: "Freemium",
    blurb: "Discover recipes, plan meals and start your pantry — free forever.",
    monthly: 0,
    annual: 0,
    listTitle: "Get started with",
    features: FREEMIUM_FEATURES,
  },
  {
    key: "basic",
    name: "Basic",
    blurb: "For the everyday home cook. No ads, more AI help, more room to save.",
    monthly: 99,
    annual: 950,
    listTitle: "Everything in Freemium, plus",
    features: BASIC_FEATURES,
  },
  {
    key: "pro",
    name: "Pro",
    blurb: "Unlimited cooking, all year long. Every feature, no ads.",
    monthly: 149,
    annual: 1440,
    listTitle: "Everything in Basic, plus",
    features: PRO_FEATURES,
  },
];

const INK = "#0f172a";
const BRAND = "#194132";
const VISIBLE_FEATURES = 6;

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function SubscriptionsScreen({ route }: { route?: any }) {
  const navigation = useNavigation<Nav>();
  const { user } = useAuthStore();
  const initialPlan: PlanKey | undefined =
    route?.params?.initialPlan === "basic" || route?.params?.initialPlan === "pro"
      ? route.params.initialPlan
      : undefined;

  const [billing, setBilling] = useState<BillingPeriod>("annual");
  // Sliding pill behind Monthly / Yearly + a soft fade of the prices.
  const [optLayout, setOptLayout] = useState<Record<BillingPeriod, { x: number; w: number } | undefined>>({
    monthly: undefined,
    annual: undefined,
  });
  const slide = useRef(new Animated.Value(1)).current; // 0 = monthly, 1 = yearly
  const priceFade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.spring(slide, {
      toValue: billing === "annual" ? 1 : 0,
      useNativeDriver: false,
      damping: 18,
      stiffness: 180,
      mass: 0.9,
    }).start();
    priceFade.setValue(0.25);
    Animated.timing(priceFade, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [billing, slide, priceFade]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef<Record<string, number>>({});
  const scrolledToInitial = useRef(false);

  const rawTier = user?.subscription_tier ?? "free";
  const tier: PlanKey = rawTier === "basic" || rawTier === "pro" ? rawTier : "free";
  const activeUntil = user?.subscription_expires_at
    ? new Date(user.subscription_expires_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;
  const rank = { free: 0, basic: 1, pro: 2 } as const;

  const subscribe = (plan: PlanKey) => {
    const p = PLANS.find((x) => x.key === plan)!;
    const amount = billing === "monthly" ? p.monthly : p.annual;
    navigation.navigate("GCashPayment" as any, { plan, billing, amount } as any);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f4f4f5" }} edges={["top"]}>
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={styles.backBtn}>
          <Ionicons name="chevron-back" size={20} color={INK} />
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 48 }}
      >
        {/* Hero */}
        <View style={{ alignItems: "center", marginTop: 4, marginBottom: 22 }}>
          <Text style={styles.title}>Cook more,{"\n"}for less</Text>
          <Text style={{ fontSize: 14.5, color: "#71717a", textAlign: "center", marginTop: 8, lineHeight: 21 }}>
            Start free. Upgrade when your kitchen needs more.
          </Text>

          {/* Billing */}
          <View style={styles.billing}>
            {optLayout.monthly && optLayout.annual && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.billingOptOn,
                  {
                    position: "absolute",
                    top: 4,
                    bottom: 4,
                    borderRadius: 999,
                    left: slide.interpolate({ inputRange: [0, 1], outputRange: [optLayout.monthly.x, optLayout.annual.x] }),
                    width: slide.interpolate({ inputRange: [0, 1], outputRange: [optLayout.monthly.w, optLayout.annual.w] }),
                  },
                ]}
              />
            )}
            {(["monthly", "annual"] as const).map((b) => {
              const on = billing === b;
              return (
                <TouchableOpacity
                  key={b}
                  onPress={() => setBilling(b)}
                  activeOpacity={0.85}
                  onLayout={(e) => {
                    const { x, width } = e.nativeEvent.layout;
                    setOptLayout((prev) => ({ ...prev, [b]: { x, w: width } }));
                  }}
                  style={[styles.billingOpt, on && !optLayout[b] && styles.billingOptOn]}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: on ? INK : "#71717a" }}>
                    {b === "monthly" ? "Monthly" : "Yearly"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Plan cards */}
        {PLANS.map((plan) => {
          const isCurrent = tier === plan.key;
          const isPro = plan.key === "pro";
          const price = billing === "monthly" ? plan.monthly : plan.annual;
          const showAll = !!expanded[plan.key];
          const visible = showAll ? plan.features : plan.features.slice(0, VISIBLE_FEATURES);
          const included = rank[plan.key] < rank[tier];

          return (
            <View
              key={plan.key}
              style={styles.planShell}
              onLayout={(e) => {
                // Read the position now — the event object is cleared before
                // the delayed scroll runs.
                const y = e.nativeEvent.layout.y;
                cardY.current[plan.key] = y;
                if (initialPlan === plan.key && !scrolledToInitial.current) {
                  scrolledToInitial.current = true;
                  setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true }), 250);
                }
              }}
            >
              {/* Top card */}
              <View style={[styles.planCard, isPro && styles.planCardPro]}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={styles.planName}>{plan.name}</Text>
                  {isPro && !isCurrent && (
                    <View style={styles.popular}>
                      <Text style={{ fontSize: 11, fontWeight: "800", color: "#fff" }}>MOST POPULAR</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.planBlurb}>{plan.blurb}</Text>

                <Animated.View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 14, opacity: priceFade }}>
                  {price === 0 ? (
                    <Text style={styles.price}>Free</Text>
                  ) : (
                    <>
                      <Text style={styles.price}>₱{price.toLocaleString()}</Text>
                      <Text style={styles.per}> /{billing === "monthly" ? "month" : "year"}</Text>
                    </>
                  )}
                </Animated.View>
                {price > 0 && billing === "annual" && (
                  <Text style={{ fontSize: 12.5, color: "#71717a", marginTop: 2 }}>
                    ≈ ₱{Math.round(plan.annual / 12)}/month · save ₱{plan.monthly * 12 - plan.annual}
                  </Text>
                )}
                {isCurrent && activeUntil && plan.key !== "free" && (
                  <Text style={{ fontSize: 12.5, color: BRAND, marginTop: 4, fontWeight: "600" }}>
                    Active until {activeUntil}
                  </Text>
                )}

                {/* CTA */}
                {isCurrent || included || plan.key === "free" ? (
                  <View style={[styles.cta, styles.ctaMuted]}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#71717a" }}>
                      {isCurrent ? "Current plan" : "Included"}
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => subscribe(plan.key)}
                    activeOpacity={0.85}
                    style={[styles.cta, isPro ? styles.ctaDark : styles.ctaLight]}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: isPro ? "#fff" : INK }}>
                      {isPro ? "Go Pro" : "Get Basic"}
                    </Text>
                    <Ionicons name="arrow-forward" size={17} color={isPro ? "#fff" : INK} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Features */}
              <View style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18 }}>
                <Text style={styles.listTitle}>{plan.listTitle.toUpperCase()}</Text>
                {visible.map((f, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 12 }}>
                    <View style={[styles.check, isPro && { backgroundColor: BRAND }]}>
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    </View>
                    <Text style={{ flex: 1, fontSize: 14.5, color: "#27272a", lineHeight: 21 }}>{f.text}</Text>
                  </View>
                ))}
                {plan.features.length > VISIBLE_FEATURES && (
                  <TouchableOpacity
                    onPress={() => setExpanded((e) => ({ ...e, [plan.key]: !showAll }))}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 14 }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: INK }}>
                      {showAll ? "Show less" : `See all ${plan.features.length} features`}
                    </Text>
                    <Ionicons name={showAll ? "chevron-up" : "chevron-down"} size={15} color={INK} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}

        <Text style={{ fontSize: 12, color: "#a1a1aa", textAlign: "center", marginTop: 6, lineHeight: 18 }}>
          Paid securely with GCash. Your plan stays active until the end of the billing period.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = {
  backBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: "#fff",
    alignItems: "center" as const, justifyContent: "center" as const,
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  eyebrow: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 6,
    backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  title: {
    fontSize: 34, lineHeight: 40, fontWeight: "800" as const, color: INK,
    textAlign: "center" as const, marginTop: 6, letterSpacing: -0.5,
  },
  billing: {
    flexDirection: "row" as const, marginTop: 20, backgroundColor: "#e4e4e7",
    borderRadius: 999, padding: 4,
  },
  billingOpt: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 6,
    paddingHorizontal: 18, paddingVertical: 9, borderRadius: 999,
  },
  billingOptOn: {
    backgroundColor: "#fff",
    shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  saveTag: { backgroundColor: "#dcfce7", borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  planShell: {
    backgroundColor: "#ececee", borderRadius: 26, padding: 6, marginBottom: 18,
  },
  planCard: {
    backgroundColor: "#fafafa", borderRadius: 22, padding: 18,
    borderWidth: 1, borderColor: "#ffffff",
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  planCardPro: {
    backgroundColor: "#fff",
    shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  planName: { fontSize: 22, fontWeight: "700" as const, color: INK },
  planBlurb: { fontSize: 13.5, color: "#52525b", lineHeight: 20, marginTop: 6 },
  price: { fontSize: 36, fontWeight: "800" as const, color: INK, letterSpacing: -0.5 },
  per: { fontSize: 15, color: "#52525b", marginBottom: 6 },
  popular: { backgroundColor: BRAND, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  currentTag: {
    flexDirection: "row" as const, alignItems: "center" as const, gap: 4,
    backgroundColor: "#E3F3EC", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4,
  },
  cta: {
    marginTop: 16, height: 50, borderRadius: 25,
    flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 8,
  },
  ctaDark: {
    backgroundColor: INK,
    shadowColor: INK, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  ctaLight: { backgroundColor: "#ececee" },
  ctaMuted: { backgroundColor: "#f4f4f5" },
  listTitle: { fontSize: 11.5, fontWeight: "700" as const, color: "#71717a", letterSpacing: 0.8 },
  check: {
    width: 20, height: 20, borderRadius: 10, backgroundColor: INK, marginRight: 10, marginTop: 1,
    alignItems: "center" as const, justifyContent: "center" as const,
  },
};
