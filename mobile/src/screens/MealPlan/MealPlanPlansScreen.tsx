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

const MealPlanPlansScreen = () => {
  const navigation = useNavigation<NavigationProp<MealPlanStackParamList>>();
  const { mealPlans, currentMealPlan, fetchMealPlans, isLoading } =
    useMealPlanStore();

  const handleCreateMealPlan = () => {
    useFabStore.getState().fire("MealPlanTab");
    navigation.navigate("MealPlanHome");
  };

  useEffect(() => {
    fetchMealPlans();
  }, []);

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Meal Plan</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#194132" />
        </View>
      ) : mealPlans.length === 0 ? (
        /* ── Empty State ── */
        <View className="flex-1 items-center justify-center px-8 gap-4">
          <View className="w-24 h-24 rounded-full bg-[#EEF8F5] items-center justify-center">
            <Ionicons name="restaurant-outline" size={44} color="#194132" />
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
          contentContainerStyle={{ paddingBottom: 100, gap: 12 }}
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
                className="bg-white rounded-2xl p-4 border border-gray-100"
                style={{
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.06,
                  shadowRadius: 6,
                  elevation: 2,
                }}
              >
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
                    <View className="bg-[#194132] px-2.5 py-0.5 rounded-full">
                      <Text className="text-white text-xs font-semibold">
                        Active
                      </Text>
                    </View>
                  )}
                  {ended && !isActive && (
                    <View className="bg-amber-100 px-2.5 py-0.5 rounded-full">
                      <Text className="text-amber-700 text-xs font-semibold">
                        Ended
                      </Text>
                    </View>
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

      {/* Create Meal Plan Button */}
      <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-white border-t border-gray-100">
        <TouchableOpacity
          onPress={handleCreateMealPlan}
          className="bg-[#194132] py-4 rounded-2xl flex-row items-center justify-center gap-2"
        >
          <Ionicons name="add-circle-outline" size={20} color="#fff" />
          <Text className="text-white font-semibold text-sm">Create Meal Plan</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default MealPlanPlansScreen;
