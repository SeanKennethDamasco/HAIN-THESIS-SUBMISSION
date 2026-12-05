import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  ActivityIndicator,
  Platform,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  useNavigation,
  useRoute,
  RouteProp,
  NavigationProp,
} from "@react-navigation/native";
import { format, addDays, subDays, isToday } from "date-fns";
import { MealPlanStackParamList } from "../../navigation/types";
import {
  FoodLogData,
  FoodLogDay,
  FoodLogEntry,
  FoodLogLabel,
  createFoodLogId,
  getInitialFoodLogDate,
  loadFoodLogData,
  normalizeFoodLogLabel,
  persistFoodLogData,
  sanitizeFoodLogDay,
} from "../../utils/foodLogStorage";
import { hainAlert } from "../../components/hainAlert";
import { planLimits } from "../../constants/planLimits";
import { showPlanLimit } from "../../utils/planUpsell";
import { useAuthStore } from "../../store/authStore";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import Image from "../../components/CachedImage";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { getCookedIds, useCookedMealsStore } from "../../store/cookedMealsStore";
import { SkeletonCards } from "../../components/Skeleton";
type RouteProps = RouteProp<MealPlanStackParamList, "FoodLog">;

const getLabelIcon = (label: string): keyof typeof Ionicons.glyphMap => {
  const lower = label.toLowerCase();
  if (lower.includes("breakfast") || lower.includes("morning")) return "sunny-outline";
  if (lower.includes("lunch") || lower.includes("noon")) return "fast-food-outline";
  if (lower.includes("dinner") || lower.includes("evening")) return "moon-outline";
  if (lower.includes("snack") || lower.includes("merienda")) return "cafe-outline";
  if (lower.includes("drink") || lower.includes("juice") || lower.includes("coffee")) {
    return "wine-outline";
  }
  return "pricetag-outline";
};

/**
 * `embedded`: shown as the Food Log tab inside Meal Plan (no back header or
 * safe-area top; the Meal Plan header is above it).
 */
