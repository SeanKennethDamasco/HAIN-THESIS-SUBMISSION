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
import DateTimePicker from "@react-native-community/datetimepicker";
import { format, parseISO } from "date-fns";
import { MealPlan } from "../../api/mealPlanApi";
import { Recipe } from "../../api/recipesApi";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlanStackParamList } from "../../navigation/types";
import { hainAlert } from "../../components/hainAlert";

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
  const [reuseDate, setReuseDate] = useState(new Date());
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

  const handleEdit = () => {
    if (!plan) return;
    startEditingMealPlan(plan);
    navigation.navigate("MealPlanHome");
  };

  const handleReuse = async () => {
    if (!plan) return;
    setIsReusing(true);
    try {
      await reuseMealPlan(plan.id, format(reuseDate, "yyyy-MM-dd"));
      setReuseModalVisible(false);
      navigation.navigate("MealPlanHome");
    } catch {
      hainAlert("Error", "Failed to reuse meal plan. Please try again.");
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
        const mealEntries: { type: string; names: string[] }[] = [];

        (["breakfast", "lunch", "dinner", "snacks"] as const).forEach((type) => {
          const recipes = normalizeRecipes(day[type]);
          if (recipes.length > 0) {
            mealEntries.push({
              type: MEAL_TYPE_LABELS[type],
              names: recipes.map((recipe) => recipe.title ?? "Unknown"),
            });
          }
        });

        const customGroups = (day.customMeals ?? []).reduce<Record<string, string[]>>(
          (acc, meal) => {
            if (!meal?.recipe?.title) return acc;
            const label = meal.label || "Other";
            if (!acc[label]) acc[label] = [];
            acc[label].push(meal.recipe.title);
            return acc;
          },
          {},
        );

        Object.entries(customGroups).forEach(([label, names]) => {
          mealEntries.push({ type: label, names });
        });

        let dateLabel = day.date;
        try {
          dateLabel = format(parseISO(day.date), "EEE, MMM d");
        } catch {}

        return {
          key: day.date,
          dateLabel,
          total: mealEntries.reduce((sum, entry) => sum + entry.names.length, 0),
          entries: mealEntries,
        };
      }) ?? [],
    [plan?.days],
  );

  if (isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center" edges={["top"]}>
        <Text className="text-gray-400">Loading meal plan...</Text>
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
          <View className="bg-[#194132] px-3 py-1 rounded-full">
            <Text className="text-white text-xs font-semibold">Active</Text>
          </View>
        )}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Info Card */}
        <View className="mx-5 mt-4 bg-[#EEF8F5] rounded-2xl p-4 gap-3">
          <View className="flex-row items-center gap-2">
            <Ionicons name="calendar-outline" size={16} color="#194132" />
            <Text className="text-sm text-gray-700 font-medium">{formatDateRange()}</Text>
          </View>
          <View className="flex-row items-center gap-2">
            <Ionicons name="layers-outline" size={16} color="#194132" />
            <Text className="text-sm text-gray-700 font-medium">
              {plan.days?.length ?? 0} days · {totalMeals} meals
            </Text>
          </View>
        </View>

        {/* Day-by-day meals */}
        <View className="mx-5 mt-5 gap-3">
          <Text className="text-base font-bold text-[#194132]">Days</Text>
          {dayCards.length > 0 ? (
            dayCards.map((day) => (
                <View
                  key={day.key}
                  className="bg-white border border-gray-100 rounded-2xl p-4"
                  style={{
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.04,
                    shadowRadius: 4,
                    elevation: 1,
                  }}
                >
                  <Text className="text-sm font-bold text-[#194132] mb-2">
                    {day.dateLabel}
                  </Text>
                  <Text className="text-xs text-gray-400 mb-2">
                    {day.total} dish{day.total === 1 ? "" : "es"} planned
                  </Text>
                  {day.entries.length > 0 ? (
                    day.entries.map((entry) => (
                      <View key={entry.type} className="mb-1.5">
                        <Text className="text-xs font-semibold text-gray-500">
                          {entry.type}
                        </Text>
                        {entry.names.map((name, i) => (
                          <Text key={i} className="text-sm text-gray-700 mt-0.5 ml-2">
                            • {name}
                          </Text>
                        ))}
                      </View>
                    ))
                  ) : (
                    <Text className="text-sm text-gray-400">No meals</Text>
                  )}
                </View>
              ))
          ) : (
            <Text className="text-sm text-gray-400">No days in this plan.</Text>
          )}
        </View>
      </ScrollView>

      {/* Action Buttons */}
      <View
        className="absolute bottom-0 left-0 right-0 bg-white px-5 pb-8 pt-4 border-t border-gray-100"
        style={{ gap: 10 }}
      >
        {/* Activate / Active */}
        {!isActive && (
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

          {/* Reuse */}
          <TouchableOpacity
            onPress={() => setReuseModalVisible(true)}
            className="flex-1 flex-row items-center justify-center gap-2 bg-gray-100 py-3.5 rounded-2xl"
          >
            <Ionicons name="repeat-outline" size={16} color="#194132" />
            <Text className="text-[#194132] font-semibold text-sm">Reuse</Text>
          </TouchableOpacity>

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

      {/* Reuse Date Picker Modal */}
      <Modal
        visible={reuseModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReuseModalVisible(false)}
      >
        <TouchableOpacity
          className="flex-1 justify-end bg-black/40"
          activeOpacity={1}
          onPress={() => setReuseModalVisible(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white rounded-t-3xl px-6 pt-6 pb-10"
            onPress={() => {}}
          >
            <Text className="text-lg font-bold text-[#194132] mb-1">
              Pick a start date
            </Text>
            <Text className="text-sm text-gray-400 mb-4">
              The plan will be copied starting from this date.
            </Text>
            <DateTimePicker
              value={reuseDate}
              mode="date"
              display={Platform.OS === "ios" ? "inline" : "default"}
              minimumDate={new Date()}
              onChange={(_, date) => date && setReuseDate(date)}
              themeVariant="light"
            />
            <TouchableOpacity
              onPress={handleReuse}
              disabled={isReusing}
              className="bg-[#194132] py-3.5 rounded-2xl items-center mt-4"
            >
              <Text className="text-white font-semibold">
                {isReusing ? "Reusing…" : "Reuse Plan"}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

export default MealPlanPlanDetailScreen;
