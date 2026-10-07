import React, { useEffect } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import { format, parseISO } from "date-fns";
import Image from "../../components/CachedImage";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlan } from "../../api/mealPlanApi";
import { MealPlanStackParamList } from "../../navigation/types";
import { useFabStore } from "../../store/fabStore";

const toDateKey = (date = new Date()) => format(date, "yyyy-MM-dd");

const isPlanEnded = (plan: MealPlan) => plan.endDate < toDateKey();

const formatDateRange = (plan: MealPlan) => {
  try {
    const start = format(parseISO(plan.startDate), "MMM d");
    const end = format(parseISO(plan.endDate), "MMM d, yyyy");
    return `${start} – ${end}`;
  } catch {
    return "Unknown dates";
  }
};

/**
 * `embedded`: shown as the Plans tab inside Meal Plan (no back header; the
 * create button sits at the top instead of being pinned under the tab bar).
 * `onCreate` lets the host open the planner directly.
 */
// Up to 4 dish photos from a plan, for the card's photo strip.
const planPhotos = (plan: MealPlan): string[] => {
  const list = (x: any) => (Array.isArray(x) ? x : x ? [x] : []);
  const photos: string[] = [];
  for (const day of plan.days ?? []) {
    for (const r of [...list(day.breakfast), ...list(day.lunch), ...list(day.dinner), ...(day.customMeals ?? []).map((c) => c.recipe)]) {
      const img = (r as any)?.food_image;
      if (img && !photos.includes(img)) photos.push(img);
      if (photos.length >= 4) return photos;
    }
  }
  return photos;
};

const MealPlanPlansScreen = ({ embedded = false, onCreate }: { embedded?: boolean; onCreate?: () => void } = {}) => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const { mealPlans, currentMealPlan, fetchMealPlans, isLoading } =
    useMealPlanStore();
  const Wrapper: any = embedded ? View : SafeAreaView;

  const handleCreateMealPlan = () => {
    if (onCreate) {
      onCreate();
      return;
    }
    useFabStore.getState().fire("MealPlanTab");
    navigation.navigate("MealPlanHome");
  };

  useEffect(() => {
    fetchMealPlans();
  }, []);

  return (
    <Wrapper className="flex-1 bg-white" {...(embedded ? {} : { edges: ["top"] })}>
      {embedded ? (
        <View className="px-5 pb-1">
          <TouchableOpacity
            onPress={handleCreateMealPlan}
            activeOpacity={0.85}
            className="py-3.5 rounded-2xl flex-row items-center justify-center gap-2"
            style={{ backgroundColor: "#252525" }}
          >
            <Ionicons name="add-circle-outline" size={20} color="#fff" />
            <Text className="text-white font-semibold text-sm">Create Meal Plan</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color="#194132" />
          </TouchableOpacity>
          <Text className="text-3xl font-bold text-[#194132]">Meal Plan</Text>
        </View>
      )}

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#194132" />
        </View>
      ) : mealPlans.length === 0 ? (
        /* ── Empty State ── */
        <View className="flex-1 items-center justify-center px-8 gap-4">
          <View className="items-center justify-center">
            <Ionicons name="restaurant-outline" size={52} color="#194132" />
          </View>
          <Text className="text-xl font-bold text-[#194132] text-center">
            No meal plan yet
          </Text>
          <Text className="text-sm text-gray-400 text-center">
            Create your first meal plan to start tracking your weekly meals.
          </Text>
        </View>
      ) : (
        /* ── Plan List ── */
        <ScrollView
          className="flex-1 px-5 mt-4"
          contentContainerStyle={{ paddingBottom: embedded ? 140 : 100, gap: 12 }}
          showsVerticalScrollIndicator={false}
        >
          {mealPlans.map((plan) => {
            const isActive = currentMealPlan?.id === plan.id;
            const ended = isPlanEnded(plan);
            const dayCount = plan.days?.length ?? 0;

            return (
              <TouchableOpacity
                key={plan.id}
                onPress={() =>
                  navigation.navigate("MealPlanPlanDetail", { planId: plan.id })
                }
                activeOpacity={0.75}
                className="bg-white border border-gray-100"
                style={{ borderRadius: 14, padding: 14 }}
              >
                {/* Photo strip */}
                {planPhotos(plan).length > 0 && (
                  <View style={{ flexDirection: "row", gap: 6, marginBottom: 12 }}>
                    {planPhotos(plan).map((uri) => (
                      <Image
                        key={uri}
                        source={{ uri }}
                        style={{ flex: 1, height: 64, borderRadius: 10, backgroundColor: "#f3f4f6", opacity: ended && !isActive ? 0.55 : 1 }}
                        contentFit="cover"
                      />
                    ))}
                  </View>
                )}
                {/* Top row: title + chevron */}
                <View className="flex-row items-start justify-between gap-2">
                  <Text
                    className="text-base font-bold text-gray-900 flex-1"
                    numberOfLines={2}
                  >
                    {plan.title || formatDateRange(plan)}
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color="#9ca3af" />
                </View>

                {/* Date range */}
                <Text className="text-sm text-gray-400 mt-1">
                  {formatDateRange(plan)}
                </Text>

                {/* Bottom row: badges + day count */}
                <View className="flex-row items-center gap-2 mt-3">
                  {isActive && (
                    <View className="flex-row items-center" style={{ gap: 5 }}>
                      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#2D5A45" }} />
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#2D5A45" }}>Active</Text>
                    </View>
                  )}
                  {ended && !isActive && (
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#9ca3af" }}>Ended</Text>
                  )}
                  <Text className="text-xs text-gray-400 ml-auto">
                    {dayCount} {dayCount === 1 ? "day" : "days"}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Create Meal Plan Button (standalone screen only) */}
      {!embedded && (
      <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-white border-t border-gray-100">
        <TouchableOpacity
          onPress={handleCreateMealPlan}
          className="py-4 rounded-2xl flex-row items-center justify-center gap-2"
          style={{ backgroundColor: "#252525" }}
        >
          <Ionicons name="add-circle-outline" size={20} color="#fff" />
          <Text className="text-white font-semibold text-sm">Create Meal Plan</Text>
        </TouchableOpacity>
      </View>
      )}
    </Wrapper>
  );
};

export default MealPlanPlansScreen;
