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
import { FoodLogDay, loadFoodLogData, sanitizeFoodLogDay } from "../../utils/foodLogStorage";

type Navigation = NavigationProp<MealPlanStackParamList>;
type RouteProps = RouteProp<MealPlanStackParamList, "FoodLogRecord">;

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

const FoodLogRecordScreen = () => {
  const navigation = useNavigation<Navigation>();
  const route = useRoute<RouteProps>();
  const { dateKey } = route.params;
  const [dayLog, setDayLog] = useState<FoodLogDay | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadRecord = useCallback(async () => {
    try {
      const data = await loadFoodLogData();
      setDayLog(sanitizeFoodLogDay(data[dateKey]));
    } catch {
      setDayLog(null);
    } finally {
      setIsLoading(false);
    }
  }, [dateKey]);

  useEffect(() => {
    loadRecord();
  }, [loadRecord]);

  const totalEntries = useMemo(
    () =>
      (dayLog?.labels || []).reduce(
        (sum, labelLog) => sum + labelLog.entries.length,
        0,
      ),
    [dayLog],
  );

  let dateLabel = dateKey;
  try {
    dateLabel = format(parseISO(dateKey), "EEEE, MMMM d, yyyy");
  } catch {}

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <View className="flex-row items-center px-6 pt-2 pb-1 gap-3">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#194132" />
        </TouchableOpacity>
        <Text className="text-3xl font-bold text-[#194132]">Food Record</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#194132" />
        </View>
      ) : !dayLog || totalEntries === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <View className="w-16 h-16 rounded-full bg-[#EEF8F5] items-center justify-center mb-4">
            <Ionicons name="document-text-outline" size={28} color="#194132" />
          </View>
          <Text className="text-lg font-bold text-[#194132] mb-1">
            No record found
          </Text>
          <Text className="text-sm text-gray-400 text-center">
            There are no food entries saved for this date.
          </Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 36 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="mx-5 mt-4 rounded-2xl bg-[#EEF8F5] p-4">
            <Text className="text-base font-bold text-[#194132]">{dateLabel}</Text>
            <Text className="mt-1 text-sm text-[#5f7f73]">
              {totalEntries} food item{totalEntries !== 1 ? "s" : ""} across{" "}
              {dayLog.labels.length} label{dayLog.labels.length !== 1 ? "s" : ""}
            </Text>
          </View>

          <View className="mx-5 mt-5">
            {dayLog.labels.map((labelLog) => (
              <View
                key={labelLog.id}
                className="mb-4 rounded-2xl border border-gray-100 bg-white overflow-hidden"
                style={{
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: 0.05,
                  shadowRadius: 4,
                  elevation: 2,
                }}
              >
                <View className="flex-row items-center justify-between bg-gray-50 px-4 py-3 border-b border-gray-100">
                  <View className="flex-row items-center flex-1">
                    <View className="w-8 h-8 rounded-full bg-[#EEF8F5] items-center justify-center mr-3">
                      <Ionicons
                        name={getLabelIcon(labelLog.label)}
                        size={16}
                        color="#194132"
                      />
                    </View>
                    <Text className="text-base font-bold text-[#194132]">
                      {labelLog.label}
                    </Text>
                  </View>
                  <Text className="text-xs font-semibold text-gray-400">
                    {labelLog.entries.length} item{labelLog.entries.length !== 1 ? "s" : ""}
                  </Text>
                </View>

                <View className="px-4 py-2">
                  {labelLog.entries.map((entry, index) => (
                    <View
                      key={entry.id}
                      className={`flex-row items-start py-2.5 ${
                        index > 0 ? "border-t border-gray-100" : ""
                      }`}
                    >
                      <Text className="w-7 text-sm font-semibold text-gray-400">
                        {index + 1}.
                      </Text>
                      <View className="flex-1">
                        <Text className="text-sm text-gray-700">{entry.text}</Text>
                        <Text className="mt-1 text-[11px] text-gray-400">
                          {format(parseISO(entry.createdAt), "h:mm a")}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default FoodLogRecordScreen;
