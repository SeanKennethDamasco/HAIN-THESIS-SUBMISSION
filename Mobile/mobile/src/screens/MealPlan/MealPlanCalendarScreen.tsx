import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import Image from "../../components/CachedImage";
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
import { Skeleton, SkeletonList } from "../../components/Skeleton";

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
  isLast,
}: {
  type: string;
  recipes: Recipe[];
  isLast?: boolean;
}) => {
  const navigation = useNavigation<any>();

  return (
    <View className={isLast ? "" : "mb-4"}>
      <View className="flex-row items-center mb-3">
        <View className="w-7 items-center justify-center mr-2.5">
          <Ionicons name={getMealIcon(type)} size={21} color="#194132" />
        </View>
        <Text className="text-base font-bold text-gray-900 flex-1">{type}</Text>
        <Text className="text-xs text-gray-400">
          {recipes.length} dish{recipes.length === 1 ? "" : "es"}
        </Text>
      </View>
      {recipes.map((r, i) => (
        <TouchableOpacity
          key={r.id ?? `${type}-${i}`}
          activeOpacity={0.7}
          onPress={() => openRecipeDetail(navigation, r)}
          className="flex-row items-center py-2"
        >
          <View className="w-16 h-16 rounded-2xl overflow-hidden bg-gray-100 mr-3">
            {r.food_image ? (
              <Image
                source={{ uri: r.food_image }}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <View className="w-full h-full items-center justify-center">
                <Ionicons name="restaurant-outline" size={20} color="#cbd5e1" />
              </View>
            )}
          </View>
          <View className="flex-1">
            <Text className="text-[15px] text-gray-900 font-semibold" numberOfLines={2}>
              {r.title}
            </Text>
            <Text className="text-xs text-gray-400 mt-0.5" numberOfLines={1}>
              {type}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#cbd5e1" />
        </TouchableOpacity>
      ))}
    </View>
  );
};

const EmptyDay = ({ message = "No meals planned for this day." }: { message?: string }) => (
  <View className="py-6 items-center">
    <Ionicons name="restaurant-outline" size={30} color="#cbd5e1" />
    <Text className="text-sm text-gray-400 mt-2 text-center">{message}</Text>
  </View>
);

/** Meal groups for one day, without any card chrome around them. */
const DayMeals = ({
  groups,
  emptyMessage,
}: {
  groups: { type: string; recipes: Recipe[] }[];
  emptyMessage?: string;
}) =>
  groups.length > 0 ? (
    <>
      {groups.map((g, i) => (
        <MealGroupBlock key={g.type} type={g.type} recipes={g.recipes} isLast={i === groups.length - 1} />
      ))}
    </>
  ) : (
    <EmptyDay message={emptyMessage} />
  );

/** One clean card: dark header (title + count) over the day's meals. */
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
  <View
    className="rounded-3xl overflow-hidden bg-white border border-gray-100"
    style={{ shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 2 }}
  >
    <View className="px-5 py-4" style={{ backgroundColor: "#252525" }}>
      <Text className="text-base font-bold text-white">{title}</Text>
      {!!subtitle && (
        <Text className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.7)" }}>{subtitle}</Text>
      )}
    </View>
    <View className="px-5 pt-4 pb-3">
      <DayMeals groups={groups} emptyMessage={emptyMessage} />
    </View>
  </View>
);

const countDishes = (groups: { recipes: Recipe[] }[]) =>
  groups.reduce((sum, g) => sum + g.recipes.length, 0);

