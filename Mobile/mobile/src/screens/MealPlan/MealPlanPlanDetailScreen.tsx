import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  Platform } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  useNavigation,
  useRoute,
  RouteProp,
  NavigationProp,
} from "@react-navigation/native";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import Image from "../../components/CachedImage";
import { MealPlan } from "../../api/mealPlanApi";
import { Recipe } from "../../api/recipesApi";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlanStackParamList } from "../../navigation/types";
import { hainAlert } from "../../components/hainAlert";
import { handlePlanLimitError } from "../../utils/planUpsell";

import ReusePlanSheet from "../../components/ReusePlanSheet";
type RouteProps = RouteProp<MealPlanStackParamList, "MealPlanPlanDetail">;

const MEAL_TYPE_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

const normalizeRecipes = (value: Recipe[] | Recipe | null | undefined) => {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((recipe) => recipe?.title);
  return value.title ? [value] : [];
};

const MealPlanPlanDetailScreen = () => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const route = useRoute<RouteProps>();
  const { planId } = route.params;

  const {
    mealPlans,
    currentMealPlan,
    setCurrentMealPlan,
    deleteMealPlan,
    getMealPlanById,
    reuseMealPlan,
    startEditingMealPlan,
  } = useMealPlanStore();

  const cachedPlan = mealPlans.find((p) => p.id === planId);
  const isActive = currentMealPlan?.id === planId;

  const [reuseModalVisible, setReuseModalVisible] = useState(false);
  const [isReusing, setIsReusing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [plan, setPlan] = useState<MealPlan | null>(cachedPlan ?? null);
  const [isLoading, setIsLoading] = useState(!cachedPlan);

  useEffect(() => {
    let isMounted = true;

    const loadPlan = async () => {
      try {
        setIsLoading(true);
        const fullPlan = await getMealPlanById(planId);
        if (!isMounted) return;
        setPlan(fullPlan);
      } catch {
        if (!isMounted) return;
        setPlan(cachedPlan ?? null);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadPlan();

    return () => {
      isMounted = false;
    };
  }, [getMealPlanById, planId]);

  const formatDateRange = () => {
    if (!plan) return "Unknown dates";
    try {
      const start = format(parseISO(plan.startDate), "MMMM d, yyyy");
      const end = format(parseISO(plan.endDate), "MMMM d, yyyy");
      return `${start} – ${end}`;
    } catch {
      return "Unknown dates";
    }
  };

  const handleActivate = () => {
    if (!plan) return;
    setCurrentMealPlan(plan);
    navigation.navigate("MealPlanHome");
  };

  // Stop using this plan: the Schedule tab goes empty until another is
  // activated, and its meal reminders stop.
  const handleDeactivate = () => {
    if (!plan) return;
    hainAlert(
      "Deactivate Plan",
      `"${plan.title || "This plan"}" will stop showing on your Schedule and its meal reminders will stop. You can activate it again anytime.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Deactivate",
          onPress: () => {
            setCurrentMealPlan(null);
            navigation.navigate("MealPlanHome");
          },
        },
      ],
    );
  };

  const handleEdit = () => {
    if (!plan) return;
    startEditingMealPlan(plan);
    navigation.navigate("MealPlanHome");
  };

  // The plan's length in days (from its dates, so empty days count too).
  const planLengthDays = useMemo(() => {
    try {
      return differenceInCalendarDays(parseISO(plan!.endDate), parseISO(plan!.startDate)) + 1;
    } catch {
      return plan?.days?.length || 1;
    }
  }, [plan]);

  const handleReuse = async (startDate: string, endDate: string) => {
    if (!plan) return;
    setIsReusing(true);
    try {
      await reuseMealPlan(plan.id, startDate, endDate);
      setReuseModalVisible(false);
      navigation.navigate("MealPlanHome");
    } catch (err: any) {
      if (err?.response?.data?.limit_reached) {
        setReuseModalVisible(false);
        handlePlanLimitError(err);
        return;
      }
      hainAlert("Couldn't Reuse Plan", err?.response?.data?.error || "Please try again.");
    } finally {
      setIsReusing(false);
    }
  };

  const handleDelete = () => {
    if (!plan) return;
    hainAlert(
      "Delete Meal Plan",
      `Delete "${plan.title || "this plan"}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setIsDeleting(true);
            try {
              await deleteMealPlan(plan.id);
              navigation.goBack();
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  const totalMeals = plan?.days?.reduce((acc, day) => {
    return (
      acc +
      normalizeRecipes(day.breakfast).length +
      normalizeRecipes(day.lunch).length +
      normalizeRecipes(day.dinner).length +
      normalizeRecipes(day.snacks).length +
      (day.customMeals?.filter((meal) => meal?.recipe?.title).length ?? 0)
    );
  }, 0) ?? 0;

  const dayCards = useMemo(
    () =>
      plan?.days?.map((day) => {
        const mealEntries: { type: string; names: string[]; recipes: Recipe[] }[] = [];

        (["breakfast", "lunch", "dinner", "snacks"] as const).forEach((type) => {
          const recipes = normalizeRecipes(day[type]);
          if (recipes.length > 0) {
            mealEntries.push({
              type: MEAL_TYPE_LABELS[type],
              names: recipes.map((recipe) => recipe.title ?? "Unknown"),
              recipes,
            });
          }
        });

        const customGroups = (day.customMeals ?? []).reduce<Record<string, Recipe[]>>(
          (acc, meal) => {
            if (!meal?.recipe?.title) return acc;
            const label = meal.label || "Other";
            if (!acc[label]) acc[label] = [];
            acc[label].push(meal.recipe as Recipe);
            return acc;
          },
          {},
        );

        Object.entries(customGroups).forEach(([label, recipes]) => {
          mealEntries.push({ type: label, names: recipes.map((r) => r.title ?? "Unknown"), recipes });
        });

        let dateLabel = day.date;
        try {
          dateLabel = format(parseISO(day.date), "EEE, MMM d");
        } catch {}

        let dayNum = "";
        let dayName = "";
        try {
          dayNum = format(parseISO(day.date), "d");
          dayName = format(parseISO(day.date), "EEE");
        } catch {}

        return {
          key: day.date,
          dateLabel,
          dayNum,
          dayName,
          total: mealEntries.reduce((sum, entry) => sum + entry.names.length, 0),
          entries: mealEntries,
        };
      }) ?? [],
    [plan?.days],
  );

  // One day at a time: today if it's in the plan, else the first day.
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const todayKey = format(new Date(), "yyyy-MM-dd");
  // Past its end date: nothing left to activate — it can only be reused.
  const hasEnded = !!plan?.endDate && plan.endDate < todayKey;
  const activeDay =
    dayCards.find((d) => d.key === selectedDayKey) ??
    dayCards.find((d) => d.key === todayKey) ??
    dayCards[0];

  if (isLoading) {
    // Placeholders with the same sizes as the real content while it loads.
    return (
      <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
        <View className="px-6 pt-3">
          <View style={[sk.block, { width: 160, height: 26 }]} />
          <View style={[sk.block, { width: 220, height: 14, marginTop: 10 }]} />
          <View style={{ flexDirection: "row", gap: 8, marginTop: 22 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={[sk.block, { width: 56, height: 66, borderRadius: 14 }]} />
            ))}
          </View>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", marginTop: 22 }}>
              <View style={[sk.block, { width: 64, height: 64, borderRadius: 12 }]} />
              <View style={{ marginLeft: 12 }}>
                <View style={[sk.block, { width: 170, height: 14 }]} />
                <View style={[sk.block, { width: 90, height: 12, marginTop: 8 }]} />
              </View>
            </View>
          ))}
        </View>
      </SafeAreaView>
    );
  }

  if (!plan) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center" edges={["top"]}>
        <Text className="text-gray-400">Plan not found.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-2xl font-bold text-[#194132] flex-1" numberOfLines={1}>
          {plan.title || "Meal Plan"}
        </Text>
        {isActive && (
          <View className="flex-row items-center" style={{ gap: 5 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#2D5A45" }} />
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#2D5A45" }}>Active</Text>
          </View>
        )}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Summary */}
        <Text style={{ marginHorizontal: 24, marginTop: 2, fontSize: 13.5, color: "#6b7280" }}>
          {formatDateRange()}  ·  {plan.days?.length ?? 0} days  ·  {totalMeals} meals
        </Text>

        {/* Day picker — same look as the Schedule calendar */}
        {dayCards.length > 0 ? (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 20, gap: 8, paddingVertical: 16 }}
            >
              {dayCards.map((day) => {
                const on = day.key === activeDay?.key;
                return (
                  <TouchableOpacity
                    key={day.key}
                    onPress={() => setSelectedDayKey(day.key)}
                    activeOpacity={0.85}
                    style={[sk.dayCard, on && { backgroundColor: "#2F6B52" }]}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={{ fontSize: 19, color: on ? "#fff" : "#1f2328" }}>{day.dayNum}</Text>
                    <Text style={{ fontSize: 11.5, color: on ? "rgba(255,255,255,0.8)" : "#5b6168" }}>{day.dayName}</Text>
                    <View
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: 3,
                        marginTop: 4,
                        backgroundColor: day.total > 0 ? (on ? "#fff" : "#2F6B52") : "transparent",
                      }}
                    />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* The selected day's meals, with photos */}
            {activeDay && (
              <View style={{ marginHorizontal: 20 }}>
                <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
                  <Text style={{ fontSize: 17, fontWeight: "800", color: "#111827" }}>{activeDay.dateLabel}</Text>
                  <Text style={{ fontSize: 12.5, color: "#9ca3af" }}>
                    {activeDay.total} dish{activeDay.total === 1 ? "" : "es"}
                  </Text>
                </View>
                {activeDay.entries.length === 0 ? (
                  <Text style={{ fontSize: 14, color: "#9ca3af", paddingVertical: 20, textAlign: "center" }}>
                    No meals planned for this day.
                  </Text>
                ) : (
                  activeDay.entries.map((entry) => (
                    <View key={entry.type} style={{ marginTop: 12 }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: "#6b7280", letterSpacing: 0.6, marginBottom: 6 }}>
                        {entry.type.toUpperCase()}
                      </Text>
                      {entry.recipes.map((recipe, i) => (
                        <View key={`${recipe.id ?? i}`} style={sk.mealRow}>
                          {recipe.food_image ? (
                            <Image source={{ uri: recipe.food_image }} style={sk.mealImg} contentFit="cover" />
                          ) : (
                            <View style={[sk.mealImg, { alignItems: "center", justifyContent: "center" }]}>
                              <Ionicons name="restaurant-outline" size={20} color="#9ca3af" />
                            </View>
                          )}
                          <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }} numberOfLines={2}>
                              {recipe.title}
                            </Text>
                            {!!((recipe as any).cuisine || (recipe as any).region) && (
                              <Text style={{ fontSize: 12.5, color: "#9ca3af", marginTop: 2 }} numberOfLines={1}>
                                {(recipe as any).cuisine || (recipe as any).region}
                              </Text>
                            )}
                          </View>
                        </View>
                      ))}
                    </View>
                  ))
                )}
              </View>
            )}
          </>
        ) : (
          <Text style={{ margin: 24, fontSize: 14, color: "#9ca3af" }}>No days in this plan.</Text>
        )}
      </ScrollView>

      {/* Action Buttons */}
      <View
        className="absolute bottom-0 left-0 right-0 bg-white px-5 pb-8 pt-4 border-t border-gray-100"
        style={{ gap: 10 }}
      >
        {/* Activate / Deactivate — or Reuse, once the plan has ended */}
        {hasEnded && !isActive ? (
          <>
            <Text className="text-[13px] text-gray-500 text-center">
              This plan ended on {format(parseISO(plan!.endDate), "MMM d")}. Reuse it to cook it again on new dates.
            </Text>
            <TouchableOpacity
              onPress={() => setReuseModalVisible(true)}
              className="bg-[#194132] py-3.5 rounded-2xl flex-row items-center justify-center gap-2"
            >
              <Ionicons name="repeat-outline" size={16} color="#fff" />
              <Text className="text-white font-semibold text-sm">Reuse on New Dates</Text>
            </TouchableOpacity>
          </>
        ) : isActive ? (
          <TouchableOpacity
            onPress={handleDeactivate}
            className="py-3.5 rounded-2xl items-center border-[1.5px] border-[#194132] bg-white"
          >
            <Text className="text-[#194132] font-semibold text-sm">Deactivate Plan</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={handleActivate}
            className="bg-[#194132] py-3.5 rounded-2xl items-center"
          >
            <Text className="text-white font-semibold text-sm">Activate Plan</Text>
          </TouchableOpacity>
        )}

        <View className="flex-row gap-3">
          {/* Edit */}
          <TouchableOpacity
            onPress={handleEdit}
            className="flex-1 flex-row items-center justify-center gap-2 bg-gray-100 py-3.5 rounded-2xl"
          >
            <Ionicons name="create-outline" size={16} color="#194132" />
            <Text className="text-[#194132] font-semibold text-sm">Edit</Text>
          </TouchableOpacity>

          {/* Reuse (it's the main button above once the plan has ended) */}
          {!hasEnded && (
            <TouchableOpacity
              onPress={() => setReuseModalVisible(true)}
              className="flex-1 flex-row items-center justify-center gap-2 bg-gray-100 py-3.5 rounded-2xl"
            >
              <Ionicons name="repeat-outline" size={16} color="#194132" />
              <Text className="text-[#194132] font-semibold text-sm">Reuse</Text>
            </TouchableOpacity>
          )}

          {/* Delete */}
          <TouchableOpacity
            onPress={handleDelete}
            disabled={isDeleting}
            className="flex-1 flex-row items-center justify-center gap-2 bg-red-50 py-3.5 rounded-2xl"
          >
            <Ionicons name="trash-outline" size={16} color="#ef4444" />
            <Text className="text-red-500 font-semibold text-sm">Delete</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Reuse: pick a date range to copy the plan onto */}
      <ReusePlanSheet
        visible={reuseModalVisible}
        planDays={planLengthDays}
        busy={isReusing}
        onClose={() => setReuseModalVisible(false)}
        onConfirm={handleReuse}
      />
    </SafeAreaView>
  );
};

export default MealPlanPlanDetailScreen;

const sk = {
  block: { backgroundColor: "#ECEFF1", borderRadius: 8 },
  dayCard: {
    width: 56,
    height: 66,
    borderRadius: 14,
    backgroundColor: "#ECEFF1",
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  mealRow: { flexDirection: "row" as const, alignItems: "center" as const, paddingVertical: 8 },
  mealImg: { width: 64, height: 64, borderRadius: 12, backgroundColor: "#f3f4f6" },
};
