import React from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { format } from "date-fns";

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
  moveSlotInGroup: (dateKey: string, slotIdx: number, direction: "up" | "down") => void;
  openMealSelection: (dateKey: string, slotIndex: number) => void;
  setMealAssignments: React.Dispatch<React.SetStateAction<Record<string, MealSlot[]>>>;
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
  moveSlotInGroup,
  openMealSelection,
  setMealAssignments,
  addMealSlotToDay,
  onRegenerate,
  isRegenerating = false,
  handleSaveMealPlan,
  isSaving,
}: Props) {
  const sortedDates = Object.keys(mealAssignments).sort();

  return (
    <View className="flex-1">
      <View className="px-6 pt-4 pb-2">
        <View className="flex-row items-center">
          <TouchableOpacity className="w-8" onPress={onBack}>
            <Ionicons name="chevron-back" size={24} color="#374151" />
          </TouchableOpacity>
          <View className="flex-1 items-center">
            <Text className="text-3xl font-extrabold text-gray-900">
              Assign Meals
            </Text>
          </View>
          <View className="w-8" />
        </View>
        <Text className="text-center text-sm text-gray-400 mt-1 mb-3">
          {format(startDate, "MMM d")} – {format(endDate, "MMM d, yyyy")}
        </Text>
      </View>

      <View className="mx-6 mb-4 bg-primary-50 border border-primary-100 rounded-2xl p-3 flex-row items-center">
        <Ionicons name="information-circle-outline" size={18} color="#194132" />
        <Text className="text-xs text-primary-800 ml-2 flex-1">
          Tap a slot to pick a dish. Use the trash icon to remove a meal type from a day.
        </Text>
      </View>

      {onRegenerate ? (
        <View className="mx-6 mb-4">
          <TouchableOpacity
            className={`rounded-2xl py-3 items-center border ${
              isRegenerating ? "bg-gray-100 border-gray-200" : "bg-white border-[#194132]"
            }`}
            onPress={onRegenerate}
            disabled={isRegenerating}
          >
            {isRegenerating ? (
              <ActivityIndicator color="#194132" />
            ) : (
              <Text className="text-sm font-bold text-[#194132]">Regenerate plan</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      >
        {sortedDates.map((dateKey) => {
          const date = new Date(`${dateKey}T00:00:00`);
          const slots = mealAssignments[dateKey];
          const groups: { label: string; entries: { slot: MealSlot; idx: number }[] }[] = [];

          slots.forEach((slot, idx) => {
            const existing = groups.find((group) => group.label === slot.label);
            if (existing) existing.entries.push({ slot, idx });
            else groups.push({ label: slot.label, entries: [{ slot, idx }] });
          });

          return (
            <View key={dateKey} className="mb-5">
              <View className="bg-primary-700 rounded-t-2xl px-4 py-3 flex-row items-center">
                <View className="flex-1">
                  <Text className="text-white font-extrabold text-base">
                    {format(date, "EEEE")}
                  </Text>
                  <Text className="text-primary-200 text-xs mt-0.5">
                    {format(date, "MMM d, yyyy")}
                  </Text>
                </View>
                <TouchableOpacity
                  className="flex-row items-center rounded-xl px-3 py-1.5"
                  style={{ backgroundColor: "rgba(255,255,255,0.2)" }}
                  onPress={() => onOpenCopyModal(dateKey)}
                >
                  <Ionicons name="copy-outline" size={14} color="#fff" />
                  <Text className="text-white text-xs font-semibold ml-1">Copy day</Text>
                </TouchableOpacity>
              </View>

              <View className="bg-white rounded-b-2xl border border-gray-100 overflow-hidden">
                {groups.map((group, index) => {
                  const icon = getMealIcon(group.label);
                  const filledEntries = group.entries.filter((entry) => entry.slot.recipe);
                  const emptyEntry = group.entries.find((entry) => !entry.slot.recipe);

                  return (
                    <View
                      key={group.label}
                      className={index < groups.length - 1 ? "border-b border-gray-100" : ""}
                    >
                      <View className="flex-row items-center px-4 pt-3 pb-1">
                        <View className="w-6 h-6 rounded-full bg-amber-100 items-center justify-center mr-2">
                          <Ionicons name={icon} size={13} color="#d97706" />
                        </View>
                        <Text className="text-sm font-bold text-gray-700 flex-1">
                          {group.label}
                        </Text>
                        <TouchableOpacity
                          onPress={() => removeMealTypeGroup(dateKey, group.label)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="trash-outline" size={15} color="#ef4444" />
                        </TouchableOpacity>
                      </View>

                      {filledEntries.map(({ slot, idx }, posInFilled) => (
                        <View key={`${dateKey}-${group.label}-${idx}`} className="px-4 pb-3">
                          <View className="flex-row items-center bg-gray-50 rounded-2xl p-3">
                            <View className="w-14 h-14 rounded-xl overflow-hidden bg-gray-200 mr-3">
                              {slot.recipeImage ? (
                                <Image source={{ uri: slot.recipeImage }} className="w-full h-full" resizeMode="cover" />
                              ) : (
                                <View className="w-full h-full items-center justify-center">
                                  <Ionicons name="restaurant-outline" size={22} color="#d1d5db" />
                                </View>
                              )}
                            </View>
                            <View className="flex-1">
                              <Text className="text-sm font-semibold text-gray-800" numberOfLines={1}>
                                {slot.recipe}
                              </Text>
                              <View className="flex-row items-center mt-1">
                                <Ionicons name="time-outline" size={12} color="#9ca3af" />
                                <Text className="text-xs text-gray-400 ml-1">
                                  {slot.recipeTime || 30} mins
                                </Text>
                              </View>
                            </View>
                            <TouchableOpacity
                              onPress={() => clearOrRemoveSlot(dateKey, idx)}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              <Ionicons name="close-circle" size={20} color="#d1d5db" />
                            </TouchableOpacity>
                            {filledEntries.length > 1 && (
                              <View className="ml-2" style={{ gap: 2 }}>
                                <TouchableOpacity
                                  onPress={() => moveSlotInGroup(dateKey, idx, "up")}
                                  disabled={posInFilled === 0}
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
                        </View>
                      ))}

                      <View className="px-4 pb-3">
                        <TouchableOpacity
                          className="flex-row items-center bg-gray-50 rounded-2xl px-3 py-3"
                          onPress={() => {
                            if (emptyEntry) {
                              openMealSelection(dateKey, emptyEntry.idx);
                            } else {
                              const newIdx = slots.length;
                              setMealAssignments((prev) => ({
                                ...prev,
                                [dateKey]: [
                                  ...prev[dateKey],
                                  {
                                    label: group.label,
                                    isDefault: false,
                                    recipe: null,
                                    recipeId: null,
                                    recipeImage: null,
                                    recipeTime: null,
                                  },
                                ],
                              }));
                              openMealSelection(dateKey, newIdx);
                            }
                          }}
                        >
                          <Ionicons name="add-circle-outline" size={18} color="#9ca3af" />
                          <Text className="flex-1 ml-2 text-sm text-gray-400">
                            Tap to add dish
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}

                <TouchableOpacity
                  className="flex-row items-center justify-center px-4 py-3 border-t border-gray-100"
                  onPress={() => addMealSlotToDay(dateKey)}
                >
                  <View className="w-6 h-6 rounded-full bg-primary-50 border border-primary-200 items-center justify-center mr-2">
                    <Ionicons name="add" size={14} color="#194132" />
                  </View>
                  <Text className="text-sm text-primary-700 font-medium">Add meal type</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View className="px-6 pb-8 pt-3 bg-white border-t border-gray-100">
        <TouchableOpacity
          className={`rounded-2xl py-4 items-center ${isSaving ? "bg-amber-300" : "bg-amber-500"}`}
          onPress={handleSaveMealPlan}
          disabled={isSaving}
        >
          {isSaving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white text-base font-bold">Save Meal Plan</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}