const plural = (n: number, word: string, pluralWord = `${word}s`) =>
  `${n} ${n === 1 ? word : pluralWord}`;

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
        marks[dateStr] = { ...(marks[dateStr] ?? {}), marked: true, dotColor: "#252525" };
      }
    });

    // Today dot (amber) takes priority over plan dot
    if (todayStr !== selectedStr) {
      marks[todayStr] = { ...(marks[todayStr] ?? {}), marked: true, dotColor: "#252525" };
    }

    // Selected day
    marks[selectedStr] = {
      ...(marks[selectedStr] ?? {}),
      selected: true,
      selectedColor: "#2F6B52",
      selectedDotColor: "#ffffff",
      // The day's own dotColor wins over selectedDotColor, so set it white here.
      ...(marks[selectedStr]?.marked ? { dotColor: "#ffffff" } : {}),
      selectedTextColor: "#fff",
    };

    return marks;
  }, [currentMealPlan, selectedDate]);

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top", "bottom"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Calendar</Text>
      </View>

      {/* View mode tabs */}
      <View className="mx-6 mt-3 flex-row bg-gray-100 rounded-2xl p-1">
        {VIEW_TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            className={`flex-1 py-3 rounded-xl items-center ${
              viewMode === tab.key ? "bg-[#2F6B52]" : ""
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
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
          <Skeleton height={300} radius={24} />
          <SkeletonList count={3} avatar={56} square padding={0} style={{ marginTop: 12 }} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 40 }}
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
                  className="w-10 h-10 items-center justify-center"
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
                    <View className="mt-3 bg-[#252525] px-4 py-1 rounded-full">
                      <Text className="text-white text-xs font-bold tracking-widest">TODAY</Text>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  onPress={handleNextDay}
                  className="w-10 h-10 items-center justify-center"
                >
                  <Ionicons name="chevron-forward" size={20} color="#194132" />
                </TouchableOpacity>
              </View>

              <DayDetailCard
                title={`${format(selectedDate, "EEEE")} meal list`}
                subtitle={`${plural(countDishes(selectedDayGroups), "dish", "dishes")} planned`}
                groups={selectedDayGroups}
                emptyMessage="No meals planned for this day."
              />
            </View>
          )}

          {/* ── Weekly View ── */}
          {viewMode === "weekly" && (() => {
            const weekTotal = weekDays.reduce(
              (sum, day) => sum + countDishes(getMealsForDay(currentMealPlan, day)),
              0,
            );
            return (
            <View className="mt-5 px-6">
              {/* Week summary + navigator */}
              <View className="flex-row items-center mb-3">
                <TouchableOpacity onPress={handlePrevWeek} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="chevron-back" size={18} color="#94a3b8" />
                </TouchableOpacity>
                <Text className="text-xs font-bold text-gray-400 tracking-widest mx-2 flex-1" numberOfLines={1}>
                  WEEK OF {format(weekDays[0], "MMM d").toUpperCase()} – {format(weekDays[weekDays.length - 1], "MMM d").toUpperCase()}
                </Text>
                <Text className="text-xs font-bold text-gray-800 tracking-widest mr-2">
                  {plural(weekTotal, "MEAL", "MEALS")} PLANNED
                </Text>
                <TouchableOpacity onPress={handleNextWeek} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              {weekDays.map((day) => {
                const dayGroups = getMealsForDay(currentMealPlan, day);
                const isExpanded = !!expandedWeeklyDay && isSameDay(day, expandedWeeklyDay);
                const isTodayDay = isToday(day);
                const totalMeals = countDishes(dayGroups);

                return (
                  <View
                    key={day.toISOString()}
                    className={`rounded-3xl mb-3 overflow-hidden border bg-white ${
                      isExpanded ? "border-[#2F6B52]" : "border-gray-100"
                    }`}
                  >
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setSelectedDate(day);
                        setExpandedWeeklyDay((prev) =>
                          prev && isSameDay(day, prev) ? null : day
                        );
                      }}
                      className={`flex-row items-center px-5 py-4 ${isExpanded ? "bg-[#2F6B52]" : "bg-white"}`}
                    >
                      <View className="flex-1">
                        <Text className={`font-bold text-base ${isExpanded ? "text-white" : "text-gray-900"}`}>
                          {format(day, "EEEE")}
                        </Text>
                        <View className="flex-row items-center mt-0.5">
                          <Text className={`text-sm ${isExpanded ? "text-green-100" : "text-gray-400"}`}>
                            {format(day, "MMM d")}
                          </Text>
                          {isTodayDay && (
                            <View className={`ml-2 rounded-full px-2.5 py-0.5 ${isExpanded ? "bg-white/20" : "bg-[#EEF8F5]"}`}>
                              <Text className={`text-[11px] font-semibold ${isExpanded ? "text-white" : "text-[#194132]"}`}>
                                Today
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {totalMeals > 0 && (
                        <View className={`rounded-full px-3 py-1 mr-2 ${isExpanded ? "bg-white/20" : "bg-[#EEF8F5]"}`}>
                          <Text className={`text-xs font-bold ${isExpanded ? "text-white" : "text-[#194132]"}`}>
                            {plural(totalMeals, "meal")}
                          </Text>
                        </View>
                      )}

                      <View className={`w-8 h-8 rounded-full items-center justify-center ${isExpanded ? "bg-white/15" : ""}`}>
                        <Ionicons
                          name={isExpanded ? "chevron-up" : "chevron-down"}
                          size={18}
                          color={isExpanded ? "#fff" : "#9ca3af"}
                        />
                      </View>
                    </TouchableOpacity>

                    {isExpanded && (
                      <View className="px-5 pt-4 pb-3">
                        <DayMeals groups={dayGroups} emptyMessage="No meals planned." />
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
            );
          })()}

          {/* ── Monthly View ── */}
          {viewMode === "monthly" && (
            <View className="mt-4 px-6">
              <View className="rounded-3xl border border-gray-100 bg-white overflow-hidden px-1 pb-2">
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
                    selectedDayBackgroundColor: "#2F6B52",
                    selectedDayTextColor: "#ffffff",
                    todayTextColor: "#2F6B52",
                    dayTextColor: "#374151",
                    textDisabledColor: "#d1d5db",
                    arrowColor: "#252525",
                    monthTextColor: "#252525",
                    dotColor: "#252525",
                    selectedDotColor: "#fff",
                    textDayFontWeight: "500",
                    textMonthFontWeight: "700",
                    textDayHeaderFontWeight: "600",
                    textDayFontSize: 14,
                    textMonthFontSize: 16,
                    textDayHeaderFontSize: 12,
                  }}
                />
              </View>

              <View className="mt-4">
                <DayDetailCard
                  title={`${isToday(selectedDate) ? "Today · " : ""}${format(selectedDate, "EEEE, MMMM d, yyyy")}`}
                  subtitle={`${plural(countDishes(selectedDayGroups), "meal")} planned`}
                  groups={selectedDayGroups}
                  emptyMessage="No meals planned for this day."
                />
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default MealPlanCalendarScreen;
