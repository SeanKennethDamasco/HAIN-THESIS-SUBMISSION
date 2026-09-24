import React, { useState, useEffect, useRef } from "react";
import {
  View,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
  ScrollView,
  Modal,
  Animated,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";
import { StyleSheet } from "react-native";
import ApiClient from "../../api/client";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import type { AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { usePantryStore } from "../../store/pantryStore";

const BRAND_GREEN = "#194132";
const BRAND_BG = "#EEF8F5";
const ORANGE = "#E8763A";

type RouteProps = RouteProp<RootStackParamList, "CookingAssistant">;


function parseStep(raw: string): { label: string; content: string } {
  const match = raw.match(/^Step\s*(\d+)\s*:\s*(.+)$/is);
  if (match) return { label: `Step ${match[1]}`, content: match[2].trim() };
  return { label: "", content: raw.trim() };
}

function parseTimerSeconds(text: string): number | null {
  const match = text.match(
    /(\d+)(?:\s*[-–to]+\s*\d+)?\s*(hour|hr|minute|min|second|sec)s?/i,
  );
  if (!match) return null;
  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (unit.startsWith("hour") || unit === "hr") return value * 3600;
  if (unit.startsWith("min")) return value * 60;
  return value;
}

function formatTime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0)
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const CookingAssistantScreen = () => {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const { name, instructions, food_image, matched_ingredients, missing_ingredients, ingredients, servings } = params ?? {};

  const [currentStep, setCurrentStep] = useState(0);
  const [tipsCache, setTipsCache] = useState<Record<number, string>>({});
  const [tipLoading, setTipLoading] = useState(false);
  const [showDoneModal, setShowDoneModal] = useState(false);
  const [doneStep, setDoneStep] = useState<"complete" | "pantry">("complete");
  const [selectedToRemove, setSelectedToRemove] = useState<Set<string>>(new Set());
  const [removingFromPantry, setRemovingFromPantry] = useState(false);
  const { items: pantryItems, removeItem: removePantryItem } = usePantryStore();

  // ── Timer state ──────────────────────────────────────────────────────────
  const [timerTotal, setTimerTotal] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerDone, setTimerDone] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const alarmSoundRef = useRef<AudioPlayer | null>(null);

  // ── Play alarm when timer finishes ──────────────────────────────────────
  useEffect(() => {
    if (!timerDone) return;
    let cancelled = false;
    const playAlarm = async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true });
        const player = createAudioPlayer(require("../../../assets/sounds/metallic_clink_notif_sound.mp3"));
        if (cancelled) { player.remove(); return; }
        player.loop = true;
        player.play();
        alarmSoundRef.current = player;
      } catch {}
      // Haptic pulse
      for (let i = 0; i < 4; i++) {
        if (cancelled) break;
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        await new Promise((r) => setTimeout(r, 600));
      }
    };
    playAlarm();
    return () => {
      cancelled = true;
      try { alarmSoundRef.current?.pause(); alarmSoundRef.current?.remove(); } catch {}
      alarmSoundRef.current = null;
    };
  }, [timerDone]);

  // ─────────────────────────────────────────────────────────────────────────

  const steps      = (instructions || []).map(parseStep);
  const totalSteps = steps.length;
  const current = steps[currentStep] ?? null;

  // ── Fetch cooking tip via server ─────────────────────────────────────────
  const fetchTip = async (stepIndex: number) => {
    if (tipsCache[stepIndex] !== undefined) return;
    const step = steps[stepIndex];
    if (!step) return;
    setTipLoading(true);
    try {
      const response = await ApiClient.post<{ tip: string }>("/ino/tip", {
        recipeName: name,
        stepText: step.content,
        ingredients: matched_ingredients || [],
      });
      const tip = response.data.tip ?? "";
      setTipsCache((prev) => ({ ...prev, [stepIndex]: tip }));
    } catch {
      setTipsCache((prev) => ({ ...prev, [stepIndex]: "" }));
    } finally {
      setTipLoading(false);
    }
  };

  // ── Fetch YouTube video ───────────────────────────────────────────────────
  useEffect(() => {
    fetchTip(currentStep);
  }, [currentStep]);

  // ── Timer: parse on step change ──────────────────────────────────────────
  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setTimerRunning(false);
    setTimerDone(false);
    if (current) {
      const secs = parseTimerSeconds(current.content);
      setTimerTotal(secs);
      setTimeLeft(secs ?? 0);
    }
  }, [currentStep]);

  // ── Timer: tick ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (timerRunning) {
      intervalRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(intervalRef.current!);
            intervalRef.current = null;
            setTimerRunning(false);
            setTimerDone(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [timerRunning]);

  const resetTimer = () => {
    try { alarmSoundRef.current?.pause(); alarmSoundRef.current?.remove(); } catch {}
    alarmSoundRef.current = null;
    setTimerRunning(false);
    setTimerDone(false);
    setTimeLeft(timerTotal ?? 0);
  };

  const goNext = () => {
    if (currentStep < totalSteps - 1) setCurrentStep((s) => s + 1);
    else setShowDoneModal(true);
  };
  const goPrev = () => {
    if (currentStep > 0) setCurrentStep((s) => s - 1);
  };

  const currentTip = tipsCache[currentStep];
  const isTipLoading = tipLoading && currentTip === undefined;

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <View style={{ flex: 1, backgroundColor: BRAND_BG }}>
      <StatusBar barStyle="dark-content" backgroundColor={BRAND_BG} />
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>

        {/* ── Header ── */}
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: "white", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 4, elevation: 2 }}
          >
            <Ionicons name="chevron-back" size={20} color="#374151" />
          </TouchableOpacity>

          <Text style={{ flex: 1, textAlign: "center", fontSize: 18, fontWeight: "700", color: "#111827", marginHorizontal: 8 }} numberOfLines={1}>
            {name}
          </Text>

          <TouchableOpacity
            onPress={() =>
              (navigation as any).navigate("InoAssistant", {
                name,
                food_image,
                currentStep,
                instructions: instructions || [],
                matched_ingredients: matched_ingredients || [],
                missing_ingredients: missing_ingredients || [],
                ingredients: ingredients || [],
                servings: servings ?? 4,
              })
            }
            activeOpacity={0.85}
            style={{
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: "#194132",
              borderRadius: 24,
              paddingVertical: 9,
              paddingHorizontal: 14,
              gap: 7,
            }}
          >
            <Image
              source={require("../../../assets/images/ino.png")}
              style={{ width: 30, height: 30 }}
              resizeMode="contain"
            />
            <Text style={{ color: "#fff", fontSize: 14, fontWeight: "700" }}>Ask Ino</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
        >
          {/* ── Food image ── */}
          <View style={{ marginHorizontal: 16, borderRadius: 20, overflow: "hidden", height: 220, backgroundColor: "#d1fae5" }}>
            {food_image ? (
              <Image source={{ uri: food_image }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
            ) : (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="restaurant-outline" size={56} color={BRAND_GREEN} />
              </View>
            )}
          </View>

          {/* ── Instructions heading ── */}
          <Text style={{ color: BRAND_GREEN, fontSize: 22, fontWeight: "800", marginHorizontal: 16, marginTop: 20, marginBottom: 12 }}>
            Instructions
          </Text>

          {/* ── Step card ── */}
          {current ? (
            <View style={{ marginHorizontal: 16, backgroundColor: "white", borderRadius: 20, padding: 20, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 }}>

              {/* Step title */}
              {current.label ? (
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827", marginBottom: 16 }}>
                  {current.label}
                </Text>
              ) : null}

              {/* Bullet sentences */}
              {current.content
                .split(/(?<=[.!?])\s+/)
                .filter((s) => s.trim().length > 0)
                .map((sentence, i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 14 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: ORANGE, marginTop: 6, marginRight: 12, flexShrink: 0 }} />
                    <Text style={{ flex: 1, fontSize: 15, color: "#374151", lineHeight: 24 }}>
                      {sentence.trim()}
                    </Text>
                  </View>
                ))}

            </View>
          ) : (
            <View style={{ marginHorizontal: 16, backgroundColor: "white", borderRadius: 20, padding: 24, alignItems: "center" }}>
              <Ionicons name="document-text-outline" size={40} color="#d1d5db" />
              <Text style={{ color: "#9ca3af", marginTop: 10, fontSize: 14 }}>No instructions available.</Text>
            </View>
          )}

          {/* ── Timer widget ── */}
          {timerTotal !== null && (
            <View style={{
              marginHorizontal: 16,
              marginTop: 14,
              borderRadius: 24,
              backgroundColor: timerDone ? "#14532d" : BRAND_GREEN,
              padding: 20,
              shadowColor: BRAND_GREEN,
              shadowOpacity: 0.3,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
              elevation: 6,
            }}>
              {/* Widget header */}
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Ionicons name="timer-outline" size={15} color="rgba(255,255,255,0.5)" />
                  <Text style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" }}>
                    Cooking Timer
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={resetTimer}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.1)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}
                >
                  <Ionicons name="refresh" size={12} color="rgba(255,255,255,0.5)" />
                  <Text style={{ color: "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: "600" }}>Reset</Text>
                </TouchableOpacity>
              </View>

              {/* Time display + play button */}
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{
                  color: "white",
                  fontSize: 52,
                  fontWeight: "300",
                  letterSpacing: 2,
                  fontVariant: ["tabular-nums"],
                }}>
                  {timerDone ? "Done!" : formatTime(timeLeft)}
                </Text>

                <TouchableOpacity
                  onPress={() => {
                    if (timerDone) { resetTimer(); return; }
                    setTimerRunning((r) => !r);
                  }}
                  style={{
                    width: 60,
                    height: 60,
                    borderRadius: 30,
                    backgroundColor: timerDone ? "#4ade80" : "white",
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: "#000",
                    shadowOpacity: 0.2,
                    shadowRadius: 6,
                    elevation: 4,
                  }}
                >
                  <Ionicons
                    name={timerRunning ? "pause" : "play"}
                    size={26}
                    color={timerDone ? "#14532d" : BRAND_GREEN}
                    style={{ marginLeft: timerRunning ? 0 : 3 }}
                  />
                </TouchableOpacity>
              </View>

              {/* Progress bar */}
              <View style={{ marginTop: 16, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.15)" }}>
                <View style={{
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: timerDone ? "#4ade80" : "rgba(255,255,255,0.6)",
                  width: `${timerTotal ? (1 - timeLeft / timerTotal) * 100 : 0}%`,
                }} />
              </View>
            </View>
          )}

          {/* ── AI tip card ── */}
          <View style={{
            marginHorizontal: 16, marginTop: 14, marginBottom: 8,
            borderRadius: 20, overflow: "hidden",
            shadowColor: "#E8763A", shadowOpacity: 0.12, shadowRadius: 10,
            shadowOffset: { width: 0, height: 4 }, elevation: 4,
          }}>
            {/* Orange gradient header bar */}
            <View style={{ backgroundColor: ORANGE, paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="sparkles" size={16} color="white" />
              <Text style={{ color: "white", fontSize: 12, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase" }}>
                Enhanced Step Guide
              </Text>
            </View>

            {/* Body */}
            <View style={{ backgroundColor: "#fffdf9", padding: 16 }}>
              {isTipLoading ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}>
                  <ActivityIndicator size="small" color={ORANGE} />
                  <Text style={{ color: "#9ca3af", fontSize: 14 }}>Ino is thinking...</Text>
                </View>
              ) : currentTip ? (
                // Parse the tip into sentences and render each as a styled bullet
                currentTip
                  .split(/(?<=[.!?])\s+/)
                  .filter((s) => s.trim().length > 0)
                  .map((sentence, i) => {
                    // Parse **bold** within each sentence
                    const parts = sentence.split(/(\*\*[^*]+\*\*)/g);
                    return (
                      <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: i < currentTip.split(/(?<=[.!?])\s+/).filter(s => s.trim()).length - 1 ? 10 : 0 }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ORANGE, marginTop: 7, marginRight: 10, flexShrink: 0 }} />
                        <Text style={{ flex: 1, fontSize: 14, color: "#374151", lineHeight: 22 }}>
                          {parts.map((part, j) =>
                            part.startsWith("**") && part.endsWith("**") ? (
                              <Text key={j} style={{ fontWeight: "700", color: "#1f2937" }}>
                                {part.slice(2, -2)}
                              </Text>
                            ) : (
                              <Text key={j}>{part}</Text>
                            )
                          )}
                        </Text>
                      </View>
                    );
                  })
              ) : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
                  <Ionicons name="information-circle-outline" size={18} color="#d1d5db" />
                  <Text style={{ color: "#d1d5db", fontSize: 14 }}>No tip for this step.</Text>
                </View>
              )}
            </View>
          </View>
        </ScrollView>

        {/* ── Bottom navigation ── */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 16, paddingTop: 10 }}>
          <TouchableOpacity
            onPress={goPrev}
            disabled={currentStep === 0}
            style={{
              paddingHorizontal: 28, paddingVertical: 14, borderRadius: 50,
              backgroundColor: currentStep === 0 ? "#e5e7eb" : "#d1d5db",
            }}
          >
            <Text style={{ fontWeight: "600", fontSize: 15, color: currentStep === 0 ? "#9ca3af" : "#374151" }}>
              Previous
            </Text>
          </TouchableOpacity>

          {/* Dots */}
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            {steps.slice(0, 7).map((_, i) => (
              <TouchableOpacity key={i} onPress={() => setCurrentStep(i)}>
                <View style={{ width: i === currentStep ? 10 : 7, height: i === currentStep ? 10 : 7, borderRadius: 5, backgroundColor: i === currentStep ? "#9ca3af" : "#d1d5db" }} />
              </TouchableOpacity>
            ))}
            {totalSteps > 7 && (
              <Text style={{ color: "#9ca3af", fontSize: 12 }}>{currentStep + 1}/{totalSteps}</Text>
            )}
          </View>

          <TouchableOpacity
            onPress={goNext}
            style={{ paddingHorizontal: 28, paddingVertical: 14, borderRadius: 50, backgroundColor: BRAND_GREEN }}
          >
            <Text style={{ fontWeight: "600", fontSize: 15, color: "white" }}>
              {currentStep === totalSteps - 1 ? "Done" : "Next"}
            </Text>
          </TouchableOpacity>
        </View>


        {/* ── Done modal ── */}
        <Modal
          visible={showDoneModal}
          transparent
          animationType="slide"
          onRequestClose={() => { setShowDoneModal(false); setDoneStep("complete"); }}
        >
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }}
            activeOpacity={1}
            onPress={() => setShowDoneModal(false)}
          />

          <View style={{
            position: "absolute",
            bottom: 0, left: 0, right: 0,
            backgroundColor: "white",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingHorizontal: 24,
            paddingTop: 12,
            paddingBottom: 40,
          }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginBottom: 24 }} />

            {doneStep === "complete" ? (
              <>
                {/* Food image + title */}
                <View style={{ alignItems: "center", marginBottom: 24 }}>
                  {food_image ? (
                    <Image source={{ uri: food_image }} style={{ width: 80, height: 80, borderRadius: 20, marginBottom: 14 }} resizeMode="cover" />
                  ) : (
                    <View style={{ width: 80, height: 80, borderRadius: 20, backgroundColor: "#EEF8F5", alignItems: "center", justifyContent: "center", marginBottom: 14 }}>
                      <Ionicons name="restaurant-outline" size={36} color={BRAND_GREEN} />
                    </View>
                  )}
                  <Text style={{ fontSize: 22, fontWeight: "800", color: "#111827", textAlign: "center" }}>
                    You cooked {name}!
                  </Text>
                  <Text style={{ fontSize: 14, color: "#9ca3af", marginTop: 6, textAlign: "center" }}>
                    What would you like to do with your cook?
                  </Text>
                </View>

                {/* Update pantry button */}
                <TouchableOpacity
                  onPress={() => {
                    const used = (matched_ingredients || []);
                    const inPantry = pantryItems.filter((item) =>
                      used.some((ing) =>
                        item.ingredient_name.toLowerCase().includes(ing.toLowerCase()) ||
                        ing.toLowerCase().includes(item.ingredient_name.toLowerCase())
                      )
                    );
                    setSelectedToRemove(new Set(inPantry.map((i) => i.pantry_id)));
                    setDoneStep("pantry");
                  }}
                  style={{
                    backgroundColor: "#f3f4f6",
                    borderRadius: 16,
                    paddingVertical: 16,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 10,
                    marginBottom: 12,
                  }}
                >
                  <Ionicons name="cube-outline" size={20} color="#374151" />
                  <Text style={{ color: "#374151", fontSize: 16, fontWeight: "700" }}>
                    Update Pantry
                  </Text>
                </TouchableOpacity>

                {/* Post button */}
                <TouchableOpacity
                  onPress={() => {
                    setShowDoneModal(false);
                    (navigation as any).navigate("Main", {
                      screen: "FeedTab",
                      params: { screen: "CreatePost" },
                    });
                  }}
                  style={{
                    backgroundColor: BRAND_GREEN,
                    borderRadius: 16,
                    paddingVertical: 16,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 10,
                    marginBottom: 12,
                  }}
                >
                  <Ionicons name="share-social-outline" size={20} color="white" />
                  <Text style={{ color: "white", fontSize: 16, fontWeight: "700" }}>Post to Community</Text>
                </TouchableOpacity>

                {/* Save & Exit */}
                <TouchableOpacity
                  onPress={() => { setShowDoneModal(false); navigation.goBack(); }}
                  style={{ backgroundColor: "#EEF8F5", borderRadius: 16, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}
                >
                  <Ionicons name="bookmark-outline" size={20} color={BRAND_GREEN} />
                  <Text style={{ color: BRAND_GREEN, fontSize: 16, fontWeight: "700" }}>Save & Exit</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {/* Pantry update step */}
                <Text style={{ fontSize: 18, fontWeight: "800", color: "#111827", marginBottom: 4 }}>
                  Update Pantry
                </Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginBottom: 16 }}>
                  Select ingredients to remove from your pantry.
                </Text>

                <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
                  {pantryItems
                    .filter((item) =>
                      (matched_ingredients || []).some((ing) =>
                        item.ingredient_name.toLowerCase().includes(ing.toLowerCase()) ||
                        ing.toLowerCase().includes(item.ingredient_name.toLowerCase())
                      )
                    )
                    .map((item) => {
                      const selected = selectedToRemove.has(item.pantry_id);
                      return (
                        <TouchableOpacity
                          key={item.pantry_id}
                          onPress={() =>
                            setSelectedToRemove((prev) => {
                              const next = new Set(prev);
                              next.has(item.pantry_id) ? next.delete(item.pantry_id) : next.add(item.pantry_id);
                              return next;
                            })
                          }
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            paddingVertical: 12,
                            borderBottomWidth: 1,
                            borderBottomColor: "#f3f4f6",
                            gap: 12,
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={{
                            width: 22, height: 22, borderRadius: 6,
                            borderWidth: 2,
                            borderColor: selected ? "#194132" : "#d1d5db",
                            backgroundColor: selected ? "#194132" : "white",
                            alignItems: "center", justifyContent: "center",
                          }}>
                            {selected && <Ionicons name="checkmark" size={13} color="white" />}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: "600", color: "#111827" }}>{item.ingredient_name}</Text>
                            {item.quantity ? (
                              <Text style={{ fontSize: 12, color: "#9ca3af" }}>{item.quantity} {item.unit || ""}</Text>
                            ) : null}
                          </View>
                          <View style={{ backgroundColor: "#fee2e2", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                            <Text style={{ fontSize: 11, color: "#dc2626", fontWeight: "600" }}>Remove</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                </ScrollView>

                <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
                  <TouchableOpacity
                    onPress={() => setDoneStep("complete")}
                    style={{ flex: 1, backgroundColor: "#f3f4f6", borderRadius: 14, paddingVertical: 14, alignItems: "center" }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={removingFromPantry}
                    onPress={async () => {
                      setRemovingFromPantry(true);
                      await Promise.allSettled([...selectedToRemove].map((id) => removePantryItem(id)));
                      setRemovingFromPantry(false);
                      setDoneStep("complete");
                      setSelectedToRemove(new Set());
                    }}
                    style={{ flex: 2, backgroundColor: "#194132", borderRadius: 14, paddingVertical: 14, alignItems: "center", opacity: removingFromPantry ? 0.7 : 1 }}
                  >
                    {removingFromPantry
                      ? <ActivityIndicator color="white" size="small" />
                      : <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Remove Selected ({selectedToRemove.size})</Text>
                    }
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </Modal>

      </SafeAreaView>
    </View>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#EEF8F5" },

  // Header
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerIconBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#fff",
    borderWidth: 1, borderColor: "#e5e7eb",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 3, elevation: 2,
  },
  headerTitle: {
    flex: 1, textAlign: "center",
    fontSize: 16, fontWeight: "700", color: "#1f2937",
    marginHorizontal: 8,
  },

  // Video
  videoFrame: {
    marginHorizontal: 16,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#d1d5db",
    height: 240,
  },
  videoPlaceholder: {
    flex: 1, alignItems: "center", justifyContent: "center",
    backgroundColor: "#e5e7eb",
  },
  videoLoadingText: { color: "#9ca3af", fontSize: 12, marginTop: 8 },

  // Video note
  videoNote: {
    marginHorizontal: 16, marginTop: 10,
    flexDirection: "row", alignItems: "flex-start", gap: 6,
  },
  videoNoteText: { flex: 1, fontSize: 13, color: "#6b7280", lineHeight: 18 },

  // Ingredient columns
  ingredientColumns: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 16,
    gap: 12,
  },
  ingredientCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4,
    elevation: 2,
    borderWidth: 1, borderColor: "#f1f5f9",
  },
  ingredientCardHeader: {
    flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12,
  },
  ingredientIconWrap: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  ingredientCardTitle: { fontSize: 15, fontWeight: "700", color: "#1f2937" },
  ingredientListItem: {
    flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 8,
  },
  ingredientListText: { flex: 1, fontSize: 13, color: "#374151" },
  ingredientEmptyText: { fontSize: 13, color: "#9ca3af", fontStyle: "italic" },
  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  // Instructions
  instructionsSection: { paddingHorizontal: 16, marginTop: 20 },
  instructionsTitle: {
    fontSize: 20, fontWeight: "800", color: BRAND_GREEN, marginBottom: 14,
  },
  stepCard: {
    backgroundColor: "#fff",
    borderRadius: 18, padding: 20,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  stepLabel: { fontSize: 17, fontWeight: "700", color: "#1f2937", marginBottom: 14 },
  sentenceRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 14 },
  sentenceDot: {
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: ORANGE, marginTop: 6, marginRight: 12, flexShrink: 0,
  },
  sentenceText: { flex: 1, fontSize: 15, color: "#374151", lineHeight: 22 },
  stepCardEmpty: {
    backgroundColor: "#fff", borderRadius: 18, padding: 20,
    alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  stepCardEmptyText: { color: "#9ca3af", fontSize: 14, marginTop: 12 },

  // Nav bar
  navBar: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    paddingHorizontal: 20, paddingBottom: 30, paddingTop: 14,
    backgroundColor: "#EEF8F5",
    borderTopWidth: 1, borderTopColor: "#d1fae5",
  },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dotsRow: {
    flex: 1, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 5, flexWrap: "wrap", marginHorizontal: 8,
  },
  navBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 30 },
  navBtnOutline: { borderWidth: 1.5, borderColor: "#d1d5db", backgroundColor: "#fff" },
  navBtnDisabled: { backgroundColor: "#f3f4f6" },
  navBtnFilled: { backgroundColor: BRAND_GREEN },
  navBtnText: { fontSize: 14, fontWeight: "600" },
  navBtnTextOutline: { color: "#374151" },
  navBtnTextDisabled: { color: "#9ca3af" },
  navBtnTextFilled: { color: "#fff" },
  stepCounter: { fontSize: 11, color: "#9ca3af", marginLeft: 4 },

  // Action Sheet Modal
  overlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingBottom: 36, paddingTop: 12,
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: "#e5e7eb",
    alignSelf: "center", marginBottom: 20,
  },
  sheetTitle:    { fontSize: 18, fontWeight: "700", color: "#111827", marginBottom: 4 },
  sheetSubtitle: { fontSize: 14, color: "#9ca3af", marginBottom: 24 },
  sheetBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    borderRadius: 16, paddingVertical: 16, marginBottom: 12,
  },
  sheetBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  cancelBtn:  { alignItems: "center", paddingVertical: 14, marginTop: 4 },
  cancelText: { fontSize: 15, color: "#6b7280", fontWeight: "600" },
});

export default CookingAssistantScreen;
