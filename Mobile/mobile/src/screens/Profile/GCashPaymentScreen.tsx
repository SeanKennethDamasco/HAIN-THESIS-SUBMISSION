import React, { useState, useEffect, useRef } from "react";
import {
  View,
  TouchableOpacity,
  ActivityIndicator,
  AppState } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ProfileStackParamList } from "../../navigation/types";
import ApiClient from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { hainAlert } from "../../components/hainAlert";

type Nav = NativeStackNavigationProp<ProfileStackParamList>;
type Route = RouteProp<ProfileStackParamList, "GCashPayment">;

type Step = "summary" | "polling" | "success" | "failed";

export default function GCashPaymentScreen() {
  const navigation = useNavigation<Nav>();
  const route      = useRoute<Route>();
  const { plan, billing, amount } = route.params;

  const [step,     setStep]     = useState<Step>("summary");
  const [creating, setCreating] = useState(false);

  const sourceIdRef = useRef<string | null>(null);
  const loadUser    = useAuthStore((s) => s.loadUser);

  const planLabel    = plan === "basic" ? "Basic" : "HAIN Pro";
  const billingLabel = billing === "monthly" ? "/mo" : "/yr";

  // ── Listen for deep link when browser closes ───────────────────────────────
  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => {
      if (url.includes("payment/success") && sourceIdRef.current) {
        setStep("polling");
        pollStatus(sourceIdRef.current);
      } else if (url.includes("payment/failed")) {
        setStep("failed");
      }
    });

    // Also poll when app comes back to foreground (Android fallback)
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active" && sourceIdRef.current && step === "summary") {
        // Browser was dismissed — start polling
        setStep("polling");
        pollStatus(sourceIdRef.current);
      }
    });

    return () => {
      sub.remove();
      appStateSub.remove();
    };
  }, [step]);

  // ── Create PayMongo source then open system browser ────────────────────────
  const handlePay = async () => {
    setCreating(true);
    try {
      const res = await ApiClient.post<{
        source_id: string;
        checkout_url: string;
      }>("/payment/gcash/create", { plan, billing_period: billing });

      const { source_id, checkout_url } = res.data;
      sourceIdRef.current = source_id;

      // Open checkout — browser auto-closes when it sees mobile:// deep link
      const result = await WebBrowser.openAuthSessionAsync(
        checkout_url,
        "mobile://payment",
        { showInRecents: false },
      );

      setCreating(false);

      if (result.type === "success") {
        const url = result.url;
        if (url.includes("payment/success")) {
          setStep("polling");
          pollStatus(source_id);
        } else {
          setStep("failed");
        }
      } else if (result.type === "cancel" || result.type === "dismiss") {
        // User closed browser manually — poll anyway to check if they paid
        setStep("polling");
        pollStatus(source_id);
      }
    } catch (err: any) {
      setCreating(false);
      const msg = err?.response?.data?.error || "Could not start GCash payment. Try again.";
      hainAlert("Error", msg);
    }
  };

  // ── Poll server until paid / failed ───────────────────────────────────────
  const pollStatus = async (sourceId: string, attempts = 0) => {
    if (attempts > 15) {
      setStep("failed");
      return;
    }
    try {
      const res = await ApiClient.get<{ status: string }>(
        `/payment/gcash/status/${sourceId}`,
      );
      const { status } = res.data;

      if (status === "paid") {
        await loadUser();
        setStep("success");
      } else if (status === "failed" || status === "cancelled") {
        setStep("failed");
      } else {
        setTimeout(() => pollStatus(sourceId, attempts + 1), 2000);
      }
    } catch {
      setTimeout(() => pollStatus(sourceId, attempts + 1), 2000);
    }
  };

  // ── Success ────────────────────────────────────────────────────────────────
  if (step === "success") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: "#f9fafb", alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
        <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: "#EAF4EF", alignItems: "center", justifyContent: "center", marginBottom: 24 }}>
          <Ionicons name="checkmark-circle" size={48} color="#194132" />
        </View>
        <Text style={{ fontSize: 24, fontWeight: "800", color: "#111827", textAlign: "center", marginBottom: 8 }}>
          Payment Successful!
        </Text>
        <Text style={{ fontSize: 15, color: "#6b7280", textAlign: "center", lineHeight: 24, marginBottom: 32 }}>
          Welcome to {planLabel}. Your subscription is now active.
        </Text>
        <TouchableOpacity
          onPress={() => navigation.navigate("Subscriptions", undefined)}
          style={{ backgroundColor: "#194132", borderRadius: 12, paddingVertical: 16, paddingHorizontal: 40 }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>Done</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  // ── Failed ─────────────────────────────────────────────────────────────────
  if (step === "failed") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: "#f9fafb", alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
        <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: "#FEE2E2", alignItems: "center", justifyContent: "center", marginBottom: 24 }}>
          <Ionicons name="close-circle" size={48} color="#DC2626" />
        </View>
        <Text style={{ fontSize: 24, fontWeight: "800", color: "#111827", textAlign: "center", marginBottom: 8 }}>
          Payment Failed
        </Text>
        <Text style={{ fontSize: 15, color: "#6b7280", textAlign: "center", lineHeight: 24, marginBottom: 32 }}>
          Something went wrong or you cancelled. Please try again.
        </Text>
        <TouchableOpacity
          onPress={() => setStep("summary")}
          style={{ backgroundColor: "#194132", borderRadius: 12, paddingVertical: 16, paddingHorizontal: 40 }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>Try Again</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  // ── Polling / Verifying ────────────────────────────────────────────────────
  if (step === "polling") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: "#f9fafb", alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
        <ActivityIndicator size="large" color="#007DFF" style={{ marginBottom: 24 }} />
        <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827", textAlign: "center", marginBottom: 8 }}>
          Verifying Payment...
        </Text>
        <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center" }}>
          Please wait while we confirm your payment.
        </Text>
      </SafeAreaView>
    );
  }

  // ── Summary (default) ──────────────────────────────────────────────────────
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f9fafb" }}>
      <View style={{
        flexDirection: "row", alignItems: "center",
        paddingHorizontal: 16, paddingVertical: 14,
        borderBottomWidth: 1, borderBottomColor: "#e5e7eb",
        backgroundColor: "#f9fafb",
      }}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginRight: 12 }}>
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>Pay with GCash</Text>
      </View>

      <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 32 }}>
        {/* GCash branding */}
        <View style={{ alignItems: "center", marginBottom: 32 }}>
          <View style={{
            width: 72, height: 72, borderRadius: 18,
            backgroundColor: "#007DFF",
            alignItems: "center", justifyContent: "center", marginBottom: 16,
          }}>
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 32 }}>G</Text>
          </View>
          <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827", marginBottom: 8 }}>
            GCash Payment
          </Text>
          <Text style={{ fontSize: 14, color: "#6b7280", textAlign: "center", lineHeight: 22 }}>
            You'll be redirected to GCash{"\n"}to authorize your payment.
          </Text>
        </View>

        {/* Order summary */}
        <View style={{
          backgroundColor: "#fff", borderRadius: 16, padding: 20,
          marginBottom: 24, borderWidth: 1, borderColor: "#e5e7eb",
        }}>
          <Text style={{ fontSize: 11, fontWeight: "700", color: "#9CA3AF", letterSpacing: 1, marginBottom: 16 }}>
            ORDER SUMMARY
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 10 }}>
            <Text style={{ fontSize: 14, color: "#6b7280" }}>Plan</Text>
            <Text style={{ fontSize: 14, fontWeight: "600", color: "#111827" }}>{planLabel}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 10 }}>
            <Text style={{ fontSize: 14, color: "#6b7280" }}>Billing</Text>
            <Text style={{ fontSize: 14, fontWeight: "600", color: "#111827" }}>
              {billing === "monthly" ? "Monthly" : "Annual"}
            </Text>
          </View>
          <View style={{ height: 1, backgroundColor: "#f3f4f6", marginVertical: 12 }} />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>Total</Text>
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#007DFF" }}>
              ₱{amount.toLocaleString()}{billingLabel}
            </Text>
          </View>
        </View>

        {/* Pay button */}
        <TouchableOpacity
          onPress={handlePay}
          disabled={creating}
          activeOpacity={0.85}
          style={{
            backgroundColor: creating ? "#D1D5DB" : "#007DFF",
            borderRadius: 12, paddingVertical: 16, alignItems: "center",
          }}
        >
          {creating ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>
              Pay with GCash
            </Text>
          )}
        </TouchableOpacity>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 16, gap: 6 }}>
          <Ionicons name="lock-closed-outline" size={13} color="#9CA3AF" />
          <Text style={{ fontSize: 13, color: "#9CA3AF" }}>Secured by PayMongo · GCash</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
