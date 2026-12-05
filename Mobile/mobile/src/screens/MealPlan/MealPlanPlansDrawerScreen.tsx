import React from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Animated,
  Platform } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MealPlan } from "../../api/mealPlanApi";

type Props = {
  visible: boolean;
  onClose: () => void;
  drawerAnim: Animated.Value;
  mealPlans: MealPlan[];
  selectedDrawerPlanId: string | null;
  currentMealPlan: MealPlan | null;
  selectedDrawerPlan: MealPlan | null;
  isReusing: boolean;
  reusePlanId: string | null;
  deletingPlanId: string | null;
  isPlanEnded: (plan: MealPlan) => boolean;
  openReusePicker: (planId: string) => void;
  openPlanForEditing: (plan: MealPlan) => void;
  confirmDeletePlan: (plan: MealPlan) => void;
  setSelectedDrawerPlanId: (planId: string) => void;
  activateSelectedPlan: () => void;
  openPlanner: () => void;
};

const formatPlanLabel = (plan: { startDate: string; endDate: string }) => {
  try {
    const start = new Date(plan.startDate).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    const end = new Date(plan.endDate).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    return `${start} - ${end}`;
  } catch {
    return "Meal Plan";
  }
};

export default function MealPlanPlansDrawerScreen({
  visible,
  onClose,
  drawerAnim,
  mealPlans,
  selectedDrawerPlanId,
  currentMealPlan,
  selectedDrawerPlan,
  isReusing,
  reusePlanId,
  deletingPlanId,
  isPlanEnded,
  openReusePicker,
  openPlanForEditing,
  confirmDeletePlan,
  setSelectedDrawerPlanId,
  activateSelectedPlan,
  openPlanner,
}: Props) {
  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, flexDirection: "row" }}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={onClose}
        />
        <Animated.View
          style={{
            width: "85%",
            backgroundColor: "white",
            transform: [{ translateX: drawerAnim }],
          }}
        >
          <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
            <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-gray-100">
              <Text className="text-xl font-bold text-gray-800">
                My Meal Plans
              </Text>
              <TouchableOpacity onPress={onClose} className="p-1">
                <Ionicons name="close" size={24} color="#374151" />
              </TouchableOpacity>
            </View>

            <ScrollView
              className="flex-1 px-4 pt-3"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 20 }}
            >
              {mealPlans.length === 0 ? (
                <View className="items-center py-20">
                  <Ionicons name="calendar-outline" size={48} color="#d1d5db" />
                  <Text className="text-sm text-gray-400 mt-4 text-center">
                    No meal plans yet.{"\n"}Create one to get started.
                  </Text>
                </View>
              ) : (
                mealPlans.map((plan) => {
                  const isSelected = selectedDrawerPlanId === plan.id;
                  const isActive = currentMealPlan?.id === plan.id;
                  const hasEnded = isPlanEnded(plan);

                  return (
                    <View
                      key={plan.id}
                      className={`rounded-2xl mb-3 border-2 ${
                        isSelected
                          ? "bg-[#eef8f5] border-[#194132]"
                          : "bg-gray-50 border-gray-100"
                      }`}
                    >
                      <TouchableOpacity
                        onPress={() => setSelectedDrawerPlanId(plan.id)}
                        className="flex-row items-center p-4"
                        activeOpacity={0.75}
                      >
                        <View
                          className={`w-10 h-10 rounded-full items-center justify-center mr-3 ${
                            isSelected ? "bg-[#194132]" : "bg-gray-200"
                          }`}
                        >
                          <Ionicons
                            name="calendar"
                            size={18}
                            color={isSelected ? "#fff" : "#9ca3af"}
                          />
                        </View>
                        <View className="flex-1">
                          <Text
                            className={`text-base font-semibold ${
                              isSelected ? "text-[#194132]" : "text-gray-700"
                            }`}
                          >
                            {plan.title || formatPlanLabel(plan)}
                          </Text>
                          <Text className="text-xs text-gray-400 mt-0.5">
                            {formatPlanLabel(plan)} · {plan.days?.length ?? 0} day
                            {(plan.days?.length ?? 0) !== 1 ? "s" : ""}
                          </Text>
                          <View className="flex-row items-center mt-2">
                            {isActive ? (
                              <View className="px-2 py-1 rounded-full bg-[#194132]">
                                <Text className="text-[11px] font-semibold text-white">
                                  Active
                                </Text>
                              </View>
                            ) : null}
                            {hasEnded ? (
                              <View className="px-2 py-1 rounded-full bg-amber-100 ml-2">
                                <Text className="text-[11px] font-semibold text-amber-700">
                                  Needs new date
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      </TouchableOpacity>
                      <View className="flex-row items-center px-4 pb-4">
                        <TouchableOpacity
                          className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center mr-2"
                          disabled={isReusing}
                          onPress={() => openReusePicker(plan.id)}
                        >
                          {isReusing && reusePlanId === plan.id ? (
                            <ActivityIndicator size="small" color="#194132" />
                          ) : (
                            <Ionicons name="repeat-outline" size={18} color="#194132" />
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center mr-2"
                          onPress={() => {
                            onClose();
                            openPlanForEditing(plan);
                          }}
                        >
                          <Ionicons name="create-outline" size={18} color="#194132" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          className="w-9 h-9 rounded-full bg-white border border-red-100 items-center justify-center"
                          disabled={deletingPlanId === plan.id}
                          onPress={() => confirmDeletePlan(plan)}
                        >
                          {deletingPlanId === plan.id ? (
                            <ActivityIndicator size="small" color="#ef4444" />
                          ) : (
                            <Ionicons name="trash-outline" size={18} color="#ef4444" />
                          )}
                        </TouchableOpacity>
                      </View>
                      {isSelected ? (
                        <View className="px-4 pb-4">
                          <View className="h-px bg-[#dbe9e3] mb-3" />
                          <Text className="text-xs text-[#4b635a]">
                            {hasEnded
                              ? "This plan has ended. Choose it below to reuse it with a new date."
                              : isActive
                                ? "This plan is already active."
                                : "This plan is still within its saved date range and can be activated right away."}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View
              className="px-4 pt-3 gap-3"
              style={{ paddingBottom: Platform.OS === "ios" ? 36 : 20 }}
            >
              {selectedDrawerPlan ? (
                <TouchableOpacity
                  className={`flex-row items-center justify-center rounded-2xl py-3 ${
                    currentMealPlan?.id === selectedDrawerPlan.id
                      ? "bg-[#d9e9e2]"
                      : "bg-[#194132]"
                  }`}
                  onPress={activateSelectedPlan}
                  disabled={currentMealPlan?.id === selectedDrawerPlan.id}
                >
                  <Ionicons
                    name={
                      currentMealPlan?.id === selectedDrawerPlan.id
                        ? "checkmark-circle-outline"
                        : isPlanEnded(selectedDrawerPlan)
                          ? "repeat-outline"
                          : "play-circle-outline"
                    }
                    size={18}
                    color={currentMealPlan?.id === selectedDrawerPlan.id ? "#194132" : "#fff"}
                  />
                  <Text
                    className={`font-semibold ml-2 ${
                      currentMealPlan?.id === selectedDrawerPlan.id
                        ? "text-[#194132]"
                        : "text-white"
                    }`}
                  >
                    {currentMealPlan?.id === selectedDrawerPlan.id
                      ? "This Plan Is Active"
                      : isPlanEnded(selectedDrawerPlan)
                        ? "Use This Plan"
                        : "Activate This Plan"}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                className="flex-row items-center justify-center border-2 border-[#194132] rounded-2xl py-3"
                onPress={() => {
                  onClose();
                  openPlanner();
                }}
              >
                <Ionicons name="add" size={18} color="#194132" />
                <Text className="text-[#194132] font-semibold ml-1">
                  Add Meal Plan
                </Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}
