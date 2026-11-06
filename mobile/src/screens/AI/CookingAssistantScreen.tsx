import React, { useState, useEffect, useRef } from "react";
import {
  View,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
  ScrollView,
  Modal,
  TextInput,
  Platform,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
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
import { pantryHas } from "../../utils/ingredientMatch";
import { isWholeNumberUnit } from "../../constants/units";
import { showPantryChange } from "../../components/PantryChangePopup";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import Svg, { Circle } from "react-native-svg";
import { Dimensions } from "react-native";

import { useFormatAmount } from "../../utils/formatAmount";
import { Skeleton } from "../../components/Skeleton";
import AiDisclaimer from "../../components/AiDisclaimer";
const HERO_H = Math.round(Math.min(Dimensions.get("window").height * 0.42, 380));
const RING = 104;
const RING_R = (RING - 10) / 2;
const RING_C = 2 * Math.PI * RING_R;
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

// ── Amounts for the after-cooking pantry update ──────────────────────────────
const UNIT_ALIASES: Record<string, string> = {
  "": "pcs", pc: "pcs", pcs: "pcs", piece: "pcs", pieces: "pcs", piraso: "pcs", whole: "pcs",
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  g: "g", gram: "g", grams: "g", gramo: "g",
  l: "l", liter: "l", liters: "l", litre: "l", litres: "l", litro: "l",
  ml: "ml", milliliter: "ml", milliliters: "ml",
  lb: "lbs", lbs: "lbs", pound: "lbs", pounds: "lbs", oz: "oz", ounce: "oz", ounces: "oz",
  cup: "cups", cups: "cups", tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  clove: "cloves", cloves: "cloves", head: "heads", heads: "heads", bunch: "bunches", bunches: "bunches",
  pack: "packs", packs: "packs", can: "cans", cans: "cans", bottle: "bottles", bottles: "bottles",
  sachet: "sachets", sachets: "sachets", slice: "slices", slices: "slices",
};
const normUnit = (unit: string) => {
  const u = String(unit ?? "").trim().toLowerCase().replace(/\.$/, "");
  return UNIT_ALIASES[u] ?? u;
};
// Units that convert into each other: [base unit, how many base units].
const UNIT_BASE: Record<string, [string, number]> = {
  g: ["g", 1], kg: ["g", 1000], lbs: ["g", 453.6], oz: ["g", 28.35],
  ml: ["ml", 1], l: ["ml", 1000], cups: ["ml", 240], tbsp: ["ml", 15], tsp: ["ml", 5],
};

/** The recipe amount in the pantry item's unit (250 g → 0.25 kg), or null if they don't convert. */
function convertAmount(value: number, from: string, to: string): number | null {
  const f = normUnit(from);
  const t = normUnit(to);
  if (f === t) return value;
  const a = UNIT_BASE[f];
  const b = UNIT_BASE[t];
  return a && b && a[0] === b[0] ? (value * a[1]) / b[1] : null;
}

/** "1 1/2", "2 kg" (unit inside the amount), 0.5 → { value, unit }. */
function splitAmount(amount: unknown, unit: string | undefined): { value: number | null; unit: string } {
  const text = String(amount ?? "").trim();
  const m = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*([\p{L}.]*)/u);
  if (!m) return { value: null, unit: unit || "" };
  const num = m[1];
  const mixed = num.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  const frac = num.match(/^(\d+)\/(\d+)$/);
  const value = mixed
    ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3])
    : frac
      ? Number(frac[1]) / Number(frac[2])
      : Number(num);
  return { value: Number.isFinite(value) ? value : null, unit: unit || m[2] || "" };
}

