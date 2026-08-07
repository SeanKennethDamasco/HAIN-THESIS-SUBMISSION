import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  NavigationProp,
  RouteProp,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { format, parseISO } from "date-fns";
import { MealPlanStackParamList } from "../../navigation/types";
import {
  FoodLogData,
  loadFoodLogData,
  sanitizeFoodLogDay,
} from "../../utils/foodLogStorage";

type Navigation = NavigationProp<MealPlanStackParamList>;
type RouteProps = RouteProp<MealPlanStackParamList, "FoodLogHistory">;

const FoodLogHistoryScreen = () => {
  const navigation = useNavigation<Navigation>();
  const route = useRoute<RouteProps>();
  const [foodLog, setFoodLog] = useState<FoodLogData>({});
  const [isLoading, setIsLoading] = useState(true);

  const loadHistory = useCallback(async () => {
    try {
      const data = await loadFoodLogData();
      setFoodLog(data);
    } catch {
      setFoodLog({});
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const days = useMemo(
    () =>
      Object.entries(foodLog)
        .map(([dateKey, dayLog]) => {
          const day = sanitizeFoodLogDay(dayLog);
          const totalEntries = day.labels.reduce(
            (sum, labelLog) => sum + labelLog.entries.length,
            0,
          );

          return {
            dateKey,
            day,
            totalEntries,
          };
        })
        .filter((item) => item.totalEntries > 0)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
    [foodLog],
  );

  const highlightedDate = route.params?.selectedDate;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Logged Days</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#194132" />
        </View>
      ) : days.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <View className="w-16 h-16 rounded-full bg-[#EEF8F5] items-center justify-center mb-4">
            <Ionicons name="calendar-outline" size={28} color="#194132" />
          </View>
          <Text className="text-lg font-bold text-[#194132] mb-1">
            No logged days yet
          </Text>
          <Text className="text-sm text-gray-400 text-center">
            Once you log food, each day will appear here.
          </Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="rounded-2xl border border-gray-100 bg-white overflow-hidden mb-3">
            <View className="flex-row bg-gray-50 border-b border-gray-100 px-4 py-3">
              <Text className="flex-[1.5] text-[11px] font-bold uppercase text-gray-400">
                Date
              </Text>
              <Text className="flex-1 text-[11px] font-bold uppercase text-gray-400">
                Labels
              </Text>
              <Text className="w-16 text-[11px] font-bold uppercase text-gray-400 text-right">
                Items
              </Text>
            </View>
          </View>

          {days.map(({ dateKey, day, totalEntries }) => {
            const isHighlighted = highlightedDate === dateKey;
            let dateLabel = dateKey;
            let dateSubLabel = dateKey;

            try {
              dateLabel = format(parseISO(dateKey), "MMM d, yyyy");
              dateSubLabel = format(parseISO(dateKey), "EEEE");
            } catch {}

            return (
              <TouchableOpacity
                key={dateKey}
                onPress={() => navigation.navigate("FoodLogRecord", { dateKey })}
                activeOpacity={0.8}
                className={`mb-2 rounded-2xl border px-4 py-3 ${
                  isHighlighted
                    ? "border-[#194132] bg-[#EEF8F5]"
                    : "border-gray-100 bg-white"
                }`}
                style={{
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: 0.04,
                  shadowRadius: 4,
                  elevation: 1,
                }}
              >
                <View className="flex-row items-center">
                  <View className="flex-[1.5] pr-3">
                    <Text className="text-sm font-bold text-[#194132]">{dateLabel}</Text>
                    <Text className="text-[11px] text-gray-400 mt-0.5">{dateSubLabel}</Text>
                  </View>
                  <View className="flex-1 pr-3">
                    <Text className="text-sm text-gray-600" numberOfLines={1}>
                      {day.labels.map((labelLog) => labelLog.label).join(", ")}
                    </Text>
                    <Text className="text-[11px] text-gray-400 mt-0.5">
                      Open record
                    </Text>
                  </View>
                  <View className="w-16 items-end">
                    <Text className="text-sm font-bold text-[#194132]">
                      {totalEntries}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color="#9ca3af" />
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default FoodLogHistoryScreen;
