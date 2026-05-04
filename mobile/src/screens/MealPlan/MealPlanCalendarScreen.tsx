import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
} from "react-native";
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
} from "date-fns";
import WeekCalendar from "@/components/WeekCalendar";

type ViewMode = "daily" | "weekly" | "monthly";

const VIEW_TABS: { key: ViewMode; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
];

const MealPlanCalendarScreen = () => {
  const navigation = useNavigation();
  const [viewMode, setViewMode] = useState<ViewMode>("monthly");
  const [selectedDate, setSelectedDate] = useState(new Date());

  const handlePrevDay = () => setSelectedDate((d) => subDays(d, 1));
  const handleNextDay = () => setSelectedDate((d) => addDays(d, 1));
  const handlePrevWeek = () => setSelectedDate((d) => subWeeks(d, 1));
  const handleNextWeek = () => setSelectedDate((d) => addWeeks(d, 1));

  const weekDays = eachDayOfInterval({
    start: startOfWeek(selectedDate, { weekStartsOn: 0 }),
    end: endOfWeek(selectedDate, { weekStartsOn: 0 }),
  });

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Calendar</Text>
      </View>

      {/* View Mode Filter */}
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

      {/* Calendar Content */}
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 100 }}>

        {/* ── Daily View ── */}
        {viewMode === "daily" && (
          <View className="mt-6 px-6">
            <View className="flex-row items-center justify-between mb-6">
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

            {/* Placeholder content area */}
            <View className="bg-gray-50 rounded-2xl p-4 items-center justify-center min-h-40">
              <Ionicons name="restaurant-outline" size={32} color="#9ca3af" />
              <Text className="text-gray-400 mt-2 text-sm">No meals for this day</Text>
            </View>
          </View>
        )}

        {/* ── Weekly View ── */}
        {viewMode === "weekly" && (
          <View className="mt-6 px-4">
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

            <WeekCalendar
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
            />

            {/* Day slots */}
            <View className="mt-4 gap-2">
              {weekDays.map((day) => (
                <TouchableOpacity
                  key={day.toISOString()}
                  onPress={() => setSelectedDate(day)}
                  className={`rounded-2xl p-4 flex-row items-center justify-between ${
                    isSameDay(day, selectedDate)
                      ? "bg-[#194132]"
                      : "bg-gray-50"
                  }`}
                >
                  <View>
                    <Text
                      className={`font-semibold text-sm ${
                        isSameDay(day, selectedDate) ? "text-white" : "text-gray-800"
                      }`}
                    >
                      {format(day, "EEEE")}
                    </Text>
                    <Text
                      className={`text-xs mt-0.5 ${
                        isSameDay(day, selectedDate) ? "text-green-200" : "text-gray-400"
                      }`}
                    >
                      {format(day, "MMM d")}
                      {isToday(day) ? "  · Today" : ""}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={isSameDay(day, selectedDate) ? "#fff" : "#9ca3af"}
                  />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* ── Monthly View ── */}
        {viewMode === "monthly" && (
          <View className="mt-4 px-2">
            <Calendar
              current={format(selectedDate, "yyyy-MM-dd")}
              onDayPress={(day: { dateString: string }) =>
                setSelectedDate(new Date(day.dateString))
              }
              markedDates={{
                [format(selectedDate, "yyyy-MM-dd")]: {
                  selected: true,
                  selectedColor: "#194132",
                },
                [format(new Date(), "yyyy-MM-dd")]: {
                  marked: true,
                  dotColor: "#f59e0b",
                },
              }}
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
                textDayFontWeight: "500",
                textMonthFontWeight: "700",
                textDayHeaderFontWeight: "600",
                textDayFontSize: 14,
                textMonthFontSize: 16,
                textDayHeaderFontSize: 12,
              }}
            />

            {/* Selected date info */}
            <View className="mx-4 mt-4 bg-gray-50 rounded-2xl p-4">
              <Text className="text-sm font-semibold text-[#194132] mb-2">
                {isToday(selectedDate)
                  ? "Today · " + format(selectedDate, "MMMM d, yyyy")
                  : format(selectedDate, "EEEE, MMMM d, yyyy")}
              </Text>
              <View className="items-center py-4">
                <Ionicons name="restaurant-outline" size={28} color="#9ca3af" />
                <Text className="text-gray-400 mt-2 text-sm">No meals for this day</Text>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default MealPlanCalendarScreen;
