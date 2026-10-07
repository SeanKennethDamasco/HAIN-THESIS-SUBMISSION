import React, { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import Text from "../../components/Text";
import SheetModal, { SheetSlide } from "../../components/SheetModal";
import ApiClient from "../../api/client";
import { useTheme } from "../../hooks/useTheme";
import { getApiErrorMessage } from "../../api/errorMessage";

type TransactionStatus = "paid" | "pending" | "failed" | "cancelled" | "not_completed";

type Transaction = {
  id: number;
  plan: string;
  billing_period: "monthly" | "annual" | string;
  amount: number;
  currency: string;
  method: string;
  status: TransactionStatus;
  reference: string;
  created_at: string;
  paid_at: string | null;
};

type BillingHistory = {
  plan: { tier: string; expires_at: string | null };
  transactions: Transaction[];
};

const BRAND = "#194132";

const STATUS: Record<TransactionStatus, { label: string; color: string; bg: string; bgDark: string }> = {
  paid: { label: "Paid", color: "#15803d", bg: "#dcfce7", bgDark: "#14321f" },
  pending: { label: "Pending", color: "#b45309", bg: "#fef3c7", bgDark: "#3a2a10" },
  failed: { label: "Failed", color: "#b91c1c", bg: "#fee2e2", bgDark: "#3a1414" },
  cancelled: { label: "Cancelled", color: "#6b7280", bg: "#f3f4f6", bgDark: "#2c2c2e" },
  not_completed: { label: "Not completed", color: "#6b7280", bg: "#f3f4f6", bgDark: "#2c2c2e" },
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const planName = (plan: string) => `HAIN ${capitalize(plan === "premium" ? "pro" : plan)}`;
const periodName = (period: string) => (period === "annual" ? "Annual" : "Monthly");
const peso = (amount: number) =>
  `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Every payment the user has made for a HAIN plan, newest first. */
export default function BillingHistoryScreen() {
  const navigation = useNavigation();
  const theme = useTheme();
  const hairline = theme.isDark ? "#2c2c2e" : "#ECEEF0";

  const [data, setData] = useState<BillingHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await ApiClient.get<BillingHistory>("/payment/history");
      setData(response.data);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, "Could not load your billing history."));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Reload whenever the screen opens (e.g. right after paying).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const totalPaid = (data?.transactions ?? [])
    .filter((t) => t.status === "paid")
    .reduce((sum, t) => sum + t.amount, 0);

  const tier = data?.plan.tier ?? "free";
  const isPaidPlan = tier !== "free";

  const copyReference = async (reference: string) => {
    try {
      await Clipboard.setStringAsync(reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable — the reference is still shown on screen.
    }
  };

  const Header = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: 52,
        paddingHorizontal: 12,
        borderBottomWidth: 1,
        borderBottomColor: hairline,
      }}
    >
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={{ padding: 4 }}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Ionicons name="chevron-back" size={26} color={theme.text} />
      </TouchableOpacity>
      <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }} pointerEvents="none">
        <Text style={{ fontSize: 17, fontWeight: "700", color: theme.text }}>Billing history</Text>
      </View>
    </View>
  );

  const Summary = data ? (
    <View style={{ paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 }}>
      <View
        style={{
          borderRadius: 16,
          padding: 16,
          backgroundColor: BRAND,
        }}
      >
        <Text style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", fontWeight: "600" }}>Current plan</Text>
        <Text style={{ fontSize: 22, fontWeight: "800", color: "#fff", marginTop: 4 }}>
          {isPaidPlan ? planName(tier) : "Free plan"}
        </Text>
        <Text style={{ fontSize: 14, color: "rgba(255,255,255,0.85)", marginTop: 4 }}>
          {isPaidPlan
            ? data.plan.expires_at
              ? `Active until ${formatDate(data.plan.expires_at)}`
              : "Active"
            : "Upgrade anytime for unlimited features"}
        </Text>
        {totalPaid > 0 && (
          <View
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTopWidth: 1,
              borderTopColor: "rgba(255,255,255,0.15)",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ fontSize: 13, color: "rgba(255,255,255,0.7)" }}>Total paid</Text>
            <Text style={{ fontSize: 14, fontWeight: "700", color: "#fff", fontVariant: ["tabular-nums"] }}>
              {peso(totalPaid)}
            </Text>
          </View>
        )}
      </View>

      {data.transactions.length > 0 && (
        <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textMuted, marginTop: 24, marginBottom: 6 }}>
          Transactions
        </Text>
      )}
    </View>
  ) : null;

  const renderItem = ({ item, index }: { item: Transaction; index: number }) => {
    const status = STATUS[item.status] ?? STATUS.pending;
    const isLast = index === (data?.transactions.length ?? 0) - 1;
    return (
      <TouchableOpacity
        onPress={() => setSelected(item)}
        activeOpacity={0.7}
        style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14 }}
        accessibilityRole="button"
        accessibilityLabel={`${planName(item.plan)} ${periodName(item.billing_period)}, ${peso(item.amount)}, ${status.label}`}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: theme.isDark ? "#1a3329" : "#EAF3EE",
            alignItems: "center",
            justifyContent: "center",
            marginRight: 12,
          }}
        >
          <Ionicons name="receipt-outline" size={20} color={theme.isDark ? "#9bbaa9" : BRAND} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: theme.text }}>
            {planName(item.plan)} · {periodName(item.billing_period)}
          </Text>
          <Text style={{ fontSize: 13, color: theme.textMuted, marginTop: 2 }}>
            {formatDate(item.created_at)} · {item.method}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Text
            style={{
              fontSize: 15,
              fontWeight: "700",
              color: item.status === "paid" ? theme.text : theme.textMuted,
              fontVariant: ["tabular-nums"],
              textDecorationLine: item.status === "paid" ? "none" : "line-through",
            }}
          >
            {peso(item.amount)}
          </Text>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 999,
              backgroundColor: theme.isDark ? status.bgDark : status.bg,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: status.color }}>{status.label}</Text>
          </View>
        </View>
        {!isLast && (
          <View
            style={{ position: "absolute", left: 68, right: 0, bottom: 0, height: 1, backgroundColor: hairline }}
          />
        )}
      </TouchableOpacity>
    );
  };

  const Empty = !isLoading ? (
    <View style={{ alignItems: "center", paddingTop: 48, paddingHorizontal: 40 }}>
      <Ionicons
        name={error ? "cloud-offline-outline" : "receipt-outline"}
        size={44}
        color={theme.textFaint}
      />
      <Text style={{ fontSize: 17, fontWeight: "700", color: theme.text, marginTop: 14, textAlign: "center" }}>
        {error ? "Couldn't load billing history" : "No payments yet"}
      </Text>
      <Text style={{ fontSize: 14, color: theme.textMuted, marginTop: 6, textAlign: "center", lineHeight: 20 }}>
        {error ?? "When you pay for a HAIN plan, your receipts will show up here."}
      </Text>
      {error && (
        <TouchableOpacity
          onPress={() => {
            setIsLoading(true);
            load();
          }}
          style={{ marginTop: 16, paddingHorizontal: 20, height: 40, borderRadius: 20, backgroundColor: BRAND, justifyContent: "center" }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>Try again</Text>
        </TouchableOpacity>
      )}
    </View>
  ) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top"]}>
      {Header}
      {isLoading && !data ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="large" color={BRAND} />
        </View>
      ) : (
        <FlatList
          data={data?.transactions ?? []}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          ListHeaderComponent={Summary}
          ListEmptyComponent={Empty}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => {
                setIsRefreshing(true);
                load();
              }}
              colors={[BRAND]}
              tintColor={BRAND}
            />
          }
          ListFooterComponent={
            data && data.transactions.length > 0 ? (
              <Text style={{ fontSize: 12, color: theme.textFaint, textAlign: "center", marginTop: 20, paddingHorizontal: 32, lineHeight: 17 }}>
                Payments are processed securely by PayMongo. Contact support with the reference number if
                something looks wrong.
              </Text>
            ) : null
          }
        />
      )}

      {/* Receipt */}
      <SheetModal visible={!!selected} animationType="slide" transparent onRequestClose={() => setSelected(null)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} activeOpacity={1} onPress={() => setSelected(null)}>
          <SheetSlide
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: theme.bgCard,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              paddingBottom: 36,
            }}
          >
            {selected && (
              <TouchableOpacity activeOpacity={1}>
                <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: hairline, alignSelf: "center", marginTop: 10 }} />
                <View style={{ alignItems: "center", paddingTop: 18, paddingBottom: 16 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: theme.textMuted }}>Receipt</Text>
                  <Text style={{ fontSize: 30, fontWeight: "800", color: theme.text, marginTop: 4, fontVariant: ["tabular-nums"] }}>
                    {peso(selected.amount)}
                  </Text>
                  <View
                    style={{
                      marginTop: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: theme.isDark ? STATUS[selected.status].bgDark : STATUS[selected.status].bg,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "700", color: STATUS[selected.status].color }}>
                      {STATUS[selected.status].label}
                    </Text>
                  </View>
                </View>

                <View style={{ borderTopWidth: 1, borderTopColor: hairline }}>
                  {[
                    ["Plan", `${planName(selected.plan)} · ${periodName(selected.billing_period)}`],
                    ["Payment method", selected.method],
                    ["Date", formatDateTime(selected.created_at)],
                    ...(selected.paid_at ? [["Paid on", formatDateTime(selected.paid_at)]] : []),
                  ].map(([label, value]) => (
                    <View
                      key={label}
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        paddingHorizontal: 20,
                        paddingVertical: 13,
                        borderBottomWidth: 1,
                        borderBottomColor: hairline,
                      }}
                    >
                      <Text style={{ fontSize: 14, color: theme.textMuted }}>{label}</Text>
                      <Text style={{ fontSize: 14, fontWeight: "600", color: theme.text }}>{value}</Text>
                    </View>
                  ))}
                  <TouchableOpacity
                    onPress={() => copyReference(selected.reference)}
                    style={{ paddingHorizontal: 20, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: hairline }}
                    accessibilityRole="button"
                    accessibilityLabel="Copy reference number"
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ fontSize: 14, color: theme.textMuted }}>Reference</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.isDark ? "#9bbaa9" : BRAND }}>
                          {copied ? "Copied" : "Copy"}
                        </Text>
                        <Ionicons name={copied ? "checkmark" : "copy-outline"} size={15} color={theme.isDark ? "#9bbaa9" : BRAND} />
                      </View>
                    </View>
                    <Text selectable style={{ fontSize: 13, color: theme.text, marginTop: 4 }} numberOfLines={1}>
                      {selected.reference}
                    </Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            )}
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>
    </SafeAreaView>
  );
}
