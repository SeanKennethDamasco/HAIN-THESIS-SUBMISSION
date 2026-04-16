import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  NavigationProp,
  RouteProp,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { format, parseISO } from "date-fns";
import { RootStackParamList } from "../../navigation/types";
import { MealPlanDay } from "../../api/mealPlanApi";
import { Recipe } from "../../api/recipesApi";
import { useMealPlanStore } from "../../store/mealPlanStore";

type RouteProps = RouteProp<RootStackParamList, "MealPlanDetail">;

const formatDateRange = (start?: string, end?: string) => {
  if (!start || !end) return "No date range";

  const startDate = parseISO(start);
  const endDate = parseISO(end);
  return `${format(startDate, "MMM d, yyyy")} - ${format(endDate, "MMM d, yyyy")}`;
};

const normalizeRecipes = (recipes: Recipe[] | Recipe | null | undefined) => {
  if (!recipes) return [];
  return Array.isArray(recipes) ? recipes.filter(Boolean) : [recipes];
};

const buildMealGroups = (day: MealPlanDay) => {
  const groups: { type: string; recipes: Recipe[] }[] = [];

  const add = (type: string, recipes: Recipe[] | Recipe | null | undefined) => {
    const valid = normalizeRecipes(recipes);
    if (valid.length > 0) groups.push({ type, recipes: valid });
  };

  add("Breakfast", day.breakfast as Recipe[] | Recipe | null | undefined);
  add("Lunch", day.lunch as Recipe[] | Recipe | null | undefined);
  add("Dinner", day.dinner as Recipe[] | Recipe | null | undefined);

  day.customMeals?.forEach((customMeal) => {
    if (!customMeal.recipe) return;
    const existing = groups.find((group) => group.type === customMeal.label);
    if (existing) existing.recipes.push(customMeal.recipe as Recipe);
    else groups.push({ type: customMeal.label, recipes: [customMeal.recipe as Recipe] });
  });

  return groups;
};

