import React from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import { format, isToday } from "date-fns";

type MealSlot = {
  label: string;
  isDefault: boolean;
  recipe: string | null;
  recipeId: string | null;
  recipeImage: string | null;
  recipeTime: number | null;
};

type Props = {
  mealAssignments: Record<string, MealSlot[]>;
  startDate: Date;
  endDate: Date;
  getMealIcon: (label: string) => React.ComponentProps<typeof Ionicons>["name"];
  onBack: () => void;
  onOpenCopyModal: (dateKey: string) => void;
  removeMealTypeGroup: (dateKey: string, label: string) => void;
  clearOrRemoveSlot: (dateKey: string, slotIdx: number) => void;
  copySlot: (dateKey: string, slotIdx: number) => void;
  moveSlotInGroup: (dateKey: string, slotIdx: number, direction: "up" | "down") => void;
  openBrowseMeal: (dateKey: string, mealTypeLabel: string, replaceSlotIdx?: number) => void;
  addMealSlotToDay: (dateKey: string) => void;
  onRegenerate?: () => void;
  isRegenerating?: boolean;
  handleSaveMealPlan: () => void;
  isSaving: boolean;
};

export default function MealPlanAssignMealsScreen({
  mealAssignments,
  startDate,
  endDate,
  getMealIcon,
  onBack,
  onOpenCopyModal,
  removeMealTypeGroup,
  clearOrRemoveSlot,
  copySlot,
  moveSlotInGroup,
  openBrowseMeal,
  addMealSlotToDay,
  onRegenerate,
  isRegenerating = false,
  handleSaveMealPlan,
  isSaving,
}: Props) {
  const sortedDates = Object.keys(mealAssignments).sort();

  return (
    <View className="flex-1 bg-[#f8faf9]">
      {/* ── Header ── */}
      <View className="bg-white px-5 pt-4 pb-3 border-b border-gray-100">
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={onBack}
            className="w-9 h-9 rounded-full bg-gray-100 items-center justify-center mr-3"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={22} color="#194132" />
          </TouchableOpacity>

          <View className="flex-1">
            <Text className="text-xl font-bold text-[#194132]">Assign Meals</Text>
            <Text className="text-xs text-gray-400 mt-0.5">
              {format(startDate, "MMM d")} – {format(endDate, "MMM d, yyyy")}
            </Text>
          </View>

          {onRegenerate && (
            <TouchableOpacity
              onPress={onRegenerate}
              disabled={isRegenerating}
              className="flex-row items-center gap-1.5 bg-[#EEF8F5] rounded-full px-3 py-1.5"
            >
              {isRegenerating ? (
                <ActivityIndicator size="small" color="#194132" />
              ) : (
                <>
                  <Ionicons name="refresh-outline" size={15} color="#194132" />
                  <Text className="text-xs font-semibold text-[#194132]">
                    Regenerate
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── Day Cards ── */}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {sortedDates.map((dateKey) => {
          const date = new Date(`${dateKey}T00:00:00`);
          const todayFlag = isToday(date);
          const slots = mealAssignments[dateKey];

          // Group slots by meal type label
          const groups: { label: string; entries: { slot: MealSlot; idx: number }[] }[] = [];
          slots.forEach((slot, idx) => {
            const existing = groups.find((g) => g.label === slot.label);
            if (existing) existing.entries.push({ slot, idx });
            else groups.push({ label: slot.label, entries: [{ slot, idx }] });
          });

          const filledCount = slots.filter((s) => s.recipe).length;

          return (
            <View
              key={dateKey}
              className="mb-4 rounded-2xl overflow-hidden"
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.06,
                shadowRadius: 8,
                elevation: 3,
              }}
            >
              {/* Day header */}
              <View
                className="flex-row items-center px-4 py-3"
                style={{ backgroundColor: todayFlag ? "#1D9E75" : "#194132" }}
              >
                <View className="flex-1">
                  <View className="flex-row items-center gap-2">
                    <Text className="text-white font-bold text-base">
                      {format(date, "EEEE")}
                    </Text>
                    {todayFlag && (
                      <View className="bg-white/25 rounded-full px-2 py-0.5">
                        <Text className="text-[9px] font-bold text-white tracking-wide">
                          TODAY
                        </Text>
                      </View>
                    )}
                  </View>
                  <View className="flex-row items-center gap-2 mt-0.5">
                    <Text className="text-green-200 text-xs">
                      {format(date, "MMMM d, yyyy")}
                    </Text>
                    {filledCount > 0 && (
                      <Text className="text-white/50 text-xs">
                        · {filledCount} dish{filledCount !== 1 ? "es" : ""} assigned
                      </Text>
                    )}
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => onOpenCopyModal(dateKey)}
                  className="flex-row items-center gap-1 rounded-xl px-3 py-1.5"
                  style={{ backgroundColor: "rgba(255,255,255,0.18)" }}
                >
                  <Ionicons name="copy-outline" size={13} color="#fff" />
                  <Text className="text-white text-xs font-semibold">Copy day</Text>
                </TouchableOpacity>
              </View>

              {/* Meal type groups */}
              <View style={{ backgroundColor: "#f7fbf9" }}>
                {groups.map((group, groupIdx) => {
                  const icon = getMealIcon(group.label);
                  const filledEntries = group.entries.filter((e) => e.slot.recipe);
                  const hasEntries = filledEntries.length > 0;

                  return (
                    <View
                      key={group.label}
                      style={{
                        borderTopWidth: groupIdx === 0 ? 0 : 1,
                        borderTopColor: "#d4ece5",
                      }}
                    >
                      {/* Meal type label row */}
                      <View className="flex-row items-center px-4 pt-3 pb-2">
                        <View
                          className="w-7 h-7 rounded-full items-center justify-center mr-2.5"
                          style={{ backgroundColor: "#d4ece5" }}
                        >
                          <Ionicons name={icon} size={14} color="#194132" />
                        </View>
                        <Text className="flex-1 text-sm font-bold text-gray-700">
                          {group.label}
                        </Text>
                        <TouchableOpacity
                          onPress={() => removeMealTypeGroup(dateKey, group.label)}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          className="w-7 h-7 rounded-full bg-red-50 items-center justify-center"
                        >
                          <Ionicons name="trash-outline" size={14} color="#ef4444" />
                        </TouchableOpacity>
                      </View>

                      {/* Filled recipe slots */}
                      {filledEntries.map(({ slot, idx }, posInFilled) => (
                        <View
                          key={`${dateKey}-${group.label}-${idx}`}
                          className="mx-3 mb-2"
                        >
                          <View
                            className="bg-[#F8FAF9] rounded-2xl overflow-hidden border border-gray-100"
                          >
                            <View className="flex-row items-center p-3">
                              {/* Thumbnail */}
                              <View className="w-14 h-14 rounded-xl overflow-hidden bg-gray-100 mr-3 flex-shrink-0">
                                {slot.recipeImage ? (
                                  <Image
                                    source={{ uri: slot.recipeImage }}
                                    className="w-full h-full"
                                    resizeMode="cover"
                                  />
                                ) : (
                                  <View className="w-full h-full items-center justify-center">
                                    <Ionicons
                                      name="restaurant-outline"
                                      size={24}
                                      color="#d1d5db"
                                    />
                                  </View>
                                )}
                              </View>

                              {/* Title + time */}
                              <View className="flex-1 mr-2">
                                <Text
                                  className="text-sm font-semibold text-gray-800 leading-5"
                                  numberOfLines={2}
                                >
                                  {slot.recipe}
                                </Text>
                                <View className="flex-row items-center mt-1">
                                  <Ionicons
                                    name="time-outline"
                                    size={12}
                                    color="#9ca3af"
                                  />
                                  <Text className="text-xs text-gray-400 ml-1">
                                    {slot.recipeTime ?? 30} min
                                  </Text>
                                </View>
                              </View>

                              {/* Reorder arrows */}
                              {filledEntries.length > 1 && (
                                <View className="items-center mr-1" style={{ gap: 1 }}>
                                  <TouchableOpacity
                                    onPress={() => moveSlotInGroup(dateKey, idx, "up")}
                                    disabled={posInFilled === 0}
                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                  >
                                    <Ionicons
                                      name="chevron-up"
                                      size={16}
                                      color={posInFilled === 0 ? "#e5e7eb" : "#9ca3af"}
                                    />
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    onPress={() => moveSlotInGroup(dateKey, idx, "down")}
                                    disabled={posInFilled === filledEntries.length - 1}
                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                  >
                                    <Ionicons
                                      name="chevron-down"
                                      size={16}
                                      color={
                                        posInFilled === filledEntries.length - 1
                                          ? "#e5e7eb"
                                          : "#9ca3af"
                                      }
                                    />
                                  </TouchableOpacity>
                                </View>
                              )}
                            </View>

                            {/* Action row: Copy + Replace + Remove */}
                            <View
                              className="flex-row border-t border-gray-100"
                            >
                              <TouchableOpacity
                                onPress={() => copySlot(dateKey, idx)}
                                className="flex-1 flex-row items-center justify-center py-2 gap-1.5"
                                style={{ borderRightWidth: 1, borderRightColor: "#f3f4f6" }}
                              >
                                <Ionicons
                                  name="copy-outline"
                                  size={14}
                                  color="#194132"
                                />
                                <Text className="text-xs font-semibold text-[#194132]">
                                  Copy
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() =>
                                  openBrowseMeal(dateKey, group.label, idx)
                                }
                                className="flex-1 flex-row items-center justify-center py-2 gap-1.5"
                                style={{ borderRightWidth: 1, borderRightColor: "#f3f4f6" }}
                              >
                                <Ionicons
                                  name="swap-horizontal-outline"
                                  size={14}
                                  color="#194132"
                                />
                                <Text className="text-xs font-semibold text-[#194132]">
                                  Replace
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => clearOrRemoveSlot(dateKey, idx)}
                                className="flex-1 flex-row items-center justify-center py-2 gap-1.5"
                              >
                                <Ionicons
                                  name="close-outline"
                                  size={14}
                                  color="#ef4444"
                                />
                                <Text className="text-xs font-semibold text-red-500">
                                  Remove
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        </View>
                      ))}

                      {/* Add dish button */}
                      <TouchableOpacity
                        onPress={() => openBrowseMeal(dateKey, group.label)}
                        className="mx-3 mb-3 flex-row items-center justify-center rounded-xl py-3 gap-2"
                        style={{
                          backgroundColor: "#EEF8F5",
                          borderWidth: 1.5,
                          borderColor: "#BFE7D7",
                          borderStyle: "dashed",
                        }}
                        activeOpacity={0.7}
                      >
                        <View className="w-5 h-5 rounded-full bg-[#194132] items-center justify-center">
                          <Ionicons name="add" size={13} color="#fff" />
                        </View>
                        <Text className="text-sm font-semibold text-[#194132]">
                          {hasEntries ? `Add another ${group.label} dish` : `Tap to add ${group.label} dish`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}

                {/* Add meal type */}
                <TouchableOpacity
                  onPress={() => addMealSlotToDay(dateKey)}
                  className="flex-row items-center justify-center px-4 py-3 border-t border-gray-100"
                >
                  <Ionicons name="add-circle-outline" size={16} color="#6b7280" />
                  <Text className="text-sm text-gray-500 font-medium ml-1.5">
                    Add meal type
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>

      {/* ── Save button ── */}
      <View
        className="px-5 pt-3 pb-8 bg-white"
        style={{
          borderTopWidth: 1,
          borderTopColor: "#f3f4f6",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.05,
          shadowRadius: 6,
          elevation: 8,
        }}
      >
        <TouchableOpacity
          className={`rounded-2xl py-4 items-center ${
            isSaving ? "bg-[#194132]/60" : "bg-[#194132]"
          }`}
          onPress={handleSaveMealPlan}
          disabled={isSaving}
          activeOpacity={0.85}
        >
          {isSaving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white text-base font-bold tracking-wide">
              Save Meal Plan
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}
