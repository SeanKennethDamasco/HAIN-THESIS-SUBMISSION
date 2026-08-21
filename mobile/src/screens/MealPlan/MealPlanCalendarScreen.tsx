import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Image } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { Calendar } from "react-native-calendars";
import {
  format,
  addDays,
  subDays,
  addWeeks,
  subWeeks,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isToday,
  isSameDay,
  parseISO,
} from "date-fns";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlan } from "../../api/mealPlanApi";
import { Recipe } from "../../api/recipesApi";

const getRecipeIdentifier = (recipe: Partial<Recipe> | null | undefined) =>
  recipe?.id || recipe?.recipe_id || null;

const openRecipeDetail = (navigation: any, recipe: Recipe) => {
  navigation.navigate("SuggestionDetail", {
    recipeId: getRecipeIdentifier(recipe) ?? undefined,
    name: recipe.title,
    description: recipe.description ?? "",
    food_image: recipe.food_image,
    cooking_time: String(
      recipe.cooking_time ??
        ((recipe.prepTime || 0) + (recipe.cookTime || 0) || 45),
    ),
    servings: recipe.servings ?? 2,
    region: recipe.region ?? "",
    matched_ingredients: [],
    missing_ingredients: [],
    ingredients: (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map((i) => ({
      name: i.name,
      amount: i.amount,
      unit: i.unit,
    })),
    instructions: recipe.instructions ?? [],
  });
};

// ─── Types ────────────────────────────────────────────────────────────────────

type ViewMode = "daily" | "weekly" | "monthly";

const VIEW_TABS: { key: ViewMode; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

const getMealIcon = (type: string): any => {
  const t = type.toLowerCase();
  if (t.includes("break")) return "sunny-outline";
  if (t.includes("lunch")) return "partly-sunny-outline";
  if (t.includes("dinner") || t.includes("supper")) return "moon-outline";
  if (t.includes("snack") || t.includes("merienda")) return "cafe-outline";
  return "restaurant-outline";
};

const normalizeRecipes = (v: any): Recipe[] => {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter((r: any) => r?.title);
  if (v?.title) return [v];
  return [];
};

const getMealsForDay = (
  plan: MealPlan | null,
  date: Date
): { type: string; recipes: Recipe[] }[] => {
  if (!plan?.days) return [];
  const day = plan.days.find((d) => isSameDay(parseISO(d.date), date));
  if (!day) return [];

  const groups: { type: string; recipes: Recipe[] }[] = [];
  const add = (type: string, val: any) => {
    const rs = normalizeRecipes(val);
    if (rs.length) groups.push({ type, recipes: rs });
  };
  add("Breakfast", day.breakfast);
  add("Lunch", day.lunch);
  add("Dinner", day.dinner);
  add("Snacks", day.snacks);
  day.customMeals?.forEach((cm: any) => {
    if (!cm?.recipe) return;
    const existing = groups.find((g) => g.type === cm.label);
    if (existing) existing.recipes.push(cm.recipe);
    else groups.push({ type: cm.label, recipes: [cm.recipe] });
  });
  return groups;
};

// ─── Sub-components ───────────────────────────────────────────────────────────

const MealGroupBlock = ({
  type,
  recipes,
}: {
  type: string;
  recipes: Recipe[];
}) => {
  const navigation = useNavigation<any>();

  return (
  <View className="mb-3">
    <View className="flex-row items-center mb-2 gap-2">
      <View className="w-7 h-7 rounded-full bg-[#EEF8F5] items-center justify-center">
        <Ionicons name={getMealIcon(type)} size={14} color="#194132" />
      </View>
      <Text className="text-sm font-bold text-[#194132] flex-1">{type}</Text>
      <View className="bg-[#194132] rounded-full w-5 h-5 items-center justify-center">
        <Text className="text-[9px] font-bold text-white">{recipes.length}</Text>
      </View>
    </View>
    {recipes.map((r, i) => (
      <TouchableOpacity
        key={r.id ?? `${type}-${i}`}
        activeOpacity={0.85}
        onPress={() => openRecipeDetail(navigation, r)}
        className="flex-row items-center bg-white rounded-xl px-3 py-2.5 mb-1.5 border border-gray-100"
      >
        <View className="w-12 h-12 rounded-xl overflow-hidden bg-gray-100 mr-3">
          {r.food_image ? (
            <Image
              source={{ uri: r.food_image }}
              className="w-full h-full"
              resizeMode="cover"
            />
          ) : (
            <View className="w-full h-full items-center justify-center">
              <Ionicons name="restaurant-outline" size={18} color="#cbd5e1" />
            </View>
          )}
        </View>
        <View className="flex-1">
          <Text className="text-sm text-gray-700 font-medium" numberOfLines={1}>
            {r.title}
          </Text>
          <Text className="text-[11px] text-gray-400 mt-0.5" numberOfLines={1}>
            {type}
          </Text>
        </View>
        {!!r.cooking_time && (
          <View className="flex-row items-center ml-2">
            <Ionicons name="time-outline" size={11} color="#9ca3af" />
            <Text className="text-[11px] text-gray-400 ml-1">
              {r.cooking_time} min
            </Text>
          </View>
        )}
      </TouchableOpacity>
    ))}
  </View>
  );
};

const EmptyDay = ({ message = "No meals planned for this day." }: { message?: string }) => (
  <View className="bg-gray-50 rounded-2xl p-6 items-center">
    <Ionicons name="restaurant-outline" size={28} color="#d1d5db" />
    <Text className="text-sm text-gray-400 mt-2 text-center">{message}</Text>
  </View>
);

const DayDetailCard = ({
  title,
  subtitle,
  groups,
  emptyMessage,
}: {
  title: string;
  subtitle?: string;
  groups: { type: string; recipes: Recipe[] }[];
  emptyMessage?: string;
}) => (
  <View className="rounded-2xl overflow-hidden border border-gray-100 bg-white">
    <View className="px-4 py-3 bg-gray-50 border-b border-gray-100">
      <Text className="text-sm font-bold text-[#194132]">{title}</Text>
      {!!subtitle && (
        <Text className="text-xs text-gray-400 mt-0.5">{subtitle}</Text>
      )}
    </View>
    <View className="px-4 pt-3 pb-2">
      {groups.length > 0 ? (
        groups.map((g) => (
          <MealGroupBlock key={g.type} type={g.type} recipes={g.recipes} />
        ))
      ) : (
        <EmptyDay message={emptyMessage} />
      )}
    </View>
  </View>
);

// ─── Screen ───────────────────────────────────────────────────────────────────

const MealPlanCalendarScreen = () => {
  const navigation = useNavigation();
  const { currentMealPlan, fetchCurrentMealPlan } = useMealPlanStore();

  const [viewMode, setViewMode] = useState<ViewMode>("monthly");
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [isLoading, setIsLoading] = useState(false);
  // Independent from selectedDate so a day in the weekly view can be
  // collapsed back (tapping an already-expanded day) without losing the
  // app's notion of the currently selected date.
  const [expandedWeeklyDay, setExpandedWeeklyDay] = useState<Date | null>(null);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      await fetchCurrentMealPlan();
      setIsLoading(false);
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePrevDay = () => setSelectedDate((d) => subDays(d, 1));
  const handleNextDay = () => setSelectedDate((d) => addDays(d, 1));
  const handlePrevWeek = () => setSelectedDate((d) => subWeeks(d, 1));
  const handleNextWeek = () => setSelectedDate((d) => addWeeks(d, 1));

  const weekDays = eachDayOfInterval({
    start: startOfWeek(selectedDate, { weekStartsOn: 0 }),
    end: endOfWeek(selectedDate, { weekStartsOn: 0 }),
  });

  const selectedDayGroups = useMemo(
    () => getMealsForDay(currentMealPlan, selectedDate),
    [currentMealPlan, selectedDate]
  );

  // Build markedDates for react-native-calendars
  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};
    const selectedStr = format(selectedDate, "yyyy-MM-dd");
    const todayStr = format(new Date(), "yyyy-MM-dd");

    currentMealPlan?.days?.forEach((day) => {
      const dateStr = format(parseISO(day.date), "yyyy-MM-dd");
      const hasMeals =
        normalizeRecipes(day.breakfast).length > 0 ||
        normalizeRecipes(day.lunch).length > 0 ||
        normalizeRecipes(day.dinner).length > 0 ||
        (day.customMeals?.length ?? 0) > 0;

      if (hasMeals) {
        marks[dateStr] = { ...(marks[dateStr] ?? {}), marked: true, dotColor: "#1D9E75" };
      }
    });

    // Today dot (amber) takes priority over plan dot
    if (todayStr !== selectedStr) {
      marks[todayStr] = { ...(marks[todayStr] ?? {}), marked: true, dotColor: "#f59e0b" };
    }

    // Selected day
    marks[selectedStr] = {
      ...(marks[selectedStr] ?? {}),
      selected: true,
      selectedColor: "#194132",
      selectedTextColor: "#fff",
    };

    return marks;
  }, [currentMealPlan, selectedDate]);

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Calendar</Text>
      </View>

      {/* View mode tabs */}
      <View className="mx-6 mt-3 flex-row bg-gray-200 rounded-xl p-1">
        {VIEW_TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            className={`flex-1 py-2.5 rounded-xl items-center ${
              viewMode === tab.key ? "bg-[#194132]" : ""
            }`}
            onPress={() => setViewMode(tab.key)}
          >
            <Text
              className={`text-sm font-semibold ${
                viewMode === tab.key ? "text-white" : "text-gray-500"
              }`}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#194132" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 100 }}
          showsVerticalScrollIndicator={false}
        >
          {/* No active plan banner */}
          {!currentMealPlan && (
            <View className="mx-6 mt-4 bg-amber-50 border border-amber-200 rounded-2xl p-4 flex-row items-center gap-3">
              <Ionicons name="information-circle-outline" size={20} color="#d97706" />
              <Text className="text-sm text-amber-700 flex-1">
                No active meal plan. Activate a plan from Meal Plan to see meals here.
              </Text>
            </View>
          )}

          {/* ── Daily View ── */}
          {viewMode === "daily" && (
            <View className="mt-6 px-6">
              {/* Date navigator */}
              <View className="flex-row items-center justify-between mb-5">
                <TouchableOpacity
                  onPress={handlePrevDay}
                  className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center"
                >
                  <Ionicons name="chevron-back" size={20} color="#194132" />
                </TouchableOpacity>

                <View className="items-center">
                  <Text className="text-5xl font-bold text-[#194132]">
                    {format(selectedDate, "d")}
                  </Text>
                  <Text className="text-lg font-semibold text-gray-600 mt-1">
                    {format(selectedDate, "EEEE")}
                  </Text>
                  <Text className="text-sm text-gray-400 mt-0.5">
                    {format(selectedDate, "MMMM yyyy")}
                  </Text>
                  {isToday(selectedDate) && (
                    <View className="mt-2 bg-[#194132] px-3 py-0.5 rounded-full">
                      <Text className="text-white text-xs font-semibold">Today</Text>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  onPress={handleNextDay}
                  className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center"
                >
                  <Ionicons name="chevron-forward" size={20} color="#194132" />
                </TouchableOpacity>
              </View>

              <DayDetailCard
                title={`${format(selectedDate, "EEEE")} meal list`}
                subtitle={`${selectedDayGroups.reduce((sum, group) => sum + group.recipes.length, 0)} dish${selectedDayGroups.reduce((sum, group) => sum + group.recipes.length, 0) === 1 ? "" : "es"} planned`}
                groups={selectedDayGroups}
                emptyMessage="No meals planned for this day."
              />
            </View>
          )}

          {/* ── Weekly View ── */}
          {viewMode === "weekly" && (
            <View className="mt-6 px-4">
              {/* Week navigator */}
              <View className="flex-row items-center justify-between mb-4 px-2">
                <TouchableOpacity
                  onPress={handlePrevWeek}
                  className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center"
                >
                  <Ionicons name="chevron-back" size={20} color="#194132" />
                </TouchableOpacity>
                <Text className="text-base font-semibold text-[#194132]">
                  {format(startOfWeek(selectedDate, { weekStartsOn: 0 }), "MMM d")}
                  {" – "}
                  {format(endOfWeek(selectedDate, { weekStartsOn: 0 }), "MMM d, yyyy")}
                </Text>
                <TouchableOpacity
                  onPress={handleNextWeek}
                  className="w-10 h-10 rounded-full bg-gray-100 items-center justify-center"
                >
                  <Ionicons name="chevron-forward" size={20} color="#194132" />
                </TouchableOpacity>
              </View>

              {weekDays.map((day) => {
                const dayGroups = getMealsForDay(currentMealPlan, day);
                const isExpanded = !!expandedWeeklyDay && isSameDay(day, expandedWeeklyDay);
                const isTodayDay = isToday(day);
                const totalMeals = dayGroups.reduce(
                  (s, g) => s + g.recipes.length,
                  0
                );

                return (
                  <TouchableOpacity
                    key={day.toISOString()}
                    onPress={() => {
                      setSelectedDate(day);
                      setExpandedWeeklyDay((prev) =>
                        prev && isSameDay(day, prev) ? null : day
                      );
                    }}
                    activeOpacity={0.85}
                    className={`rounded-2xl mb-2 overflow-hidden border ${
                      isExpanded ? "border-[#194132]" : "border-gray-100"
                    }`}
                  >
                    {/* Day row header */}
                    <View
                      className={`flex-row items-center px-4 py-3 ${
                        isExpanded
                          ? "bg-[#194132]"
                          : isTodayDay
                          ? "bg-[#EEF8F5]"
                          : "bg-gray-50"
                      }`}
                    >
                      <View className="flex-1">
                        <Text
                          className={`font-bold text-sm ${
                            isExpanded ? "text-white" : "text-gray-800"
                          }`}
                        >
                          {format(day, "EEEE")}
                        </Text>
                        <Text
                          className={`text-xs mt-0.5 ${
                            isExpanded ? "text-green-200" : "text-gray-400"
                          }`}
                        >
                          {format(day, "MMM d")}
                          {isTodayDay ? "  · Today" : ""}
                        </Text>
                      </View>

                      {totalMeals > 0 && (
                        <View
                          className={`rounded-full px-2.5 py-0.5 mr-2 ${
                            isExpanded ? "bg-white/20" : "bg-[#194132]"
                          }`}
                        >
                          <Text className="text-[10px] font-bold text-white">
                            {totalMeals} meal{totalMeals !== 1 ? "s" : ""}
                          </Text>
                        </View>
                      )}

                      <Ionicons
                        name={isExpanded ? "chevron-up" : "chevron-down"}
                        size={16}
                        color={isExpanded ? "#fff" : "#9ca3af"}
                      />
                    </View>

                    {/* Expanded meal list */}
                    {isExpanded && (
                      <View className="bg-white px-4 pt-3 pb-3">
                        <DayDetailCard
                          title={`${format(day, "EEEE")} meal list`}
                          subtitle={`${totalMeals} dish${totalMeals === 1 ? "" : "es"} planned`}
                          groups={dayGroups}
                          emptyMessage="No meals planned."
                        />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* ── Monthly View ── */}
          {viewMode === "monthly" && (
            <View className="mt-4 px-2">
              <Calendar
                current={format(selectedDate, "yyyy-MM-dd")}
                onDayPress={(day: { dateString: string }) =>
                  setSelectedDate(new Date(day.dateString + "T00:00:00"))
                }
                markedDates={markedDates}
                theme={{
                  backgroundColor: "#ffffff",
                  calendarBackground: "#ffffff",
                  textSectionTitleColor: "#6b7280",
                  selectedDayBackgroundColor: "#194132",
                  selectedDayTextColor: "#ffffff",
                  todayTextColor: "#194132",
                  dayTextColor: "#374151",
                  textDisabledColor: "#d1d5db",
                  arrowColor: "#194132",
                  monthTextColor: "#194132",
                  dotColor: "#1D9E75",
                  selectedDotColor: "#fff",
                  textDayFontWeight: "500",
                  textMonthFontWeight: "700",
                  textDayHeaderFontWeight: "600",
                  textDayFontSize: 14,
                  textMonthFontSize: 16,
                  textDayHeaderFontSize: 12,
                }}
              />

              {/* Selected date detail panel */}
              <View className="mx-4 mt-4 rounded-2xl overflow-hidden border border-gray-100">
                <View
                  className={`px-4 py-3 ${
                    isToday(selectedDate) ? "bg-[#194132]" : "bg-gray-50"
                  }`}
                >
                  <Text
                    className={`text-sm font-semibold ${
                      isToday(selectedDate) ? "text-white" : "text-[#194132]"
                    }`}
                  >
                    {isToday(selectedDate) ? "Today · " : ""}
                    {format(selectedDate, "EEEE, MMMM d, yyyy")}
                  </Text>
                  {selectedDayGroups.length > 0 && (
                    <Text
                      className={`text-xs mt-0.5 ${
                        isToday(selectedDate) ? "text-green-200" : "text-gray-400"
                      }`}
                    >
                      {selectedDayGroups.reduce((s, g) => s + g.recipes.length, 0)} meal
                      {selectedDayGroups.reduce((s, g) => s + g.recipes.length, 0) !== 1 ? "s" : ""} planned
                    </Text>
                  )}
                </View>
                <View className="bg-white px-4 pt-3 pb-2">
                  <DayDetailCard
                    title="Selected day meals"
                    subtitle={`${selectedDayGroups.reduce((sum, group) => sum + group.recipes.length, 0)} dish${selectedDayGroups.reduce((sum, group) => sum + group.recipes.length, 0) === 1 ? "" : "es"} planned`}
                    groups={selectedDayGroups}
                    emptyMessage="No meals planned for this day."
                  />
                </View>
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default MealPlanCalendarScreen;