const FoodLogScreen = ({
  embedded = false,
  initialDate,
  pendingMeal,
  onPendingHandled,
  newLabelRequest = 0,
}: {
  embedded?: boolean;
  initialDate?: string;
  /** A dish just marked cooked in Meal Plan: name a label, then it's logged under it. */
  pendingMeal?: { name: string; label: string; imageUrl?: string | null; recipeId?: string | null } | null;
  onPendingHandled?: () => void;
  /** Bumped by the tab bar's center button: open "New label". */
  newLabelRequest?: number;
} = {}) => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const route = useRoute<RouteProps>();
  const [selectedDate, setSelectedDate] = useState(() =>
    getInitialFoodLogDate(initialDate ?? (route.params as any)?.initialDate),
  );
  const Wrapper: any = embedded ? View : SafeAreaView;
  const [foodLog, setFoodLog] = useState<FoodLogData>({});
  const [isLoading, setIsLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showLabelModal, setShowLabelModal] = useState(false);
  const [addingLabelId, setAddingLabelId] = useState<string | null>(null);
  const [labelInput, setLabelInput] = useState("");
  const [inputText, setInputText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [openEntryAfterLabel, setOpenEntryAfterLabel] = useState(false);
  // Editing an existing entry / renaming an existing label (null = adding new).
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [renamingLabelId, setRenamingLabelId] = useState<string | null>(null);
  // Cooked dish waiting to be logged once the user names its label.
  const pendingMealRef = useRef<string | null>(null);
  const pendingMealExtraRef = useRef<{ imageUrl?: string | null; recipeId?: string | null }>({});
  const [loggingMeal, setLoggingMeal] = useState<string | null>(null);

  const dateKey = format(selectedDate, "yyyy-MM-dd");
  const todayLog: FoodLogDay = useMemo(
    () => sanitizeFoodLogDay(foodLog[dateKey]),
    [dateKey, foodLog],
  );

  const loadLog = useCallback(async () => {
    try {
      const data = await loadFoodLogData();
      setFoodLog(data);
    } catch {}

    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadLog();
  }, [loadLog]);

  // Arrived from "Add to Food Log?" in Meal Plan: ask for the label name
  // (pre-filled with the meal type), then log the cooked dish under it.
  useEffect(() => {
    if (isLoading || !pendingMeal) return;
    pendingMealRef.current = pendingMeal.name;
    pendingMealExtraRef.current = { imageUrl: pendingMeal.imageUrl, recipeId: pendingMeal.recipeId };
    setLoggingMeal(pendingMeal.name);
    setLabelInput(pendingMeal.label);
    setOpenEntryAfterLabel(false);
    setShowLabelModal(true);
    onPendingHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, pendingMeal]);

  const persistLog = async (updated: FoodLogData) => {
    setFoodLog(updated);
    try {
      await persistFoodLogData(updated);
    } catch {}
  };

  // Plan limit: food log entries per day (Freemium 5, Basic 15, Pro unlimited).
  const tier = useAuthStore((st) => st.user?.subscription_tier);
  const entryCap = planLimits(tier).foodLogEntriesPerDay;
  const entriesToday = todayLog.labels.reduce((sum, labelLog) => sum + labelLog.entries.length, 0);
  const atEntryLimit = () => {
    if (entriesToday < entryCap) return false;
    showPlanLimit({
      title: "Daily Food Log Limit",
      message: `Your plan allows ${entryCap} food log entries per day.`,
      tier,
      icon: "journal-outline",
    });
    return true;
  };

  const openAddEntry = (labelId: string) => {
    if (atEntryLimit()) return;
    setAddingLabelId(labelId);
    setEditingEntryId(null);
    setInputText("");
    setShowAddModal(true);
  };

  // Tap a logged food to fix its name/contents.
  const openEditEntry = (labelId: string, entry: FoodLogEntry) => {
    setAddingLabelId(labelId);
    setEditingEntryId(entry.id);
    setInputText(entry.text);
    setShowAddModal(true);
  };

  const openRenameLabel = (labelLog: FoodLogLabel) => {
    setRenamingLabelId(labelLog.id);
    setLabelInput(labelLog.label);
    setOpenEntryAfterLabel(false);
    setShowLabelModal(true);
  };

  const handleDeleteLabel = (labelLog: FoodLogLabel) => {
    hainAlert(
      "Delete label?",
      labelLog.entries.length > 0
        ? `"${labelLog.label}" and its ${labelLog.entries.length} logged food${labelLog.entries.length !== 1 ? "s" : ""} will be removed.`
        : `"${labelLog.label}" will be removed.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            const latest = sanitizeFoodLogDay(foodLog[dateKey]);
            await persistLog({
              ...foodLog,
              [dateKey]: { ...latest, labels: latest.labels.filter((l) => l.id !== labelLog.id) },
            });
          },
        },
      ],
    );
  };

  const openLabelMenu = (labelLog: FoodLogLabel) => {
    hainAlert(labelLog.label, "", [
      { text: "Rename label", onPress: () => openRenameLabel(labelLog) },
      { text: "Delete label", style: "destructive", onPress: () => handleDeleteLabel(labelLog) },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const openCreateLabel = (shouldOpenEntryAfterCreate = false) => {
    setLabelInput("");
    setOpenEntryAfterLabel(shouldOpenEntryAfterCreate);
    setShowLabelModal(true);
  };

  const lastLabelRequest = useRef(newLabelRequest);
  useEffect(() => {
    if (newLabelRequest === lastLabelRequest.current) return;
    lastLabelRequest.current = newLabelRequest;
    openCreateLabel(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newLabelRequest]);

  const closeLabelModal = () => {
    setShowLabelModal(false);
    setLabelInput("");
    setOpenEntryAfterLabel(false);
    setRenamingLabelId(null);
    pendingMealRef.current = null;
    setLoggingMeal(null);
  };

  const handleCreateLabel = async () => {
    const normalizedLabel = normalizeFoodLogLabel(labelInput);
    if (!normalizedLabel) return;

    if (renamingLabelId) {
      const clash = todayLog.labels.find(
        (l) => l.id !== renamingLabelId && l.label.toLowerCase() === normalizedLabel.toLowerCase(),
      );
      if (clash) {
        hainAlert("Label already exists", `You already have "${clash.label}" for this day.`);
        return;
      }
      await persistLog({
        ...foodLog,
        [dateKey]: {
          ...todayLog,
          labels: todayLog.labels.map((l) => (l.id === renamingLabelId ? { ...l, label: normalizedLabel } : l)),
        },
      });
      closeLabelModal();
      return;
    }

    const existing = todayLog.labels.find(
      (labelLog) => labelLog.label.toLowerCase() === normalizedLabel.toLowerCase(),
    );
    // Logging a cooked dish: it goes straight in as the label's entry.
    const mealName = pendingMealRef.current;
    if (mealName && atEntryLimit()) {
      closeLabelModal();
      return;
    }
    const mealEntry: FoodLogEntry | null = mealName
      ? {
          id: createFoodLogId(),
          text: mealName,
          createdAt: new Date().toISOString(),
          imageUrl: pendingMealExtraRef.current.imageUrl ?? null,
          recipeId: pendingMealExtraRef.current.recipeId ?? null,
        }
      : null;

    if (existing) {
      if (mealEntry) {
        await persistLog({
          ...foodLog,
          [dateKey]: {
            ...todayLog,
            labels: todayLog.labels.map((labelLog) =>
              labelLog.id === existing.id
                ? { ...labelLog, entries: [...labelLog.entries, mealEntry] }
                : labelLog,
            ),
          },
        });
        closeLabelModal();
        return;
      }
      closeLabelModal();
      if (openEntryAfterLabel) openAddEntry(existing.id);
      return;
    }

    const createdLabel: FoodLogLabel = {
      id: createFoodLogId(),
      label: normalizedLabel,
      createdAt: new Date().toISOString(),
      entries: mealEntry ? [mealEntry] : [],
    };

    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        labels: [...todayLog.labels, createdLabel],
      },
    };

    await persistLog(updated);
    closeLabelModal();

    if (openEntryAfterLabel) openAddEntry(createdLabel.id);
  };

  const handleSaveEntry = async () => {
    const text = inputText.trim();
    if (!text || !addingLabelId) return;

    const targetLabel = todayLog.labels.find((labelLog) => labelLog.id === addingLabelId);
    if (!targetLabel) return;

    setIsSaving(true);

    const entry: FoodLogEntry = {
      id: createFoodLogId(),
      text,
      createdAt: new Date().toISOString(),
    };

    const updated: FoodLogData = {
      ...foodLog,
      [dateKey]: {
        ...todayLog,
        labels: todayLog.labels.map((labelLog) =>
          labelLog.id === addingLabelId
            ? {
                ...labelLog,
                entries: editingEntryId
                  ? labelLog.entries.map((e) =>
                      e.id === editingEntryId
                        ? {
                            ...e,
                            text,
                            // A renamed dish no longer matches its recipe/photo.
                            ...(e.text.trim().toLowerCase() !== text.toLowerCase()
                              ? { recipeId: null, imageUrl: null }
                              : {}),
                          }
                        : e,
                    )
                  : [...labelLog.entries, entry],
              }
            : labelLog,
        ),
      },
    };

    await persistLog(updated);
    setIsSaving(false);
    setShowAddModal(false);
    setAddingLabelId(null);
    setEditingEntryId(null);
    setInputText("");
  };

  // ── Dishes planned for this day (from the active meal plan) ──────────────
  const currentMealPlan = useMealPlanStore((s) => s.currentMealPlan);
  const markCooked = useCookedMealsStore((s) => s.markCooked);
  const plannedMeals = useMemo(() => {
    const day = currentMealPlan?.days?.find((d) => d.date === dateKey);
    if (!day) return [] as { id: string; title: string; image: string | null; meal: string }[];
    const list = (x: any) => (Array.isArray(x) ? x : x ? [x] : []);
    const out: { id: string; title: string; image: string | null; meal: string }[] = [];
    const add = (meal: string, recipes: any) =>
      list(recipes).forEach((r: any) => {
        const id = r?.id ?? r?.recipe_id;
        if (id && r?.title) out.push({ id: String(id), title: r.title, image: r.food_image ?? null, meal });
      });
    add("Breakfast", day.breakfast);
    add("Lunch", day.lunch);
    add("Dinner", day.dinner);
    (day.customMeals ?? []).forEach((c: any) => add(c.label, c.recipe));
    return out;
  }, [currentMealPlan?.days, dateKey]);

  // Log a planned dish under a label (with its photo).
  const logPlannedMeal = async (labelId: string, meal: { id: string; title: string; image: string | null }) => {
    if (atEntryLimit()) return;
    const latest = sanitizeFoodLogDay(foodLog[dateKey]);
    await persistLog({
      ...foodLog,
      [dateKey]: {
        ...latest,
        labels: latest.labels.map((labelLog) =>
          labelLog.id === labelId
            ? {
                ...labelLog,
                entries: [
                  ...labelLog.entries,
                  {
                    id: createFoodLogId(),
                    text: meal.title,
                    createdAt: new Date().toISOString(),
                    imageUrl: meal.image,
                    recipeId: meal.id,
                  },
                ],
              }
            : labelLog,
        ),
      },
    });
  };

  // Tap a planned dish: log it if it's cooked; otherwise ask first and mark
  // it cooked on the Schedule tab too.
  const pickPlannedMeal = async (meal: { id: string; title: string; image: string | null }) => {
    const labelId = addingLabelId;
    if (!labelId) return;
    const planId = currentMealPlan?.id;
    const cooked = planId ? (await getCookedIds(planId, dateKey)).has(meal.id) : false;
    setShowAddModal(false);
    setAddingLabelId(null);
    if (cooked || !planId) {
      await logPlannedMeal(labelId, meal);
      return;
    }
    // Let the add sheet finish closing first (iOS can't show two at once).
    setTimeout(() => {
      hainAlert(
        "Did you cook it already?",
        `${meal.title} isn't marked as cooked yet. Log it and mark it cooked?`,
        [
          { text: "Not yet", style: "cancel" },
          {
            text: "Yes, I cooked it",
            onPress: async () => {
              await markCooked(planId, dateKey, meal.id);
              await logPlannedMeal(labelId, meal);
            },
          },
        ],
        { variant: "confirm" },
      );
    }, 450);
  };

  const handleDeleteEntry = (labelId: string, id: string) => {
    hainAlert("Delete entry?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const updated: FoodLogData = {
            ...foodLog,
            [dateKey]: {
              ...todayLog,
              labels: todayLog.labels.map((labelLog) =>
                labelLog.id === labelId
                  ? {
                      ...labelLog,
                      entries: labelLog.entries.filter((entry) => entry.id !== id),
                    }
                  : labelLog,
              ),
            },
          };
          await persistLog(updated);
        },
      },
    ]);
  };

  const totalEntries = todayLog.labels.reduce(
    (sum, labelLog) => sum + labelLog.entries.length,
    0,
  );
  const targetLabel = todayLog.labels.find((labelLog) => labelLog.id === addingLabelId);

  return (
    <Wrapper className="flex-1 bg-white" {...(embedded ? {} : { edges: ["top"] })}>
      {!embedded && (
        <View className="flex-row items-center gap-3 px-6 pt-2 pb-1">
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color="#194132" />
          </TouchableOpacity>
          <Text className="text-3xl font-bold text-[#194132]">Food Log</Text>
        </View>
      )}

      {/* ── Date bar: ‹ Today · Tue, Oct 6 › + History ── */}
      <View style={fl.dateBar}>
        <TouchableOpacity
          onPress={() => setSelectedDate((date) => subDays(date, 1))}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel="Previous day"
        >
          <Ionicons name="chevron-back" size={22} color="#111827" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => navigation.navigate("FoodLogRecord", { dateKey })}
          activeOpacity={0.7}
          style={{ flex: 1, alignItems: "center" }}
          accessibilityLabel="Open full day"
        >
          <Text style={fl.dateTitle}>
            {isToday(selectedDate) ? "Today" : format(selectedDate, "EEEE")}
          </Text>
          <Text style={fl.dateSub}>
            {format(selectedDate, "EEE, MMMM d")}
            {totalEntries > 0
              ? `  ·  ${entryCap === Infinity ? totalEntries : `${totalEntries}/${entryCap}`} food${totalEntries !== 1 ? "s" : ""} · ${todayLog.labels.length} label${todayLog.labels.length !== 1 ? "s" : ""}`
              : ""}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSelectedDate((date) => addDays(date, 1))}
          disabled={isToday(selectedDate)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={{ opacity: isToday(selectedDate) ? 0.25 : 1 }}
          accessibilityLabel="Next day"
        >
          <Ionicons name="chevron-forward" size={22} color="#111827" />
        </TouchableOpacity>
        {/* Inside Meal Plan the header's calendar icon opens History instead. */}
        {!embedded && (
          <TouchableOpacity
            onPress={() => navigation.navigate("FoodLogHistory", { selectedDate: dateKey })}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={{ marginLeft: 18 }}
            accessibilityLabel="History"
          >
            <Ionicons name="calendar-outline" size={22} color="#111827" />
          </TouchableOpacity>
        )}
      </View>

      {isLoading ? (
        <SkeletonCards count={3} imageHeight={0} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: embedded ? 140 : 110 }}
          showsVerticalScrollIndicator={false}
        >
          {todayLog.labels.length === 0 ? (
            <View style={fl.empty}>
              <Ionicons name="receipt-outline" size={40} color="#194132" />
              <Text style={fl.emptyTitle}>No food logged yet</Text>
              <Text style={fl.emptyText}>
                Create a label like Breakfast or Merienda, then add what you ate.
              </Text>
              <TouchableOpacity onPress={() => openCreateLabel(true)} activeOpacity={0.85} style={fl.primary}>
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={{ color: "#fff", fontSize: 14.5, fontWeight: "700" }}>New label</Text>
              </TouchableOpacity>
            </View>
          ) : (
            todayLog.labels.map((labelLog) => {
              const entries = labelLog.entries;
              return (
                <View key={labelLog.id} style={fl.card}>
                  <View style={fl.cardHeader}>
                    <Ionicons name={getLabelIcon(labelLog.label)} size={19} color="#194132" />
                    <Text style={fl.cardTitle}>{labelLog.label}</Text>
                    <Text style={fl.cardCount}>
                      {entries.length} item{entries.length !== 1 ? "s" : ""}
                    </Text>
                    <TouchableOpacity
                      onPress={() => openAddEntry(labelLog.id)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityLabel={`Add food to ${labelLog.label}`}
                      style={{ marginLeft: "auto" }}
                    >
                      <Ionicons name="add" size={24} color="#111827" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openLabelMenu(labelLog)}
                      hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
                      accessibilityLabel={`Options for ${labelLog.label}`}
                      style={{ marginLeft: 10 }}
                    >
                      <Ionicons name="ellipsis-horizontal" size={20} color="#6b7280" />
                    </TouchableOpacity>
                  </View>

                  {entries.length === 0 ? (
                    <TouchableOpacity onPress={() => openAddEntry(labelLog.id)} activeOpacity={0.7} style={fl.emptyRow}>
                      <Text style={{ fontSize: 14, color: "#9ca3af" }}>Nothing logged yet · tap to add</Text>
                    </TouchableOpacity>
                  ) : (
                    entries.map((entry) => (
                      <View key={entry.id} style={fl.entryRow}>
                        {(() => {
                          // Older entries had no photo saved: borrow it from the
                          // day's planned dish with the same name.
                          const photo =
                            entry.imageUrl ??
                            plannedMeals.find(
                              (m) => m.title.trim().toLowerCase() === entry.text.trim().toLowerCase(),
                            )?.image;
                          return photo ? (
                            <Image source={{ uri: photo }} style={fl.entryThumb} contentFit="cover" />
                          ) : null;
                        })()}
                        <TouchableOpacity
                          style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
                          activeOpacity={0.6}
                          onPress={() => openEditEntry(labelLog.id, entry)}
                          accessibilityLabel={`Edit ${entry.text}`}
                        >
                          <Text style={fl.entryText}>{entry.text}</Text>
                          <Ionicons name="pencil-outline" size={15} color="#c4c8cf" style={{ marginRight: 14 }} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleDeleteEntry(labelLog.id, entry.id)}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          accessibilityLabel={`Remove ${entry.text}`}
                        >
                          <Ionicons name="close" size={18} color="#9ca3af" />
                        </TouchableOpacity>
                      </View>
                    ))
                  )}
                </View>
              );
            })
          )}

          {todayLog.labels.length > 0 && (
            <TouchableOpacity onPress={() => openCreateLabel(true)} activeOpacity={0.8} style={fl.secondary}>
              <Ionicons name="add" size={18} color="#2F6B52" />
              <Text style={{ color: "#2F6B52", fontSize: 14.5, fontWeight: "700" }}>New label</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      <SheetModal
        visible={showAddModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAddModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1"
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setShowAddModal(false)}
            className="flex-1 justify-end"
            style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
          >
            <SheetSlide as={TouchableOpacity}
              activeOpacity={1}
              className="bg-white rounded-t-3xl px-6 pt-5 pb-10"
            >
              <View className="w-10 h-1 rounded-full bg-gray-200 self-center mb-5" />

              <View className="flex-row items-center gap-2 mb-1">
                <View className="w-7 h-7 items-center justify-center">
                  <Ionicons
                    name={getLabelIcon(targetLabel?.label || "")}
                    size={15}
                    color="#194132"
                  />
                </View>
                <Text className="text-lg font-bold text-gray-900">
                  {editingEntryId ? "Edit food" : `Add to ${targetLabel?.label || "Label"}`}
                </Text>
              </View>
              <Text className="text-xs text-gray-400 mb-4">
                {editingEntryId
                  ? "Fix the name or what you ate."
                  : plannedMeals.length > 0
                    ? "Pick a dish from your plan, or type what you ate."
                    : "Type the food you ate. You can still keep adding even after the day is marked done."}
              </Text>

              {!editingEntryId && plannedMeals.length > 0 && (
                <View style={{ marginBottom: 14 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#6b7280", letterSpacing: 0.6, marginBottom: 8 }}>
                    FROM YOUR PLAN
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                    {[...plannedMeals]
                      // Dishes planned for this label's meal come first.
                      .sort((a, b) =>
                        Number(b.meal.toLowerCase() === (targetLabel?.label || "").toLowerCase()) -
                        Number(a.meal.toLowerCase() === (targetLabel?.label || "").toLowerCase()),
                      )
                      .map((meal) => (
                        <TouchableOpacity
                          key={`${meal.meal}-${meal.id}`}
                          onPress={() => pickPlannedMeal(meal)}
                          activeOpacity={0.8}
                          style={fl.plannedCard}
                          accessibilityLabel={`Log ${meal.title}`}
                        >
                          {meal.image ? (
                            <Image source={{ uri: meal.image }} style={fl.plannedImg} contentFit="cover" />
                          ) : (
                            <View style={[fl.plannedImg, { alignItems: "center", justifyContent: "center" }]}>
                              <Ionicons name="restaurant-outline" size={22} color="#9ca3af" />
                            </View>
                          )}
                          <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#111827", marginTop: 6 }} numberOfLines={1}>
                            {meal.title}
                          </Text>
                          <Text style={{ fontSize: 11, color: "#9ca3af" }}>{meal.meal}</Text>
                        </TouchableOpacity>
                      ))}
                  </ScrollView>
                </View>
              )}

              <TextInput
                className="bg-gray-50 rounded-2xl px-4 py-3 text-sm text-gray-800 border border-gray-200 mb-4"
                placeholder="e.g. fried egg, rice, chicken adobo"
                placeholderTextColor="#9ca3af"
                value={inputText}
                onChangeText={setInputText}
                multiline
                autoFocus={!!editingEntryId || plannedMeals.length === 0}
                style={{ minHeight: 80, textAlignVertical: "top" }}
              />

              <TouchableOpacity
                className={`rounded-2xl py-3.5 items-center ${
                  isSaving || !inputText.trim() ? "bg-gray-200" : "bg-[#194132]"
                }`}
                onPress={handleSaveEntry}
                disabled={isSaving || !inputText.trim()}
              >
                {isSaving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text className="text-white font-bold text-base">{editingEntryId ? "Save Changes" : "Save Entry"}</Text>
                )}
              </TouchableOpacity>
            </SheetSlide>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </SheetModal>

      <Modal
        visible={showLabelModal}
        transparent
        animationType="fade"
        onRequestClose={closeLabelModal}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeLabelModal}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="w-full bg-white rounded-3xl p-6"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 mb-1">
              {loggingMeal ? "Name this meal" : renamingLabelId ? "Rename label" : "Add label"}
            </Text>
            <Text className="text-sm text-gray-400 mb-4">
              {loggingMeal
                ? `"${loggingMeal}" will be logged under this label.`
                : "Use any label you want, like Pre-workout, Midnight Meal, or Merienda."}
            </Text>
            <TextInput
              className="border border-gray-200 rounded-2xl px-4 py-3 text-base text-gray-800 bg-gray-50"
              placeholder="Enter label name"
              placeholderTextColor="#9ca3af"
              value={labelInput}
              onChangeText={setLabelInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleCreateLabel}
            />
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={closeLabelModal}
              >
                <Text className="text-sm font-semibold text-gray-600">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  labelInput.trim() ? "bg-[#194132]" : "bg-[#194132]/40"
                }`}
                onPress={handleCreateLabel}
                disabled={!labelInput.trim()}
              >
                <Text className="text-sm font-bold text-white">Save Label</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </Wrapper>
  );
};

export default FoodLogScreen;

const fl = {
  dateBar: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 22,
    paddingTop: 2,
    paddingBottom: 12,
  },
  dateTitle: { fontSize: 17, fontWeight: "800" as const, color: "#111827" },
  dateSub: { fontSize: 12.5, color: "#6b7280", marginTop: 2 },
  card: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#eceef1",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
    marginBottom: 12,
  },
  cardHeader: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, marginBottom: 6 },
  cardTitle: { fontSize: 16, fontWeight: "800" as const, color: "#111827" },
  cardCount: { fontSize: 12.5, color: "#9ca3af" },
  entryRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: "#f3f4f6",
  },
  entryText: { flex: 1, fontSize: 15, color: "#1f2937" },
  entryThumb: { width: 40, height: 40, borderRadius: 8, marginRight: 12, backgroundColor: "#f3f4f6" },
  plannedCard: { width: 108, marginRight: 10 },
  plannedImg: { width: 108, height: 76, borderRadius: 10, backgroundColor: "#f3f4f6" },
  emptyRow: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#f3f4f6" },
  secondary: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#e5e7eb",
    marginTop: 2,
  },
  empty: { alignItems: "center" as const, paddingVertical: 40, paddingHorizontal: 16 },
  emptyTitle: { fontSize: 17, fontWeight: "800" as const, color: "#111827", marginTop: 12 },
  emptyText: { fontSize: 14, color: "#6b7280", textAlign: "center" as const, lineHeight: 20, marginTop: 6 },
  primary: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
    height: 50,
    alignSelf: "stretch" as const,
    borderRadius: 14,
    backgroundColor: "#2F6B52",
    marginTop: 20,
  },
};