const CookingAssistantScreen = () => {
  const fmtAmount = useFormatAmount();
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const { name, instructions, food_image, matched_ingredients, missing_ingredients, ingredients, servings } = params ?? {};

  const [currentStep, setCurrentStep] = useState(0);
  const [tipsCache, setTipsCache] = useState<Record<number, string>>({});
  const [tipLoading, setTipLoading] = useState(false);
  const [showDoneModal, setShowDoneModal] = useState(false);
  const [doneStep, setDoneStep] = useState<"complete" | "pantry">("complete");
  // After cooking: how much of each pantry ingredient is left ("" = keep
  // as is), or used up (removed from the pantry).
  const [leftovers, setLeftovers] = useState<Record<string, { left: string; usedAll: boolean }>>({});
  const [removingFromPantry, setRemovingFromPantry] = useState(false);
  const {
    items: pantryItems,
    loadItems: loadPantryItems,
    removeItem: removePantryItem,
    updateItem: updatePantryItem,
  } = usePantryStore();
  const [pantryUpdated, setPantryUpdated] = useState(false);

  // The pantry may not be loaded yet (Pantry tab never opened) — and it may
  // have changed since — so fetch it when cooking starts.
  useEffect(() => {
    loadPantryItems().catch(() => {});
  }, [loadPantryItems]);

  // Every ingredient name this recipe uses. Some screens send only the full
  // ingredient list (Meal Plan), others only the names already matched.
  const recipeIngredientNames = [
    ...(ingredients || []).map((ing) => ing.name),
    ...(matched_ingredients || []),
  ].filter(Boolean);

  // Pantry items this recipe used — same word matching as the rest of the
  // app, so "eggplant" isn't "egg" and "luya (ginger)" finds "Ginger".
  const usedPantryItems = pantryItems.filter((item) =>
    recipeIngredientNames.some((name) => pantryHas(name, [item.ingredient_name])),
  );

  // "1 1/2" → 1.5, "1/4" → 0.25, "2" → 2; null if it isn't a number.
  const toNumber = (value: unknown): number | null => {
    const text = String(value ?? "").trim();
    const mixed = text.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    const fraction = text.match(/^(\d+)\/(\d+)$/);
    if (fraction) return Number(fraction[1]) / Number(fraction[2]);
    const n = parseFloat(text);
    return Number.isFinite(n) ? n : null;
  };
  const roundAmount = (n: number) => String(Math.round(n * 100) / 100);

  // Starting point for each item: what's left after taking out the recipe's
  // amount (when the units match or convert, e.g. 250 g from 1 kg), otherwise
  // the current amount to edit.
  const startPantryUpdate = () => {
    const next: Record<string, { left: string; usedAll: boolean }> = {};
    for (const item of usedPantryItems) {
      const have = toNumber(item.quantity);
      const recipeIng = (ingredients || []).find((ing) => pantryHas(ing.name, [item.ingredient_name]));
      const recipeAmount = recipeIng ? splitAmount(recipeIng.amount, recipeIng.unit) : null;
      const used =
        recipeAmount && recipeAmount.value != null
          ? convertAmount(recipeAmount.value, recipeAmount.unit, item.unit || "")
          : null;
      if (have == null) {
        next[item.pantry_id] = { left: "", usedAll: false };
      } else if (used != null) {
        let left = Math.max(0, have - used);
        if (isWholeNumberUnit(item.unit || "pcs")) left = Math.floor(left);
        next[item.pantry_id] = { left: roundAmount(left), usedAll: left === 0 };
      } else {
        next[item.pantry_id] = { left: roundAmount(have), usedAll: false };
      }
    }
    setLeftovers(next);
    setDoneStep("pantry");
  };

  const savePantryUpdate = async () => {
    setRemovingFromPantry(true);
    const changed: string[] = [];
    const failed: string[] = [];
    for (const item of usedPantryItems) {
      const row = leftovers[item.pantry_id];
      if (!row) continue;
      let left = row.usedAll ? 0 : toNumber(row.left);
      // Empty or unchanged: leave the item as it is.
      if (left == null || (!row.usedAll && left === toNumber(item.quantity))) continue;
      // "pcs", "cloves"… are whole numbers (the server refuses 1.5 pcs).
      if (isWholeNumberUnit(item.unit)) left = Math.floor(left);
      try {
        if (left <= 0) {
          await removePantryItem(item.pantry_id);
        } else {
          // Keep the unit and expiry date as they were.
          await updatePantryItem(item.pantry_id, {
            quantity: roundAmount(left),
            unit: item.unit || undefined,
            expiryDate: item.expiry_date ? String(item.expiry_date).slice(0, 10) : undefined,
          });
        }
        changed.push(item.ingredient_name);
      } catch {
        failed.push(item.ingredient_name);
      }
    }
    setRemovingFromPantry(false);
    if (failed.length > 0) {
      hainAlert(
        "Pantry Not Fully Updated",
        `Couldn't update ${failed.join(", ")}. Please try again.`,
      );
      return;
    }
    setPantryUpdated(true);
    setDoneStep("complete");
    if (changed.length > 0) showPantryChange({ action: "updated", names: changed });
  };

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

  // ── Ino's tip: hidden until the user opens it (then fetched once per step)
  const [tipOpen, setTipOpen] = useState(false);
  useEffect(() => {
    setTipOpen(false);
  }, [currentStep]);
  useEffect(() => {
    if (tipOpen) fetchTip(currentStep);
  }, [tipOpen, currentStep]); // eslint-disable-line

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

  // Ticked sentences of each step's checklist ("stepIndex:sentenceIndex").
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const toggleTick = (key: string) => {
    Haptics.selectionAsync();
    setTicked((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const sentences = current
    ? current.content.split(/(?<=[.!?])\s+/).filter((x) => x.trim().length > 0)
    : [];
  const percentDone = totalSteps ? Math.round((currentStep / totalSteps) * 100) : 0;
  const isLastStep = currentStep === totalSteps - 1;
  const timerProgress = timerTotal ? 1 - timeLeft / timerTotal : 0;
  const askIno = () =>
    (navigation as any).navigate("InoAssistant", {
      name,
      food_image,
      currentStep,
      instructions: instructions || [],
      matched_ingredients: matched_ingredients || [],
      missing_ingredients: missing_ingredients || [],
      ingredients: ingredients || [],
      servings: servings ?? 4,
    });

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {/* ── Hero photo (fixed — only the white sheet below scrolls) ── */}
        <View style={{ height: HERO_H, backgroundColor: "#d1fae5" }}>
          {food_image ? (
            <Image source={{ uri: food_image }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
              <Ionicons name="restaurant-outline" size={56} color={BRAND_GREEN} />
            </View>
          )}
          <LinearGradient
            colors={["rgba(0,0,0,0.65)", "rgba(0,0,0,0)", "rgba(0,0,0,0.65)"]}
            locations={[0, 0.35, 1]}
            style={StyleSheet.absoluteFill}
          />
          <SafeAreaView edges={["top"]} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 6 }}>
            <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={styles.heroBtn}>
              <Ionicons name="chevron-back" size={21} color="#111827" />
            </TouchableOpacity>
            <TouchableOpacity onPress={askIno} activeOpacity={0.85} accessibilityLabel="Ask Ino" style={styles.askInoWrap}>
              <BlurView intensity={40} tint="dark" style={styles.askIno}>
                <View style={styles.askInoAvatar}>
                  <Image source={require("../../../assets/images/ino.png")} style={{ width: 22, height: 22 }} contentFit="contain" />
                </View>
                <View>
                  <Text style={{ color: "#fff", fontSize: 13.5, fontWeight: "800", lineHeight: 16 }}>Ask Ino</Text>
                  <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 10.5, lineHeight: 13 }}>Cooking help</Text>
                </View>
              </BlurView>
            </TouchableOpacity>
          </SafeAreaView>
          <View style={{ position: "absolute", left: 20, right: 20, bottom: 44 }}>
            <Text style={{ color: "#fff", fontSize: 26, lineHeight: 32, fontWeight: "800" }} numberOfLines={2}>
              {name}
            </Text>
          </View>
        </View>

      {/* ── Sheet: progress stays put, the step content scrolls ── */}
      <View style={styles.sheetCard}>
        <View style={{ paddingHorizontal: 20, paddingTop: 22, paddingBottom: 6 }}>
          {/* Progress */}
          <View style={{ flexDirection: "row", gap: 4 }}>
            {steps.map((_, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => setCurrentStep(i)}
                accessibilityLabel={`Go to step ${i + 1}`}
                style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= currentStep ? ORANGE : "#f1ece6" }}
              />
            ))}
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: ORANGE }}>
              Step {currentStep + 1} of {totalSteps}
            </Text>
            <Text style={{ fontSize: 13, color: "#9ca3af" }}>{percentDone}% done</Text>
          </View>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
        >

          {/* Current step */}
          {current ? (
            <View style={{ marginTop: 18 }}>
              <Text style={{ fontSize: 22, fontWeight: "800", color: "#111827", marginBottom: 14 }}>
                {current.label || `Step ${currentStep + 1}`}
              </Text>
              {sentences.map((sentence, i) => {
                const key = `${currentStep}:${i}`;
                const done = !!ticked[key];
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => toggleTick(key)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 14 }}
                  >
                    <View
                      style={{
                        width: 24, height: 24, borderRadius: 12, marginTop: 2, marginRight: 12,
                        borderWidth: 2, borderColor: done ? ORANGE : "#e5ded6",
                        backgroundColor: done ? ORANGE : "#fff",
                        alignItems: "center", justifyContent: "center",
                      }}
                    >
                      {done && <Ionicons name="checkmark" size={15} color="#fff" />}
                    </View>
                    <Text
                      style={{
                        flex: 1, fontSize: 16.5, lineHeight: 26,
                        color: done ? "#9ca3af" : "#374151",
                        textDecorationLine: done ? "line-through" : "none",
                      }}
                    >
                      {sentence.trim()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <View style={{ alignItems: "center", paddingVertical: 30 }}>
              <Ionicons name="document-text-outline" size={40} color="#d1d5db" />
              <Text style={{ color: "#9ca3af", marginTop: 10, fontSize: 14 }}>No instructions available.</Text>
            </View>
          )}

          {/* Timer */}
          {timerTotal !== null && (
            <View style={[styles.timerCard, timerDone && { backgroundColor: "#ecfdf3", borderColor: "#bbf7d0" }]}>
              <View style={{ width: RING, height: RING, alignItems: "center", justifyContent: "center" }}>
                <Svg width={RING} height={RING} style={{ position: "absolute" }}>
                  <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={timerDone ? "#bbf7d0" : "#f6e3d6"} strokeWidth={8} fill="none" />
                  <Circle
                    cx={RING / 2}
                    cy={RING / 2}
                    r={RING_R}
                    stroke={timerDone ? "#16a34a" : ORANGE}
                    strokeWidth={8}
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={`${RING_C} ${RING_C}`}
                    strokeDashoffset={RING_C * (1 - (timerDone ? 1 : timerProgress))}
                    transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                  />
                </Svg>
                <Text style={{ fontSize: timerDone ? 20 : 24, fontWeight: "800", color: timerDone ? "#15803d" : "#111827", fontVariant: ["tabular-nums"] }}>
                  {timerDone ? "Done!" : formatTime(timeLeft)}
                </Text>
              </View>
              <View style={{ flex: 1, marginLeft: 18 }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#b45309", letterSpacing: 0.8, textTransform: "uppercase" }}>
                  Cooking timer
                </Text>
                <Text style={{ fontSize: 13.5, color: "#6b7280", marginTop: 4, lineHeight: 19 }}>
                  {timerDone ? "Time's up — check your dish." : timerRunning ? "Counting down…" : `This step takes about ${formatTime(timerTotal)}.`}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 }}>
                  <TouchableOpacity
                    onPress={() => {
                      if (timerDone) { resetTimer(); return; }
                      setTimerRunning((r) => !r);
                    }}
                    style={[styles.timerPlay, timerDone && { backgroundColor: "#16a34a" }]}
                    accessibilityLabel={timerRunning ? "Pause timer" : "Start timer"}
                  >
                    <Ionicons name={timerDone ? "refresh" : timerRunning ? "pause" : "play"} size={18} color="#fff" style={{ marginLeft: timerRunning || timerDone ? 0 : 2 }} />
                    <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13.5 }}>
                      {timerDone ? "Again" : timerRunning ? "Pause" : "Start"}
                    </Text>
                  </TouchableOpacity>
                  {!timerDone && (
                    <TouchableOpacity onPress={resetTimer} style={styles.timerReset} accessibilityLabel="Reset timer">
                      <Ionicons name="refresh" size={16} color="#6b7280" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>
          )}

          {/* Ino's tip — hidden until opened */}
          <View style={styles.tipCard}>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); setTipOpen((o) => !o); }}
              activeOpacity={0.75}
              accessibilityLabel={tipOpen ? "Hide Ino's tip" : "Show Ino's tip"}
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <View style={styles.tipAvatar}>
                <Image source={require("../../../assets/images/ino.png")} style={{ width: 26, height: 26 }} contentFit="contain" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: BRAND_GREEN }}>
                  {tipOpen ? "Ino's tip" : "Show Ino's tip"}
                </Text>
                <Text style={{ fontSize: 12, color: "#6b7280" }}>
                  {tipOpen ? "For this step" : "A quick pointer for this step"}
                </Text>
              </View>
              <Ionicons name={tipOpen ? "chevron-up" : "chevron-down"} size={20} color={BRAND_GREEN} />
            </TouchableOpacity>

            {tipOpen && (
              <View style={{ marginTop: 12 }}>
                {isTipLoading || currentTip === undefined ? (
                  <View style={{ gap: 8, paddingVertical: 4 }} accessibilityLabel="Ino is thinking">
                    <Skeleton width="95%" height={12} />
                    <Skeleton width="85%" height={12} />
                    <Skeleton width="60%" height={12} />
                  </View>
                ) : currentTip ? (
                  currentTip
                    .split(/(?<=[.!?])\s+/)
                    .filter((x) => x.trim().length > 0)
                    .map((sentence, i) => {
                      const parts = sentence.split(/(\*\*[^*]+\*\*)/g);
                      return (
                        <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", marginTop: i ? 8 : 0 }}>
                          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#2d6a4f", marginTop: 8, marginRight: 10 }} />
                          <Text style={{ flex: 1, fontSize: 14.5, color: "#1f2937", lineHeight: 22 }}>
                            {parts.map((part, j) =>
                              part.startsWith("**") && part.endsWith("**") ? (
                                <Text key={j} style={{ fontWeight: "700" }}>{part.slice(2, -2)}</Text>
                              ) : (
                                <Text key={j}>{part}</Text>
                              ),
                            )}
                          </Text>
                        </View>
                      );
                    })
                ) : (
                  <Text style={{ color: "#9ca3af", fontSize: 14 }}>No tip for this step.</Text>
                )}
                <TouchableOpacity onPress={askIno} style={styles.tipAsk} accessibilityLabel="Ask Ino about this step">
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: BRAND_GREEN }}>Ask more</Text>
                  <Ionicons name="chevron-forward" size={15} color={BRAND_GREEN} />
                </TouchableOpacity>
                <AiDisclaimer style={{ marginTop: 10, paddingHorizontal: 0 }} />
              </View>
            )}
          </View>
        </ScrollView>
      </View>

      {/* ── Bottom bar ── */}
      <SafeAreaView edges={["bottom"]} style={styles.bottomBar}>
        <TouchableOpacity
          onPress={goPrev}
          disabled={currentStep === 0}
          accessibilityLabel="Previous step"
          style={[styles.prevBtn, currentStep === 0 && { opacity: 0.4 }]}
        >
          <Ionicons name="arrow-back" size={22} color="#111827" />
        </TouchableOpacity>
        <TouchableOpacity onPress={goNext} activeOpacity={0.85} style={[styles.nextBtn, isLastStep && { backgroundColor: BRAND_GREEN }]}>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "800" }}>
            {isLastStep ? "Finish cooking" : "Next step"}
          </Text>
          <Ionicons name={isLastStep ? "checkmark-circle" : "arrow-forward"} size={20} color="#fff" />
        </TouchableOpacity>
      </SafeAreaView>

        {/* ── Done modal ── */}
        <SheetModal
          visible={showDoneModal}
          transparent
          animationType="slide"
          onRequestClose={() => { setShowDoneModal(false); setDoneStep("complete"); }}
        >
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
            activeOpacity={1}
            onPress={() => setShowDoneModal(false)}
          />

          <SheetSlide style={{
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
                  onPress={startPantryUpdate}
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
                  <Ionicons
                    name={pantryUpdated ? "checkmark-circle" : "cube-outline"}
                    size={20}
                    color={pantryUpdated ? BRAND_GREEN : "#374151"}
                  />
                  <Text style={{ color: pantryUpdated ? BRAND_GREEN : "#374151", fontSize: 16, fontWeight: "700" }}>
                    {pantryUpdated ? "Pantry Updated" : "Update Pantry"}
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
                {/* Pantry update step: set what's left of each ingredient */}
                <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
                <Text style={{ fontSize: 18, fontWeight: "800", color: "#111827", marginBottom: 4 }}>
                  Update Pantry
                </Text>
                <Text style={{ fontSize: 13, color: "#9ca3af", marginBottom: 16 }}>
                  How much of each ingredient is left? Tap “Used all” to take it out of your pantry.
                </Text>

                <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  {usedPantryItems.length === 0 && (
                    <Text style={{ fontSize: 14, color: "#6b7280", paddingVertical: 12 }}>
                      None of this recipe's ingredients are in your pantry.
                    </Text>
                  )}
                  {usedPantryItems.map((item) => {
                    const row = leftovers[item.pantry_id] ?? { left: "", usedAll: false };
                    const setRow = (patch: Partial<typeof row>) =>
                      setLeftovers((prev) => ({ ...prev, [item.pantry_id]: { ...row, ...patch } }));
                    return (
                      <View
                        key={item.pantry_id}
                        style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: "600", color: "#111827" }}>{item.ingredient_name}</Text>
                            <Text style={{ fontSize: 12, color: "#9ca3af" }}>
                              {item.quantity ? `You had ${fmtAmount(item.quantity)} ${item.unit || ""}` : "No amount saved"}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => setRow({ usedAll: !row.usedAll })}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: row.usedAll }}
                            style={{
                              flexDirection: "row", alignItems: "center", gap: 6,
                              borderWidth: 1.5, borderColor: row.usedAll ? "#dc2626" : "#d1d5db",
                              borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
                            }}
                          >
                            <Ionicons name={row.usedAll ? "checkmark" : "trash-outline"} size={13} color={row.usedAll ? "#dc2626" : "#6b7280"} />
                            <Text style={{ fontSize: 12, fontWeight: "600", color: row.usedAll ? "#dc2626" : "#374151" }}>Used all</Text>
                          </TouchableOpacity>
                        </View>
                        {!row.usedAll && (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
                            <Text style={{ fontSize: 13, color: "#374151" }}>Left:</Text>
                            <TextInput
                              value={row.left}
                              onChangeText={(t) => setRow({ left: t.replace(/[^0-9./ ]/g, "") })}
                              placeholder={item.quantity ? fmtAmount(item.quantity) : "Amount"}
                              placeholderTextColor="#9ca3af"
                              keyboardType="decimal-pad"
                              style={{
                                minWidth: 80, borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 10,
                                paddingHorizontal: 10, paddingVertical: 6, fontSize: 14, color: "#111827",
                              }}
                            />
                            <Text style={{ fontSize: 13, color: "#6b7280" }}>{item.unit || ""}</Text>
                          </View>
                        )}
                      </View>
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
                    disabled={removingFromPantry || usedPantryItems.length === 0}
                    onPress={savePantryUpdate}
                    style={{ flex: 2, backgroundColor: "#194132", borderRadius: 14, paddingVertical: 14, alignItems: "center", opacity: removingFromPantry || usedPantryItems.length === 0 ? 0.6 : 1 }}
                  >
                    {removingFromPantry
                      ? <ActivityIndicator color="white" size="small" />
                      : <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Save Pantry</Text>
                    }
                  </TouchableOpacity>
                </View>
                </KeyboardAvoidingView>
              </>
            )}
          </SheetSlide>
        </SheetModal>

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
  heroBtn: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,255,255,0.95)",
    alignItems: "center", justifyContent: "center",
  },
  askInoWrap: {
    borderRadius: 999, overflow: "hidden",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.35)",
  },
  askIno: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingLeft: 5, paddingRight: 14, paddingVertical: 5,
    backgroundColor: "rgba(25,65,50,0.35)",
  },
  askInoAvatar: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: "#fff",
    alignItems: "center", justifyContent: "center",
  },
  sheetCard: {
    flex: 1, marginTop: -28, backgroundColor: "#fff",
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    overflow: "hidden",
  },
  timerCard: {
    flexDirection: "row", alignItems: "center", marginTop: 8,
    backgroundColor: "#fff7f0", borderRadius: 22, padding: 16,
    borderWidth: 1, borderColor: "#fde3cf",
  },
  timerPlay: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: ORANGE, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9,
  },
  timerReset: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: "#fff",
    borderWidth: 1, borderColor: "#f1e4d8", alignItems: "center", justifyContent: "center",
  },
  tipCard: {
    marginTop: 14, backgroundColor: BRAND_BG, borderRadius: 22, padding: 16,
    borderWidth: 1, borderColor: "#d4ece5",
  },
  tipAvatar: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: "#fff",
    alignItems: "center", justifyContent: "center",
  },
  tipAsk: {
    flexDirection: "row", alignItems: "center", gap: 2,
    alignSelf: "flex-start", marginTop: 12, paddingVertical: 2,
  },
  bottomBar: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6,
    backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#f3f4f6",
  },
  prevBtn: {
    width: 54, height: 54, borderRadius: 27, borderWidth: 1.5, borderColor: "#e5e7eb",
    alignItems: "center", justifyContent: "center", backgroundColor: "#fff",
  },
  nextBtn: {
    flex: 1, height: 54, borderRadius: 27, backgroundColor: ORANGE,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    shadowColor: ORANGE, shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4,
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