const MealPlanDetailScreen = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { params } = useRoute<RouteProps>();
  const {
    currentMealPlan,
    mealPlans,
    fetchMealPlans,
    getMealPlanById,
    deleteMealPlan,
    reuseMealPlan,
    startEditingMealPlan,
  } = useMealPlanStore();
  const [loading, setLoading] = useState(false);
  const [showReuseDatePicker, setShowReuseDatePicker] = useState(false);
  const [reuseStartDate, setReuseStartDate] = useState(new Date());
  const [isReusing, setIsReusing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const plan = useMemo(
    () =>
      mealPlans.find((item) => item.id === params.mealPlanId) ||
      (currentMealPlan?.id === params.mealPlanId ? currentMealPlan : null),
    [currentMealPlan, mealPlans, params.mealPlanId],
  );

  useEffect(() => {
    if (plan) return;

    const loadPlan = async () => {
      setLoading(true);
      try {
        await getMealPlanById(params.mealPlanId);
      } catch {
        Alert.alert("Error", "Meal plan not found.", [
          { text: "OK", onPress: () => navigation.goBack() },
        ]);
      } finally {
        setLoading(false);
      }
    };

    loadPlan();
  }, [getMealPlanById, navigation, params.mealPlanId, plan]);

  const closeReusePicker = () => {
    setShowReuseDatePicker(false);
  };

  const confirmReusePlan = async (date = reuseStartDate) => {
    if (!plan) return;

    try {
      setIsReusing(true);
      await reuseMealPlan(plan.id, format(date, "yyyy-MM-dd"));
      closeReusePicker();
      navigation.goBack();
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.message ||
        "Failed to reuse meal plan. Please try again.";
      Alert.alert("Error", msg);
    } finally {
      setIsReusing(false);
    }
  };

  const confirmDelete = () => {
    if (!plan) return;

    Alert.alert(
      "Delete Meal Plan",
      `Delete "${plan.title || "this meal plan"}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              setIsDeleting(true);
              await deleteMealPlan(plan.id);
              await fetchMealPlans();
              navigation.goBack();
            } catch (err: any) {
              const msg =
                err?.response?.data?.error ||
                err?.message ||
                "Failed to delete meal plan. Please try again.";
              Alert.alert("Error", msg);
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ],
    );
  };

  if (loading || !plan) {
    return (
      <SafeAreaView className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="large" color="#194132" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <View className="flex-row items-center px-5 py-4 border-b border-gray-100">
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center mr-3"
        >
          <Ionicons name="chevron-back" size={22} color="#374151" />
        </TouchableOpacity>
        <View className="flex-1">
          <Text className="text-xl font-bold text-[#194132]" numberOfLines={1}>
            {plan.title || "Meal Plan"}
          </Text>
          <Text className="text-xs text-gray-400 mt-0.5">
            {formatDateRange(plan.startDate, plan.endDate)}
          </Text>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 130 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="bg-[#eef8f5] rounded-2xl p-4 mb-5">
          <Text className="text-xs font-bold text-[#194132] uppercase">
            Plan Summary
          </Text>
          <Text className="text-3xl font-extrabold text-[#194132] mt-2">
            {plan.days?.length ?? 0}
          </Text>
          <Text className="text-sm text-gray-500">
            day{(plan.days?.length ?? 0) !== 1 ? "s" : ""} planned
          </Text>
        </View>

        {plan.days?.map((day) => {
          const groups = buildMealGroups(day);
          if (groups.length === 0) return null;

          return (
            <View key={day.date} className="bg-gray-50 rounded-2xl p-4 mb-3">
              <Text className="text-base font-bold text-gray-900">
                {format(parseISO(day.date), "EEEE, MMM d")}
              </Text>
              {groups.map((group) => (
                <View key={group.type} className="mt-3">
                  <Text className="text-xs font-bold text-[#194132] uppercase mb-1">
                    {group.type}
                  </Text>
                  {group.recipes.map((recipe) => (
                    <View
                      key={`${group.type}-${recipe.id}`}
                      className="flex-row items-center py-2 border-b border-gray-100"
                    >
                      <View className="w-8 h-8 rounded-full bg-white items-center justify-center mr-3">
                        <Ionicons
                          name="restaurant-outline"
                          size={15}
                          color="#194132"
                        />
                      </View>
                      <Text className="flex-1 text-sm font-semibold text-gray-700">
                        {recipe.title}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          );
        })}
      </ScrollView>

      <View
        className="absolute left-0 right-0 bottom-0 bg-white border-t border-gray-100 px-4 pt-3"
        style={{ paddingBottom: Platform.OS === "ios" ? 34 : 18 }}
      >
        <View className="flex-row" style={{ gap: 10 }}>
          <TouchableOpacity
            className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
            onPress={() => {
              startEditingMealPlan(plan);
              navigation.goBack();
            }}
          >
            <Ionicons name="create-outline" size={18} color="#374151" />
            <Text className="text-xs font-bold text-gray-700 mt-1">Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="flex-1 bg-[#194132] rounded-2xl py-3 items-center"
            onPress={() => setShowReuseDatePicker(true)}
            disabled={isReusing}
          >
            {isReusing ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="repeat-outline" size={18} color="#fff" />
                <Text className="text-xs font-bold text-white mt-1">
                  Reuse
                </Text>
              </>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            className="flex-1 bg-red-50 rounded-2xl py-3 items-center"
            onPress={confirmDelete}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <ActivityIndicator size="small" color="#ef4444" />
            ) : (
              <>
                <Ionicons name="trash-outline" size={18} color="#ef4444" />
                <Text className="text-xs font-bold text-red-500 mt-1">
                  Delete
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {showReuseDatePicker && Platform.OS === "android" && (
        <DateTimePicker
          value={reuseStartDate}
          mode="date"
          minimumDate={new Date()}
          display="default"
          onChange={(event, date) => {
            setShowReuseDatePicker(false);
            if (event.type === "set" && date) {
              setReuseStartDate(date);
              confirmReusePlan(date);
            }
          }}
        />
      )}

      <Modal
        visible={showReuseDatePicker && Platform.OS === "ios"}
        transparent
        animationType="fade"
        onRequestClose={closeReusePicker}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeReusePicker}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white rounded-3xl p-5 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900">
              Reuse Meal Plan
            </Text>
            <Text className="text-sm text-gray-400 mt-1 mb-3">
              Choose the new start date.
            </Text>
            <DateTimePicker
              value={reuseStartDate}
              mode="date"
              minimumDate={new Date()}
              display="spinner"
              onChange={(_, date) => {
                if (date) setReuseStartDate(date);
              }}
            />
            <View className="flex-row mt-3" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={closeReusePicker}
                disabled={isReusing}
              >
                <Text className="text-sm font-semibold text-gray-600">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 bg-[#194132] rounded-2xl py-3 items-center"
                onPress={() => confirmReusePlan()}
                disabled={isReusing}
              >
                {isReusing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="text-sm font-bold text-white">Reuse</Text>
                )}
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

export default MealPlanDetailScreen;
